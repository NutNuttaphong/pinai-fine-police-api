import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ApprovalStepStatus,
  AuthUserPayload,
  CaseStatus,
  UserRole,
} from '../../common/constants/domain.constants';

export interface DashboardTaskItem {
  key: string;
  label: string;
  count: number;
  description: string;
  to: string;
  tone: 'crimson' | 'amber' | 'indigo' | 'navy' | 'emerald';
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(user: AuthUserPayload) {
    const stationFilter =
      user.role === UserRole.ADMIN ? {} : { stationId: user.stationId };

    const now = new Date();
    const soonThreshold = new Date(now.getTime() + 7 * 86400000);
    const prescriptionThreshold = new Date(now.getTime() + 30 * 86400000);

    const [
      groupedByStatus,
      collectedAgg,
      expiringNotices,
      overdueOrders,
      expiringPrescriptions,
      recentCases,
      overdueOrderCount,
      pendingInstallmentReqCount,
      pendingStep2Count,
      pendingStep3Count,
      readyToReferCount,
      expiringPrescriptionCount,
    ] = await Promise.all([
      this.prisma.fineCase.groupBy({
        by: ['status'],
        where: stationFilter,
        _count: { _all: true },
        _sum: { fineAmount: true },
      }),
      this.prisma.paymentRecord.aggregate({
        where: { case: stationFilter },
        _sum: { amount: true },
      }),
      this.prisma.fineCase.findMany({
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
          status: true,
          explanationDueAt: true,
          accused: { select: { fullName: true } },
        },
      }),
      this.prisma.fineCase.findMany({
        where: {
          ...stationFilter,
          status: {
            in: [CaseStatus.ORDER_ISSUED, CaseStatus.INSTALLMENT_ACTIVE],
          },
          paymentDueAt: { lte: now },
        },
        orderBy: { paymentDueAt: 'asc' },
        take: 6,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          status: true,
          paymentDueAt: true,
          accused: { select: { fullName: true } },
        },
      }),
      this.prisma.fineCase.findMany({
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
        take: 4,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          status: true,
          prescriptionDueAt: true,
          accused: { select: { fullName: true } },
        },
      }),
      this.prisma.fineCase.findMany({
        where: stationFilter,
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          caseNumber: true,
          licensePlate: true,
          offenseTitle: true,
          fineAmount: true,
          status: true,
          updatedAt: true,
          accused: { select: { fullName: true } },
        },
      }),
      this.prisma.fineCase.count({
        where: {
          ...stationFilter,
          status: {
            in: [CaseStatus.ORDER_ISSUED, CaseStatus.INSTALLMENT_ACTIVE],
          },
          paymentDueAt: { lte: now },
        },
      }),
      this.prisma.fineCase.count({
        where: {
          ...stationFilter,
          status: CaseStatus.ORDER_ISSUED,
          installmentRequestStatus: 'PENDING',
        },
      }),
      this.prisma.prosecutionApprovalStep.count({
        where: {
          stepOrder: 2,
          status: ApprovalStepStatus.PENDING,
          case: {
            ...stationFilter,
            status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
          },
        },
      }),
      this.prisma.prosecutionApprovalStep.count({
        where: {
          stepOrder: 3,
          status: ApprovalStepStatus.PENDING,
          case: {
            ...stationFilter,
            status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
          },
        },
      }),
      this.prisma.fineCase.count({
        where: {
          ...stationFilter,
          status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
          approvalSteps: {
            some: { stepOrder: 3, status: ApprovalStepStatus.APPROVED },
          },
        },
      }),
      this.prisma.fineCase.count({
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
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const status of Object.values(CaseStatus)) {
      statusCounts[status] = 0;
    }

    let totalCases = 0;
    let totalFineAmount = 0;
    for (const group of groupedByStatus) {
      statusCounts[group.status] = group._count._all;
      if (group.status !== CaseStatus.CANCELLED) {
        totalCases += group._count._all;
      }
      if (
        group.status !== CaseStatus.CANCELLED &&
        group.status !== CaseStatus.DISMISSED
      ) {
        totalFineAmount += group._sum.fineAmount ?? 0;
      }
    }

    const urgentCases: Array<{
      id: string;
      caseNumber: string;
      licensePlate: string;
      accusedName: string;
      status: string;
      dueDate: string;
      alertType:
        | 'EXPLANATION_DUE_SOON'
        | 'PAYMENT_OVERDUE'
        | 'PRESCRIPTION_EXPIRING';
    }> = [
      ...expiringPrescriptions
        .filter((item) => item.prescriptionDueAt !== null)
        .map((item) => ({
          id: item.id,
          caseNumber: item.caseNumber,
          licensePlate: item.licensePlate,
          accusedName: item.accused?.fullName ?? '-',
          status: item.status,
          dueDate: item.prescriptionDueAt!.toISOString(),
          alertType: 'PRESCRIPTION_EXPIRING' as const,
        })),
      ...overdueOrders
        .filter((item) => item.paymentDueAt !== null)
        .map((item) => ({
          id: item.id,
          caseNumber: item.caseNumber,
          licensePlate: item.licensePlate,
          accusedName: item.accused?.fullName ?? '-',
          status: item.status,
          dueDate: item.paymentDueAt!.toISOString(),
          alertType: 'PAYMENT_OVERDUE' as const,
        })),
      ...expiringNotices
        .filter((item) => item.explanationDueAt !== null)
        .map((item) => ({
          id: item.id,
          caseNumber: item.caseNumber,
          licensePlate: item.licensePlate,
          accusedName: item.accused?.fullName ?? '-',
          status: item.status,
          dueDate: item.explanationDueAt!.toISOString(),
          alertType: 'EXPLANATION_DUE_SOON' as const,
        })),
    ].slice(0, 6);

    const myTasks: DashboardTaskItem[] = [];
    if (user.role === UserRole.OFFICER) {
      myTasks.push(
        {
          key: 'returned',
          label: 'สำนวนถูกส่งกลับแก้ไข',
          count: statusCounts[CaseStatus.RETURNED_FOR_REVISION] ?? 0,
          description: 'ตรวจสอบข้อบกพร่อง แก้ไขและกดส่งพิจารณาใหม่',
          to: '/cases?status=RETURNED_FOR_REVISION',
          tone: 'crimson',
        },
        {
          key: 'draft',
          label: 'ร่างสำนวนรอออก พหน.1',
          count: statusCounts[CaseStatus.DRAFT] ?? 0,
          description: 'ตรวจสอบข้อมูลและออกหนังสือแจ้งข้อกล่าวหา พหน.1',
          to: '/cases?status=DRAFT',
          tone: 'navy',
        },
        {
          key: 'overdue-prosecution',
          label: 'เกินกำหนดชำระ รอเสนอส่งอัยการ',
          count: overdueOrderCount,
          description: 'ตรวจสอบยอดชำระและเสนอขออนุมัติส่งอัยการ ม.23',
          to: '/prosecution',
          tone: 'amber',
        },
      );
    } else if (user.role === UserRole.SUPERVISOR) {
      myTasks.push(
        {
          key: 'step2',
          label: 'รออนุมัติส่งอัยการ (ขั้นที่ 2)',
          count: pendingStep2Count,
          description: 'ตรวจสอบความครบถ้วนของสำนวนก่อนเสนอ ผกก.',
          to: '/prosecution',
          tone: 'indigo',
        },
        {
          key: 'explanation',
          label: 'รับคำชี้แจงแล้ว รอพิจารณา',
          count: statusCounts[CaseStatus.EXPLANATION_RECEIVED] ?? 0,
          description: 'พิจารณาออกคำสั่งปรับ พหน.2-1 หรือสั่งยุติเรื่อง',
          to: '/cases?status=EXPLANATION_RECEIVED',
          tone: 'navy',
        },
        {
          key: 'installment-req',
          label: 'คำร้องขอผ่อนชำระรออนุมัติ',
          count: pendingInstallmentReqCount,
          description: 'พิจารณาอนุมัติแผนผ่อนชำระรายเดือนจากประชาชน',
          to: '/cases?status=ORDER_ISSUED&installmentPending=true',
          tone: 'amber',
        },
      );
    } else if (user.role === UserRole.COMMANDER) {
      myTasks.push(
        {
          key: 'step3',
          label: 'รอ ผกก. ลงนามอนุมัติ (ขั้นที่ 3)',
          count: pendingStep3Count,
          description: 'สำนวนผ่านหัวหน้างานจราจรแล้ว รอลงนามอนุมัติ',
          to: '/prosecution',
          tone: 'indigo',
        },
        {
          key: 'ready-refer',
          label: 'อนุมัติครบ 3 ขั้น พร้อมส่งอัยการ',
          count: readyToReferCount,
          description: 'ออกเลขหนังสือนำส่งพนักงานอัยการตามมาตรา 23',
          to: '/prosecution',
          tone: 'crimson',
        },
        {
          key: 'cmd-prescription',
          label: 'สำนวนใกล้ครบอายุความ 1 ปี',
          count: expiringPrescriptionCount,
          description: 'กำกับเร่งรัดสำนวนที่เหลืออายุความไม่เกิน 30 วัน',
          to: '/cases',
          tone: 'amber',
        },
      );
    } else if (user.role === UserRole.FINANCE) {
      myTasks.push(
        {
          key: 'order-pay',
          label: 'สำนวนรอรับชำระ (พหน.2-1)',
          count: statusCounts[CaseStatus.ORDER_ISSUED] ?? 0,
          description: 'บันทึกรับชำระค่าปรับและออกใบเสร็จ e-Receipt',
          to: '/cases?status=ORDER_ISSUED',
          tone: 'emerald',
        },
        {
          key: 'installment-pay',
          label: 'สำนวนอยู่ระหว่างผ่อนชำระ',
          count: statusCounts[CaseStatus.INSTALLMENT_ACTIVE] ?? 0,
          description: 'ติดตามและบันทึกรับชำระค่างวดรายเดือน',
          to: '/cases?status=INSTALLMENT_ACTIVE',
          tone: 'amber',
        },
        {
          key: 'overdue-pay',
          label: 'เลยกำหนดชำระค่าปรับ',
          count: overdueOrderCount,
          description: 'ตรวจสอบสำนวนค้างชำระเพื่อติดตามการรับเงิน',
          to: '/cases?status=ORDER_ISSUED',
          tone: 'crimson',
        },
      );
    } else if (user.role === UserRole.ADMIN) {
      const [activeUsersCount, stationsCount] = await Promise.all([
        this.prisma.user.count({ where: { isActive: true } }),
        this.prisma.policeStation.count(),
      ]);
      myTasks.push(
        {
          key: 'admin-users',
          label: 'จัดการบัญชีเจ้าหน้าที่และสิทธิ์ (RBAC)',
          count: activeUsersCount,
          description: 'ดูแลบัญชีเจ้าหน้าที่ที่เปิดใช้งานและสิทธิ์การเข้าถึงทุกสถานี',
          to: '/settings/users',
          tone: 'navy',
        },
        {
          key: 'admin-stations',
          label: 'ข้อมูลหลัก (สถานีตำรวจ / ฐานความผิด)',
          count: stationsCount,
          description: 'บริหารรายชื่อสถานีตำรวจและตารางอัตราค่าปรับมาตรฐาน',
          to: '/settings/master-data',
          tone: 'indigo',
        },
        {
          key: 'admin-reports',
          label: 'รายงานภาพรวมและ Global Audit Log',
          count: totalCases,
          description: 'ตรวจสอบสถิติภาพรวมทั้งระบบและประวัติการเข้าถึงข้อมูล PDPA',
          to: '/reports',
          tone: 'emerald',
        },
      );
    }

    return {
      totalCases,
      statusCounts,
      totalFineAmount,
      totalCollectedAmount: collectedAgg._sum.amount ?? 0,
      urgentCases,
      myTasks,
      recentCases: recentCases.map((c) => ({
        id: c.id,
        caseNumber: c.caseNumber,
        licensePlate: c.licensePlate,
        offenseTitle: c.offenseTitle,
        fineAmount: c.fineAmount,
        status: c.status,
        accusedName: c.accused?.fullName ?? '-',
        updatedAt: c.updatedAt,
      })),
    };
  }
}
