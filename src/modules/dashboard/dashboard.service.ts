import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AuthUserPayload,
  CaseStatus,
  UserRole,
} from '../../common/constants/domain.constants';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(user: AuthUserPayload) {
    const stationFilter =
      user.role === UserRole.ADMIN ? {} : { stationId: user.stationId };

    const now = new Date();
    const soonThreshold = new Date(now.getTime() + 7 * 86400000);

    const [
      groupedByStatus,
      collectedAgg,
      expiringNotices,
      overdueOrders,
      recentCases,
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
    ]);

    const statusCounts: Record<string, number> = {};
    for (const status of Object.values(CaseStatus)) {
      statusCounts[status] = 0;
    }

    let totalCases = 0;
    let totalFineAmount = 0;
    for (const group of groupedByStatus) {
      statusCounts[group.status] = group._count._all;
      totalCases += group._count._all;
      totalFineAmount += group._sum.fineAmount ?? 0;
    }

    const urgentCases: Array<{
      id: string;
      caseNumber: string;
      licensePlate: string;
      accusedName: string;
      status: string;
      dueDate: string;
      alertType: 'EXPLANATION_DUE_SOON' | 'PAYMENT_OVERDUE';
    }> = [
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

    return {
      totalCases,
      statusCounts,
      totalFineAmount,
      totalCollectedAmount: collectedAgg._sum.amount ?? 0,
      urgentCases,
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
