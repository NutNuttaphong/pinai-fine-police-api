import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ApprovalStepStatus,
  AuthUserPayload,
  CaseStatus,
  UserRole,
} from '../../common/constants/domain.constants';

export interface NotificationItem {
  id: string;
  caseId: string;
  caseNumber: string;
  title: string;
  description: string;
  severity: 'HIGH' | 'MEDIUM';
  createdAt: string;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async getForUser(user: AuthUserPayload): Promise<{
    unreadCount: number;
    items: NotificationItem[];
  }> {
    const stationFilter =
      user.role === UserRole.ADMIN ? {} : { stationId: user.stationId };
    const now = new Date();
    const soonThreshold = new Date(now.getTime() + 7 * 86400000);
    const items: NotificationItem[] = [];

    if (user.role === UserRole.OFFICER) {
      const returned = await this.prisma.fineCase.findMany({
        where: { ...stationFilter, status: CaseStatus.RETURNED_FOR_REVISION },
        orderBy: { updatedAt: 'desc' },
        take: 10,
        select: {
          id: true,
          caseNumber: true,
          revisionReason: true,
          revisionReturnedAt: true,
          updatedAt: true,
        },
      });
      for (const c of returned) {
        items.push({
          id: `rev-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `สำนวน ${c.caseNumber} ถูกส่งกลับเพื่อแก้ไข`,
          description: c.revisionReason || 'กรุณาตรวจสอบและปรับปรุงข้อมูลสำนวน',
          severity: 'HIGH',
          createdAt: (c.revisionReturnedAt ?? c.updatedAt).toISOString(),
        });
      }

      const expiring = await this.prisma.fineCase.findMany({
        where: {
          ...stationFilter,
          status: CaseStatus.NOTICE_ISSUED,
          explanationDueAt: { lte: soonThreshold },
        },
        orderBy: { explanationDueAt: 'asc' },
        take: 6,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          explanationDueAt: true,
        },
      });
      for (const c of expiring) {
        items.push({
          id: `exp-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `ใกล้ครบกำหนดชี้แจง 30 วัน (${c.caseNumber})`,
          description: `ทะเบียน ${c.licensePlate} — เตรียมเสนอออก พหน.2-1 หากพ้นกำหนด`,
          severity: 'MEDIUM',
          createdAt: (c.explanationDueAt ?? now).toISOString(),
        });
      }

      if (user.role === UserRole.OFFICER) {
        const overdueForProsecution = await this.prisma.fineCase.findMany({
          where: {
            ...stationFilter,
            status: {
              in: [CaseStatus.ORDER_ISSUED, CaseStatus.INSTALLMENT_ACTIVE],
            },
            paymentDueAt: { lte: now },
          },
          orderBy: { paymentDueAt: 'asc' },
          take: 8,
          select: {
            id: true,
            caseNumber: true,
            licensePlate: true,
            paymentDueAt: true,
          },
        });
        for (const c of overdueForProsecution) {
          items.push({
            id: `ovd-off-${c.id}`,
            caseId: c.id,
            caseNumber: c.caseNumber,
            title: `เกินกำหนดชำระ — เสนอส่งอัยการ (${c.caseNumber})`,
            description: `ทะเบียน ${c.licensePlate} เลยกำหนดชำระตาม พหน.2-1 กรุณาตรวจสอบและเสนอขออนุมัติส่งอัยการ ม.23`,
            severity: 'HIGH',
            createdAt: (c.paymentDueAt ?? now).toISOString(),
          });
        }
      }
    }

    if (user.role === UserRole.SUPERVISOR) {
      const pendingStep2 = await this.prisma.prosecutionApprovalStep.findMany({
        where: {
          stepOrder: 2,
          status: ApprovalStepStatus.PENDING,
          case: {
            ...stationFilter,
            status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
          },
        },
        include: {
          case: { select: { id: true, caseNumber: true, licensePlate: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 10,
      });
      for (const s of pendingStep2) {
        items.push({
          id: `app2-${s.id}`,
          caseId: s.case.id,
          caseNumber: s.case.caseNumber,
          title: `รออนุมัติส่งอัยการ ขั้นที่ 2 (${s.case.caseNumber})`,
          description: `ทะเบียน ${s.case.licensePlate} รอหัวหน้างานจราจรตรวจสอบ`,
          severity: 'HIGH',
          createdAt: s.createdAt.toISOString(),
        });
      }

      const explanations = await this.prisma.fineCase.findMany({
        where: { ...stationFilter, status: CaseStatus.EXPLANATION_RECEIVED },
        orderBy: { updatedAt: 'desc' },
        take: 6,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          explanationAt: true,
          updatedAt: true,
        },
      });
      for (const c of explanations) {
        items.push({
          id: `expl-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `รับคำชี้แจงแล้ว รอพิจารณา (${c.caseNumber})`,
          description: `ทะเบียน ${c.licensePlate} — พิจารณาออก พหน.2-1 หรือสั่งยุติเรื่อง`,
          severity: 'MEDIUM',
          createdAt: c.updatedAt.toISOString(),
        });
      }

      const resubmittedCutoff = new Date(now.getTime() - 72 * 3600000);
      const resubmittedLogs = await this.prisma.auditLog.findMany({
        where: {
          action: 'CASE_REVISION_RESUBMITTED',
          createdAt: { gte: resubmittedCutoff },
          case: {
            ...stationFilter,
            status: {
              in: [CaseStatus.NOTICE_ISSUED, CaseStatus.EXPLANATION_RECEIVED],
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: {
          case: {
            select: { id: true, caseNumber: true, licensePlate: true },
          },
        },
      });
      for (const log of resubmittedLogs) {
        if (!log.case) continue;
        items.push({
          id: `resub-${log.id}`,
          caseId: log.case.id,
          caseNumber: log.case.caseNumber,
          title: `แก้ไขสำนวนและส่งพิจารณาใหม่แล้ว (${log.case.caseNumber})`,
          description: `ทะเบียน ${log.case.licensePlate} — เจ้าหน้าที่ปรับปรุงตามข้อสั่งการเรียบร้อยแล้ว`,
          severity: 'HIGH',
          createdAt: log.createdAt.toISOString(),
        });
      }

      const installmentRequests = await this.prisma.fineCase.findMany({
        where: {
          ...stationFilter,
          status: CaseStatus.ORDER_ISSUED,
          installmentRequestStatus: 'PENDING',
        },
        orderBy: { updatedAt: 'desc' },
        take: 6,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          installmentRequestMonths: true,
          updatedAt: true,
        },
      });
      for (const c of installmentRequests) {
        items.push({
          id: `inst-req-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `คำร้องขอผ่อนชำระรออนุมัติ (${c.caseNumber})`,
          description: `ทะเบียน ${c.licensePlate} ขอผ่อนชำระ ${c.installmentRequestMonths ?? 3} งวด — รอหัวหน้างานจราจรพิจารณา`,
          severity: 'HIGH',
          createdAt: c.updatedAt.toISOString(),
        });
      }
    }

    if (user.role === UserRole.COMMANDER) {
      const pendingStep3 = await this.prisma.prosecutionApprovalStep.findMany({
        where: {
          stepOrder: 3,
          status: ApprovalStepStatus.PENDING,
          case: {
            ...stationFilter,
            status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
          },
        },
        include: {
          case: { select: { id: true, caseNumber: true, licensePlate: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 10,
      });
      for (const s of pendingStep3) {
        items.push({
          id: `app3-${s.id}`,
          caseId: s.case.id,
          caseNumber: s.case.caseNumber,
          title: `รอ ผกก. ลงนามอนุมัติ ขั้นที่ 3 (${s.case.caseNumber})`,
          description: `ทะเบียน ${s.case.licensePlate} ผ่านหัวหน้างานจราจรแล้ว`,
          severity: 'HIGH',
          createdAt: s.createdAt.toISOString(),
        });
      }

      const readyToRefer = await this.prisma.fineCase.findMany({
        where: {
          ...stationFilter,
          status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
          approvalSteps: {
            some: { stepOrder: 3, status: ApprovalStepStatus.APPROVED },
          },
        },
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          updatedAt: true,
        },
        take: 10,
      });
      for (const c of readyToRefer) {
        items.push({
          id: `refer-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `อนุมัติครบ 3 ขั้น พร้อมนำส่งอัยการ (${c.caseNumber})`,
          description: `ทะเบียน ${c.licensePlate} รอลงเลขหนังสือนำส่งพนักงานอัยการ ม.23`,
          severity: 'HIGH',
          createdAt: c.updatedAt.toISOString(),
        });
      }
    }

    if (user.role === UserRole.FINANCE) {
      const overdue = await this.prisma.fineCase.findMany({
        where: {
          ...stationFilter,
          status: {
            in: [CaseStatus.ORDER_ISSUED, CaseStatus.INSTALLMENT_ACTIVE],
          },
          paymentDueAt: { lte: now },
        },
        orderBy: { paymentDueAt: 'asc' },
        take: 8,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          paymentDueAt: true,
        },
      });
      for (const c of overdue) {
        items.push({
          id: `pay-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `เกินกำหนดชำระค่าปรับ (${c.caseNumber})`,
          description: `ทะเบียน ${c.licensePlate} — เกินกำหนดชำระตามคำสั่ง พหน.2-1`,
          severity: 'MEDIUM',
          createdAt: (c.paymentDueAt ?? now).toISOString(),
        });
      }
    }

    if (
      user.role === UserRole.OFFICER ||
      user.role === UserRole.SUPERVISOR ||
      user.role === UserRole.COMMANDER
    ) {
      const prescriptionThreshold = new Date(now.getTime() + 30 * 86400000);
      const expiringPrescription = await this.prisma.fineCase.findMany({
        where: {
          ...stationFilter,
          status: {
            notIn: [
              CaseStatus.PAID_CLOSED,
              CaseStatus.DISMISSED,
              CaseStatus.CANCELLED,
              CaseStatus.REFERRED_PROSECUTOR,
            ],
          },
          prescriptionDueAt: { lte: prescriptionThreshold },
        },
        orderBy: { prescriptionDueAt: 'asc' },
        take: 6,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          prescriptionDueAt: true,
        },
      });
      for (const c of expiringPrescription) {
        items.push({
          id: `presc-${c.id}`,
          caseId: c.id,
          caseNumber: c.caseNumber,
          title: `ใกล้ครบอายุความ 1 ปี (${c.caseNumber})`,
          description: `ทะเบียน ${c.licensePlate} — กรุณาเร่งรัดดำเนินการก่อนคดีขาดอายุความตามกฎหมาย`,
          severity: 'HIGH',
          createdAt: (c.prescriptionDueAt ?? now).toISOString(),
        });
      }
    }

    // Ensure HIGH severity alerts (e.g. prescription expiry, returns, pending approvals) are never truncated below MEDIUM items
    items.sort((a, b) => {
      if (a.severity !== b.severity) {
        return a.severity === 'HIGH' ? -1 : 1;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return {
      unreadCount: items.length,
      items: items.slice(0, 15),
    };
  }
}
