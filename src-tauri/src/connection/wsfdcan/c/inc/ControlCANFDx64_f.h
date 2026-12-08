// 在 src-tauri/src/connection/wsfdcan 下執行（產生後需補回 ffi.rs 開頭的說明與 allow）：
// bindgen c/inc/ControlCANFDx64_f.h -o ffi.rs --allowlist-function 'ZCAN_.*' --allowlist-type 'ZCAN_.*|DEVICE_HANDLE|CHANNEL_HANDLE' --allowlist-var 'ZCAN_.*|CAN_.*|CANFD_.*|TYPE_CAN.*|STATUS_.*|INVALID_.*'
#include <stdint.h>

// 原廠標頭檔缺失的 Windows 資料型別
typedef unsigned int UINT;
typedef unsigned char BYTE;
typedef unsigned short USHORT;
typedef unsigned char UCHAR;
typedef unsigned long DWORD;
typedef unsigned long ULONG;
typedef void* PVOID;
typedef int INT;
typedef char CHAR;
typedef uint64_t UINT64;

// 最後再引入目標硬體的標頭檔
#include "ControlCANFDx64.h"
