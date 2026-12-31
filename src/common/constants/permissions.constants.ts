import { UserRole } from './domain.constants';

export enum Permission {
  CASE_VIEW = 'CASE_VIEW',
  CASE_CREATE = 'CASE_CREATE',
  CASE_EDIT = 'CASE_EDIT',
  CASE_RETURN_REVISION = 'CASE_RETURN_REVISION',
  EVIDENCE_MANAGE = 'EVIDENCE_MANAGE',
  NOTICE_ISSUE = 'NOTICE_ISSUE',
  EXPLANATION_RECORD = 'EXPLANATION_RECORD',
  ORDER_ISSUE = 'ORDER_ISSUE',
  CASE_DISMISS = 'CASE_DISMISS',
  INSTALLMENT_APPROVE = 'INSTALLMENT_APPROVE',
  PAYMENT_RECORD = 'PAYMENT_RECORD',
  PII_REVEAL = 'PII_REVEAL',
  PROSECUTION_REQUEST = 'PROSECUTION_REQUEST',
  PROSECUTION_APPROVE_STEP_2 = 'PROSECUTION_APPROVE_STEP_2',
  PROSECUTION_APPROVE_STEP_3 = 'PROSECUTION_APPROVE_STEP_3',
  PROSECUTION_REFER = 'PROSECUTION_REFER',
  USER_VIEW = 'USER_VIEW',
  USER_MANAGE = 'USER_MANAGE',
  MASTER_DATA_MANAGE = 'MASTER_DATA_MANAGE',
  AUDIT_VIEW = 'AUDIT_VIEW',
  REPORT_VIEW = 'REPORT_VIEW',
}

export const PERMISSION_LABELS: Record<Permission, string> = {
  [Permission.CASE_VIEW]: 'ดูข้อมูลแดชบอร์ดและรายละเอียดสำนวน',
  [Permission.CASE_CREATE]: 'สร้างสำนวนพินัยจราจรใหม่',
  [Permission.CASE_EDIT]: 'แก้ไขข้อมูลสำนวน (ร่างสำนวนหรือสำนวนที่ถูกส่งกลับแก้ไข) และส่งพิจารณาใหม่',
  [Permission.CASE_RETURN_REVISION]: 'ส่งกลับสำนวนให้พนักงานเจ้าหน้าที่แก้ไข',
  [Permission.EVIDENCE_MANAGE]: 'อัปโหลดและลบรูปภาพประกอบความผิด',
  [Permission.NOTICE_ISSUE]: 'ออกหนังสือแจ้งข้อกล่าวหา (พหน.1)',
  [Permission.EXPLANATION_RECORD]: 'บันทึกคำชี้แจงของผู้ถูกกล่าวหา',
  [Permission.ORDER_ISSUE]: 'อนุมัติและออกคำสั่งปรับเป็นพินัย (พหน.2-1)',
  [Permission.CASE_DISMISS]: 'สั่งยุติเรื่อง (ไม่สั่งปรับ)',
  [Permission.INSTALLMENT_APPROVE]: 'อนุมัติ/ปฏิเสธแผนผ่อนชำระค่าปรับ',
  [Permission.PAYMENT_RECORD]: 'บันทึกการรับชำระและผ่อนชำระค่าปรับ',
  [Permission.PII_REVEAL]: 'เปิดดูเลขบัตรประชาชน 13 หลักเต็ม (บันทึก Audit)',
  [Permission.PROSECUTION_REQUEST]: 'เสนอขออนุมัติส่งสำนวนอัยการ (ขั้นที่ 1)',
  [Permission.PROSECUTION_APPROVE_STEP_2]: 'อนุมัติ/ตีกลับส่งอัยการ (ขั้นที่ 2 หัวหน้างาน)',
  [Permission.PROSECUTION_APPROVE_STEP_3]: 'ลงนามอนุมัติ/ตีกลับส่งอัยการ (ขั้นที่ 3 ผกก.)',
  [Permission.PROSECUTION_REFER]: 'นำส่งสำนวนพนักงานอัยการตามมาตรา 23',
  [Permission.USER_VIEW]: 'ดูรายชื่อเจ้าหน้าที่และสิทธิ์การใช้งาน',
  [Permission.USER_MANAGE]: 'เพิ่ม แก้ไข ระงับสิทธิ์ และลบบัญชีเจ้าหน้าที่',
  [Permission.MASTER_DATA_MANAGE]: 'จัดการข้อมูลหลัก (สถานีตำรวจ และฐานความผิด/อัตราค่าปรับ)',
  [Permission.AUDIT_VIEW]: 'ตรวจสอบและส่งออก Global Audit Log ทั้งระบบ',
  [Permission.REPORT_VIEW]: 'ดูและส่งออกรายงานสถิติสำนวนพินัย',
};

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  [UserRole.OFFICER]: [
    Permission.CASE_VIEW,
    Permission.CASE_CREATE,
    Permission.CASE_EDIT,
    Permission.EVIDENCE_MANAGE,
    Permission.NOTICE_ISSUE,
    Permission.EXPLANATION_RECORD,
    Permission.PROSECUTION_REQUEST,
    Permission.PII_REVEAL,
  ],
  [UserRole.SUPERVISOR]: [
    Permission.CASE_VIEW,
    Permission.CASE_RETURN_REVISION,
    Permission.ORDER_ISSUE,
    Permission.CASE_DISMISS,
    Permission.INSTALLMENT_APPROVE,
    Permission.PROSECUTION_APPROVE_STEP_2,
    Permission.USER_VIEW,
    Permission.REPORT_VIEW,
    Permission.PII_REVEAL,
  ],
  [UserRole.COMMANDER]: [
    Permission.CASE_VIEW,
    Permission.CASE_DISMISS,
    Permission.PROSECUTION_APPROVE_STEP_3,
    Permission.PROSECUTION_REFER,
    Permission.USER_VIEW,
    Permission.AUDIT_VIEW,
    Permission.REPORT_VIEW,
    Permission.PII_REVEAL,
  ],
  [UserRole.FINANCE]: [
    Permission.CASE_VIEW,
    Permission.PAYMENT_RECORD,
    Permission.REPORT_VIEW,
  ],
  [UserRole.ADMIN]: [
    Permission.CASE_VIEW,
    Permission.USER_VIEW,
    Permission.USER_MANAGE,
    Permission.MASTER_DATA_MANAGE,
    Permission.AUDIT_VIEW,
    Permission.REPORT_VIEW,
  ],
};

export function hasRolePermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}
