//! Wi-Fi 連線（TCP / UDP）
//!
//! - `WifiPacket`：單一封包（目標 IP + 資料）
//! - `WifiTrceBuffer`：封包佇列，收發各一個，放在 `GlobalState`
//! - `WifiAsyncManager`：綁定本機 TCP / UDP port，並啟動 4 個背景 task
//!   （TCP 收、UDP 收、TCP 送、UDP 送），透過 `GlobalState` 的佇列與外部交換封包
//! - Tauri commands：`wifi_start`、`wifi_stop`、`wifi_transmit`

use std::{
    error::Error,
    mem,
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket as StdUdpSocket},
    sync::Arc,
    time::Duration,
};
use log::{debug, error, info};
use crate::log_ok;
use tauri::{AppHandle, Manager};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream, UdpSocket},
    sync::{watch::{channel, Receiver, Sender}, Mutex},
    time::sleep,
};
use crate::GlobalState;

pub const TARGET_IP: IpAddr = IpAddr::V4(Ipv4Addr::new(192, 168, 0, 20));
pub const TCP_PORT: u16 = 60000;
pub const UDP_PORT: u16 = 60001;

pub const WIFI_TCP_PACKET_MAX_SIZE: usize = 1024;
pub const WIFI_UDP_PACKET_MAX_SIZE: usize = 1024;
const MAX_RECEIVE_BUFFER_SIZE: usize = WIFI_TCP_PACKET_MAX_SIZE;

/// 每個佇列最多可存放的封包數
pub const WIFI_BUFFER_SLOTS: usize = 10;

// ============================================================================
// 封包
// ============================================================================

#[derive(Debug, Clone)]
pub struct WifiPacket {
    target_ip: IpAddr,
    data: Vec<u8>,
}
impl WifiPacket {
    /// 建立封包；資料超過 `WIFI_TCP_PACKET_MAX_SIZE` 時回傳 Err
    pub fn new<T: AsRef<[u8]>>(target_ip: IpAddr, data: T) -> Result<Self, Box<dyn Error + Send + Sync>> {
        let data = data.as_ref();
        if data.len() > WIFI_TCP_PACKET_MAX_SIZE {
            let message = format!(
                "Packet too large: {} bytes (max: {})", data.len(), WIFI_TCP_PACKET_MAX_SIZE
            );
            return Err(message.into());
        }
        Ok(Self {
            target_ip,
            data: data.to_vec(),
        })
    }

    pub fn target_ip(&self) -> IpAddr { self.target_ip }

    /// 取得封包資料<br>
    /// Returns the packet data
    pub fn data(&self) -> &[u8] { &self.data }

    /// 顯示封包內容為字串<br>
    /// Formats packet contents into a string for display
    pub fn show(&self) -> String {
        format!(">>>   {:?}", self.data)
    }
}

// ============================================================================
// 封包佇列
// ============================================================================

#[derive(Debug)]
pub struct WifiTrceBuffer {
    packets: Vec<WifiPacket>,       // 真正的槽位 / storage for packets
    max_pkt_length: usize,          // 最大槽位數 / maximum number of slots
    _max_pkt_data_length: usize,
}
impl WifiTrceBuffer {
    pub fn new(max_pkt_length: usize, max_pkt_data_length: usize) -> Self {
        Self {
            packets: Vec::new(),
            max_pkt_length,
            _max_pkt_data_length: max_pkt_data_length,
        }
    }

    pub fn get_length(&self) -> usize {
        self.packets.len()
    }

    pub fn is_full(&self) -> bool {
        self.packets.len() >= self.max_pkt_length
    }

    pub fn is_empty(&self) -> bool {
        self.packets.is_empty()
    }

