import { BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import {
  ALLOWED_TRANSITIONS,
  ApprovalStepStatus,
  CaseStatus,
  PROSECUTION_APPROVAL_CHAIN,
} from '../../common/constants/domain.constants';

export const MIN_EXPLANATION_DAYS = 30;
export const DEFAULT_PAYMENT_DAYS = 30;
export const PRESCRIPTION_DAYS = 365;

export function generateVerificationCode(): string {
  const hex = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `PFP-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export function generateReceiptCode(): string {
  const hex = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `RCP-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export function calculatePrescriptionDueDate(incidentAt: Date): Date {
  return new Date(incidentAt.getTime() + PRESCRIPTION_DAYS * 86400000);
}

export function assertValidTransition(
  currentStatus: string,
  targetStatus: CaseStatus,
): void {
  const allowed = ALLOWED_TRANSITIONS[currentStatus as CaseStatus] ?? [];
  if (!allowed.includes(targetStatus)) {
    throw new BadRequestException(
      `ไม่สามารถเปลี่ยนสถานะสำนวนจาก "${currentStatus}" เป็น "${targetStatus}" ได้ตามขั้นตอนกฎหมาย`,
    );
  }
}

export function isProsecutionApprovalComplete(
  steps: Array<{ round: number; stepOrder: number; status: string }>,
): boolean {
  if (!steps || steps.length === 0) return false;
  const latestRound = Math.max(...steps.map((s) => s.round));
  const latestSteps = steps.filter((s) => s.round === latestRound);
  return PROSECUTION_APPROVAL_CHAIN.every((required) =>
    latestSteps.some(
      (s) =>
        s.stepOrder === required.stepOrder &&
        s.status === ApprovalStepStatus.APPROVED,
    ),
  );
}

export function calculateExplanationDueDate(
  issuedAt: Date,
  days = MIN_EXPLANATION_DAYS,
): Date {
  if (days < MIN_EXPLANATION_DAYS) {
    throw new BadRequestException(
      `ระยะเวลาชี้แจงข้อกล่าวหาต้องไม่น้อยกว่า ${MIN_EXPLANATION_DAYS} วัน ตาม พ.ร.บ. ว่าด้วยการปรับเป็นพินัย พ.ศ. 2565`,
    );
  }
  return new Date(issuedAt.getTime() + days * 86400000);
}

export function calculatePaymentDueDate(
  orderIssuedAt: Date,
  days = DEFAULT_PAYMENT_DAYS,
): Date {
  return new Date(orderIssuedAt.getTime() + days * 86400000);
}
