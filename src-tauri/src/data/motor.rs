/// 單一馬達在一個 tick 內的紀錄欄位
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum MotorField
{
    RpmRef,
    RpmFbk,
    IdRef,
    IdFbk,
    IqRef,
    IqFbk,
}

/// 單一馬達在一個 tick 內的紀錄<br>
/// 尚未收到的欄位以 `f32::MAX` 表示（匯出 CSV 時寫成 `#N/A`）
#[derive(Clone, Copy, Debug)]
pub struct MotorData
{
    pub rpm_ref: f32,
    pub rpm_fbk: f32,
    pub id_ref: f32,
    pub id_fbk: f32,
    pub iq_ref: f32,
    pub iq_fbk: f32,
}
impl MotorData
{
    pub const EMPTY: f32 = f32::MAX;

    pub fn new() -> Self
    {
        Self
        {
            rpm_ref: Self::EMPTY,
            rpm_fbk: Self::EMPTY,
            id_ref: Self::EMPTY,
            id_fbk: Self::EMPTY,
            iq_ref: Self::EMPTY,
            iq_fbk: Self::EMPTY,
        }
    }

    /// 更新單一欄位
    pub fn set(&mut self, field: MotorField, val: f32)
    {
        match field
        {
            MotorField::RpmRef => self.rpm_ref = val,
            MotorField::RpmFbk => self.rpm_fbk = val,
            MotorField::IdRef => self.id_ref = val,
            MotorField::IdFbk => self.id_fbk = val,
            MotorField::IqRef => self.iq_ref = val,
            MotorField::IqFbk => self.iq_fbk = val,
        }
    }

    /// 讀取單一欄位
    pub fn get(&self, field: MotorField) -> f32
    {
        match field
        {
            MotorField::RpmRef => self.rpm_ref,
            MotorField::RpmFbk => self.rpm_fbk,
            MotorField::IdRef => self.id_ref,
            MotorField::IdFbk => self.id_fbk,
            MotorField::IqRef => self.iq_ref,
            MotorField::IqFbk => self.iq_fbk,
        }
    }

    /// 依 CSV 欄位順序回傳：rpm_ref, rpm_fbk, id_ref, id_fbk, iq_ref, iq_fbk
    pub fn as_array(&self) -> [f32; 6]
    {
        [self.rpm_ref, self.rpm_fbk, self.id_ref, self.id_fbk, self.iq_ref, self.iq_fbk]
    }
}