    /// 將封包推入尾端；若容量已滿則回傳 Err<br>
    /// Pushes a packet to the end; returns Err if the buffer is full
    pub fn push(&mut self, packet: WifiPacket) -> Result<(), Box<dyn Error + Send + Sync>> {
        if self.is_full() {
            return Err(format!("Buffer is full (max: {})", self.max_pkt_length).into());
        }
        self.packets.push(packet);
        Ok(())
    }

    /// 從前端彈出並回傳封包；若為空則回傳 Err<br>
    /// Removes and returns the packet at the front; returns Err if empty
    pub fn pop_front(&mut self) -> Result<WifiPacket, Box<dyn Error + Send + Sync>> {
        if self.is_empty() {
            return Err("Buffer is empty".into());
        }
        Ok(self.packets.remove(0))
    }

    /// 取出所有封包並清空緩衝區<br>
    /// Takes all packets and clears the buffer
    pub fn take_all(&mut self) -> Vec<WifiPacket> {
        mem::take(&mut self.packets)
    }

    /// 顯示最多 n 個封包的內容<br>
    /// Logs up to n packets
    pub fn show(&self, n: usize) {
        let count = self.packets.len().min(n);
        if n > count {
            debug!("Ask for show {}, but only have {}", n, self.packets.len());
        }
        for (idx, pkt) in self.packets.iter().take(count).enumerate() {
            info!("WifiTrceBuffer show[{}]: {:?}", idx, pkt.show());
        }
    }
}

// ============================================================================
// 連線管理
// ============================================================================

pub struct WifiAsyncManager {
    device_ip: IpAddr,
    inner: Arc<WifiAsyncManagerInner>,
    shutdown: Option<Sender<bool>>,
}
impl WifiAsyncManager {
    pub fn new() -> Self {
        // 取得本機對外的 IP（UDP connect 不會真的送出封包，只用來讓系統選出網卡）
        let mut device_ip = IpAddr::V4(Ipv4Addr::UNSPECIFIED);
        if let Ok(sock) = StdUdpSocket::bind("0.0.0.0:0") {
            let _ = sock.connect("8.8.8.8:80");
            if let Ok(addr) = sock.local_addr() {
                device_ip = addr.ip();
            }
        }
        Self {
            device_ip,
            inner: Arc::new(WifiAsyncManagerInner::new(device_ip)),
            shutdown: None,
        }
    }

    pub async fn start(&mut self, app: AppHandle) -> Result<(), String> {
        // 建立新的停止旗標
        let (shutdown_tx, shutdown_rx) = channel(false);
        self.shutdown.replace(shutdown_tx);

        let (addr_tcp, addr_udp) = (
            format!("{}:{}", self.device_ip, TCP_PORT),
            format!("{}:{}", self.device_ip, UDP_PORT),
        );
        let tcp_listener = TcpListener::bind(&addr_tcp).await
            .map_err(|e| format!("TCP bind failed: {}", e))?;
        *self.inner.tcp_listener.lock().await = Some(tcp_listener);

        let udp_socket = UdpSocket::bind(&addr_udp).await
            .map_err(|e| format!("UDP bind failed: {}", e))?;
        *self.inner.udp_socket.lock().await = Some(Arc::new(udp_socket));

        // 啟動背景 task
        self.inner.tcp_read_start(app.clone(), shutdown_rx.clone());
        self.inner.udp_read_start(app.clone(), shutdown_rx.clone());
        self.inner.tcp_write_spawn(app.clone(), shutdown_rx.clone());
        self.inner.udp_write_spawn(app, shutdown_rx);
        Ok(())
    }

    pub fn is_running(&self) -> bool {
        self.shutdown.is_some()
    }

    /// 設定停止旗標，背景 task 會在下一輪迴圈檢查時結束
    pub async fn stop(&mut self) -> Result<(), String> {
        if let Some(tx) = self.shutdown.take() {
            let _ = tx.send(true);
            // 若要 await JoinHandle，可再設計成儲存 handles
        }
        Ok(())
    }
}

