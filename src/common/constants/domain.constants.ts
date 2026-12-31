export enum UserRole {
  OFFICER = 'OFFICER',
  SUPERVISOR = 'SUPERVISOR',
  COMMANDER = 'COMMANDER',
  FINANCE = 'FINANCE',
  ADMIN = 'ADMIN',
}

export enum CaseStatus {
  DRAFT = 'DRAFT',
  NOTICE_ISSUED = 'NOTICE_ISSUED',
  EXPLANATION_RECEIVED = 'EXPLANATION_RECEIVED',
  RETURNED_FOR_REVISION = 'RETURNED_FOR_REVISION',
  ORDER_ISSUED = 'ORDER_ISSUED',
  INSTALLMENT_ACTIVE = 'INSTALLMENT_ACTIVE',
  PENDING_PROSECUTION_APPROVAL = 'PENDING_PROSECUTION_APPROVAL',
  PAID_CLOSED = 'PAID_CLOSED',
  DISMISSED = 'DISMISSED',
  CANCELLED = 'CANCELLED',
  REFERRED_PROSECUTOR = 'REFERRED_PROSECUTOR',
}

export enum ApprovalStepStatus {
  WAITING = 'WAITING',
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED_BY_PAYMENT = 'CANCELLED_BY_PAYMENT',
}

export const PROSECUTION_APPROVAL_CHAIN: Array<{
  stepOrder: number;
  requiredRole: UserRole;
  stepTitle: string;
}> = [
  {
    stepOrder: 1,
    requiredRole: UserRole.OFFICER,
    stepTitle: 'ลำดับที่ 1: พนักงานเจ้าหน้าที่ตรวจสอบและเสนอขออนุมัติส่งสำนวน',
  },
  {
    stepOrder: 2,
    requiredRole: UserRole.SUPERVISOR,
    stepTitle: 'ลำดับที่ 2: สารวัตร/หัวหน้างานจราจรตรวจสอบข้อเท็จจริงและกฎหมาย',
  },
  {
    stepOrder: 3,
    requiredRole: UserRole.COMMANDER,
    stepTitle: 'ลำดับที่ 3: ผู้กำกับการสถานีตำรวจลงนามอนุมัติส่งสำนวนอัยการ',
  },
];

export enum TicketType {
  ON_SITE = 'ON_SITE',
  POSTAL_CAMERA = 'POSTAL_CAMERA',
}

export enum DocumentType {
  PHN_1 = 'PHN_1',
  PHN_2_1 = 'PHN_2_1',
  EXPLANATION_RECEIPT = 'EXPLANATION_RECEIPT',
  PROSECUTION_SUMMARY = 'PROSECUTION_SUMMARY',
}

export const ALLOWED_TRANSITIONS: Record<CaseStatus, CaseStatus[]> = {
  [CaseStatus.DRAFT]: [CaseStatus.NOTICE_ISSUED, CaseStatus.CANCELLED],
  [CaseStatus.NOTICE_ISSUED]: [
    CaseStatus.EXPLANATION_RECEIVED,
    CaseStatus.ORDER_ISSUED,
    CaseStatus.DISMISSED,
    CaseStatus.RETURNED_FOR_REVISION,
  ],
  [CaseStatus.EXPLANATION_RECEIVED]: [
    CaseStatus.ORDER_ISSUED,
    CaseStatus.DISMISSED,
    CaseStatus.RETURNED_FOR_REVISION,
  ],
  [CaseStatus.RETURNED_FOR_REVISION]: [
    CaseStatus.DRAFT,
    CaseStatus.NOTICE_ISSUED,
    CaseStatus.EXPLANATION_RECEIVED,
    CaseStatus.ORDER_ISSUED,
    CaseStatus.INSTALLMENT_ACTIVE,
  ],
  [CaseStatus.ORDER_ISSUED]: [
    CaseStatus.PAID_CLOSED,
    CaseStatus.INSTALLMENT_ACTIVE,
    CaseStatus.PENDING_PROSECUTION_APPROVAL,
    CaseStatus.DISMISSED,
  ],
  [CaseStatus.INSTALLMENT_ACTIVE]: [
    CaseStatus.PAID_CLOSED,
    CaseStatus.PENDING_PROSECUTION_APPROVAL,
    CaseStatus.DISMISSED,
  ],
  [CaseStatus.PENDING_PROSECUTION_APPROVAL]: [
    CaseStatus.RETURNED_FOR_REVISION,
    CaseStatus.PAID_CLOSED,
    CaseStatus.REFERRED_PROSECUTOR,
  ],
  [CaseStatus.PAID_CLOSED]: [],
  [CaseStatus.DISMISSED]: [],
  [CaseStatus.CANCELLED]: [],
  [CaseStatus.REFERRED_PROSECUTOR]: [],
};

export interface AuthUserPayload {
  sub: string;
  officerCode: string;
  fullName: string;
  rank: string;
  role: UserRole;
  stationId: string;
  stationName: string;
  tokenVersion?: number;
}