struct WifiAsyncManagerInner {
    device_ip: IpAddr,
    tcp_listener: Mutex<Option<TcpListener>>,
    // UdpSocket 的 send_to / recv_from 只需要 &self，用 Arc 共用，
    // 避免接收時一直鎖住 Mutex 而讓發送端拿不到 socket
    udp_socket: Mutex<Option<Arc<UdpSocket>>>,
}
impl WifiAsyncManagerInner {
    fn new(device_ip: IpAddr) -> Self {
        Self {
            device_ip,
            tcp_listener: Mutex::new(None),
            udp_socket:   Mutex::new(None),
        }
    }

    async fn get_udp_socket(&self) -> Result<Arc<UdpSocket>, Box<dyn Error + Send + Sync>> {
        self.udp_socket.lock().await.clone()
            .ok_or_else(|| "UDP socket not initialized".into())
    }

    async fn tcp_read(&self) -> Result<WifiPacket, Box<dyn Error + Send + Sync>> {
        let guard = self.tcp_listener.lock().await;
        let listener = guard.as_ref().ok_or("TCP listener not initialized")?;
        let (mut stream, peer) = listener.accept().await
            .map_err(|e| format!("TCP accept failed: {}", e))?;
        let mut buf = vec![0u8; MAX_RECEIVE_BUFFER_SIZE];
        let count = stream.read(&mut buf).await
            .map_err(|e| format!("TCP read error: {}", e))?;
        let packet = WifiPacket::new(self.device_ip, &buf[..count])?;
        debug!("TCP got {} bytes from {}: {:?}", count, peer, &buf[..count]);
        Ok(packet)
    }

    /// spawn TCP 接收迴圈
    fn tcp_read_start(self: &Arc<Self>, app: AppHandle, shutdown: Receiver<bool>) {
        let arc_handle = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                if *shutdown.borrow() { break; }
                let packet = match arc_handle.tcp_read().await {
                    Ok(pkt) => pkt,
                    Err(e) => {
                        error!("{}", e);
                        sleep(Duration::from_millis(10)).await;
                        continue;
                    }
                };
                debug!("Wifi tcp read succeed:\n{}", packet.show());
                let global_state = app.state::<GlobalState>();
                let mut state_buffer = global_state.wifi_tcp_receive_buffer.lock().await;
                if let Err(e) = state_buffer.push(packet) {
                    error!("Packet store failed: {}", e);
                }
            }
        });
    }

    async fn udp_read(&self) -> Result<WifiPacket, Box<dyn Error + Send + Sync>> {
        let socket = self.get_udp_socket().await?;
        let mut buf = vec![0u8; MAX_RECEIVE_BUFFER_SIZE];
        let (count, peer) = socket.recv_from(&mut buf).await
            .map_err(|e| format!("UDP recv_from failed: {}", e))?;
        let packet = WifiPacket::new(self.device_ip, &buf[..count])?;
        debug!("UDP got {} bytes from {}: {:?}", count, peer, &buf[..count]);
        Ok(packet)
    }

    /// spawn UDP 接收迴圈
    fn udp_read_start(self: &Arc<Self>, app: AppHandle, shutdown: Receiver<bool>) {
        let arc_handle = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                if *shutdown.borrow() { break; }
                let packet = match arc_handle.udp_read().await {
                    Ok(pkt) => pkt,
                    Err(e) => {
                        error!("{}", e);
                        sleep(Duration::from_millis(10)).await;
                        continue;
                    }
                };
                debug!("Wifi udp read succeed:\n{}", packet.show());
                let global_state = app.state::<GlobalState>();
                let mut state_buffer = global_state.wifi_udp_receive_buffer.lock().await;
                if let Err(e) = state_buffer.push(packet) {
                    error!("Packet store failed: {}", e);
                }
            }
        });
    }

    async fn tcp_write(&self, packet: &WifiPacket) -> Result<(), Box<dyn Error + Send + Sync>> {
        let target = SocketAddr::new(packet.target_ip(), TCP_PORT);
        let mut stream = TcpStream::connect(target).await
            .map_err(|e| format!("TCP connect failed: {}", e))?;
        stream.write_all(packet.data()).await
            .map_err(|e| format!("TCP write failed: {}", e))?;
        debug!("TCP sent {} bytes to {}", packet.data().len(), target);
        Ok(())
    }

    /// spawn TCP 寫出迴圈，定時從 GlobalState 取得要發送的資料
    fn tcp_write_spawn(self: &Arc<Self>, app: AppHandle, shutdown: Receiver<bool>) {
        let arc_handle = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                if *shutdown.borrow() { break; }
                let global_state = app.state::<GlobalState>();
                let maybe_pkt = global_state.wifi_tcp_transmit_buffer.lock().await.pop_front();
                let Ok(packet) = maybe_pkt else {
                    sleep(Duration::from_millis(10)).await;
                    continue;
                };
                if let Err(e) = arc_handle.tcp_write(&packet).await {
                    error!("TCP write failed: {}", e);
                    continue;
                }
                debug!("TCP write succeed:\n{}", packet.show());
            }
        });
    }

    async fn udp_write(&self, packet: &WifiPacket) -> Result<usize, Box<dyn Error + Send + Sync>> {
        let socket = self.get_udp_socket().await?;
        let target = SocketAddr::new(packet.target_ip(), UDP_PORT);
        Ok(socket.send_to(packet.data(), target).await?)
    }

    /// spawn UDP 寫出迴圈，定時從 GlobalState 取得要發送的資料
    fn udp_write_spawn(self: &Arc<Self>, app: AppHandle, shutdown: Receiver<bool>) {
        let arc_handle = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                if *shutdown.borrow() { break; }
                let global_state = app.state::<GlobalState>();
                let maybe_pkt = global_state.wifi_udp_transmit_buffer.lock().await.pop_front();
                let Ok(packet) = maybe_pkt else {
                    sleep(Duration::from_millis(10)).await;
                    continue;
                };
                if let Err(e) = arc_handle.udp_write(&packet).await {
                    error!("UDP send failed: {}", e);
                }
            }
        });
    }
}

// ============================================================================
// Tauri commands
// ============================================================================

#[tauri::command]
pub async fn wifi_start(app: AppHandle) -> Result<String, String> {
    let global_state = app.state::<GlobalState>();
    let mut mgr = global_state.wifi_manager.lock().await;
    mgr.start(app.clone()).await.inspect_err(|e| error!("{e}"))?;
    log_ok!("Wifi started on {} (TCP {}, UDP {})", mgr.device_ip, TCP_PORT, UDP_PORT)
}

#[tauri::command]
pub async fn wifi_stop(app: AppHandle) -> Result<String, String> {
    let global_state = app.state::<GlobalState>();
    let mut mgr = global_state.wifi_manager.lock().await;
    mgr.stop().await.inspect_err(|e| error!("{e}"))?;
    log_ok!("Wifi stopped")
}

#[tauri::command]
pub async fn wifi_check_open(app: AppHandle) -> bool {
    let global_state = app.state::<GlobalState>();
    let mgr = global_state.wifi_manager.lock().await;
    mgr.is_running()
}

/// 將測試字串放入 UDP 發送佇列，由背景 task 送往 `TARGET_IP`
#[tauri::command]
pub async fn wifi_transmit(app: AppHandle) -> Result<String, String> {
    let global_state = app.state::<GlobalState>();
    let packet = WifiPacket::new(TARGET_IP, "Hello from rust udp")
        .map_err(|e| e.to_string())
        .inspect_err(|e| error!("{e}"))?;
    global_state.wifi_udp_transmit_buffer.lock().await
        .push(packet)
        .map_err(|e| e.to_string())
        .inspect_err(|e| error!("{e}"))?;
    debug!("Packet queued");
    Ok("Packet queued".into())
}
