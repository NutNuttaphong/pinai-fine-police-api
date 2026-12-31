import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AuthUserPayload,
  CaseStatus,
  UserRole,
} from '../../common/constants/domain.constants';
import { buildUtf8BomCsv } from '../../common/utils/csv.util';
import { buildThaiDateRangeFilter } from '../../common/utils/date-range.util';
import { QueryReportDto } from './dto/report.dto';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private buildCaseWhere(query: QueryReportDto, user: AuthUserPayload) {
    const where: Record<string, unknown> = {};
    if (user.role !== UserRole.ADMIN) {
      where.stationId = user.stationId;
    } else if (query.stationId) {
      where.stationId = query.stationId;
    }

    const incidentAtRange = buildThaiDateRangeFilter(
      query.dateFrom,
      query.dateTo,
    );
    if (incidentAtRange) {
      where.incidentAt = incidentAtRange;
    }

    return where;
  }

  async getSummary(query: QueryReportDto, user: AuthUserPayload) {
    const caseWhere = this.buildCaseWhere(query, user);
    const stationWhere =
      user.role === UserRole.ADMIN
        ? query.stationId
          ? { id: query.stationId }
          : {}
        : { id: user.stationId };

    const [statusGroups, stationStatusGroups, offenseGroups, stations] =
      await Promise.all([
        this.prisma.fineCase.groupBy({
          by: ['status'],
          where: caseWhere,
          _count: { _all: true },
          _sum: { fineAmount: true },
        }),
        this.prisma.fineCase.groupBy({
          by: ['stationId', 'status'],
          where: caseWhere,
          _count: { _all: true },
          _sum: { fineAmount: true },
        }),
        this.prisma.fineCase.groupBy({
          by: ['offenseCode', 'offenseTitle'],
          where: {
            ...caseWhere,
            status: { notIn: [CaseStatus.CANCELLED, CaseStatus.DISMISSED] },
          },
          _count: { _all: true },
          _sum: { fineAmount: true },
          orderBy: { _count: { offenseCode: 'desc' } },
          take: 10,
        }),
        this.prisma.policeStation.findMany({
          where: stationWhere,
          orderBy: { code: 'asc' },
        }),
      ]);

    const paidAtRange = buildThaiDateRangeFilter(query.dateFrom, query.dateTo);
    // Aggregate collected payments in the database per station (reconciled by actual paidAt date range)
    const stationPaymentAggs = await Promise.all(
      stations.map(async (st) => {
        const agg = await this.prisma.paymentRecord.aggregate({
          where: {
            case: { stationId: st.id },
            ...(paidAtRange ? { paidAt: paidAtRange } : {}),
          },
          _sum: { amount: true },
        });
        return { stationId: st.id, collected: agg._sum.amount ?? 0 };
      }),
    );

    const statusCounts: Record<string, number> = {};
    for (const s of Object.values(CaseStatus)) {
      statusCounts[s] = 0;
    }

    const collectibleStatuses = new Set<string>([
      CaseStatus.ORDER_ISSUED,
      CaseStatus.INSTALLMENT_ACTIVE,
      CaseStatus.PENDING_PROSECUTION_APPROVAL,
      CaseStatus.PAID_CLOSED,
      CaseStatus.REFERRED_PROSECUTOR,
    ]);
    const excludedFromFineTotals = new Set<string>([
      CaseStatus.CANCELLED,
      CaseStatus.DISMISSED,
    ]);

    let totalCases = 0;
    let totalFineAmount = 0;
    let collectibleFineAmount = 0;
    for (const g of statusGroups) {
      statusCounts[g.status] = g._count._all;
      if (g.status !== CaseStatus.CANCELLED) {
        totalCases += g._count._all;
      }
      const sum = g._sum.fineAmount ?? 0;
      if (!excludedFromFineTotals.has(g.status)) {
        totalFineAmount += sum;
      }
      if (collectibleStatuses.has(g.status)) {
        collectibleFineAmount += sum;
      }
    }

    const collectedByStation = new Map<string, number>();
    let totalCollectedAmount = 0;
    for (const row of stationPaymentAggs) {
      totalCollectedAmount += row.collected;
      collectedByStation.set(row.stationId, row.collected);
    }

    const byStation = stations.map((st) => {
      const rows = stationStatusGroups.filter((g) => g.stationId === st.id);
      const countStatus = (s: CaseStatus) =>
        rows.find((r) => r.status === s)?._count._all ?? 0;
      const stTotalCases = rows
        .filter((r) => r.status !== CaseStatus.CANCELLED)
        .reduce((sum, r) => sum + r._count._all, 0);
      const stTotalFine = rows
        .filter((r) => !excludedFromFineTotals.has(r.status))
        .reduce((sum, r) => sum + (r._sum.fineAmount ?? 0), 0);
      const stCollected = collectedByStation.get(st.id) ?? 0;

      return {
        stationId: st.id,
        stationCode: st.code,
        stationName: st.name,
        province: st.province,
        totalCases: stTotalCases,
        paidClosed: countStatus(CaseStatus.PAID_CLOSED),
        dismissed: countStatus(CaseStatus.DISMISSED),
        pendingProsecution: countStatus(
          CaseStatus.PENDING_PROSECUTION_APPROVAL,
        ),
        referredProsecutor: countStatus(CaseStatus.REFERRED_PROSECUTOR),
        returnedForRevision: countStatus(CaseStatus.RETURNED_FOR_REVISION),
        totalFineAmount: stTotalFine,
        collectedAmount: stCollected,
      };
    });

    const collectionRatePercent =
      collectibleFineAmount > 0
        ? Math.min(
            100,
            Math.round((totalCollectedAmount / collectibleFineAmount) * 1000) /
              10,
          )
        : 0;

    return {
      overview: {
        totalCases,
        totalFineAmount,
        collectibleFineAmount,
        totalCollectedAmount,
        collectionRatePercent,
        paidClosedCount: statusCounts[CaseStatus.PAID_CLOSED] ?? 0,
        pendingApprovalCount:
          statusCounts[CaseStatus.PENDING_PROSECUTION_APPROVAL] ?? 0,
        referredProsecutorCount:
          statusCounts[CaseStatus.REFERRED_PROSECUTOR] ?? 0,
        returnedForRevisionCount:
          statusCounts[CaseStatus.RETURNED_FOR_REVISION] ?? 0,
      },
      statusCounts,
      byStation,
      byOffense: offenseGroups.map((o) => ({
        offenseCode: o.offenseCode,
        offenseTitle: o.offenseTitle,
        caseCount: o._count._all,
        totalFineAmount: o._sum.fineAmount ?? 0,
      })),
    };
  }

  async exportCsv(query: QueryReportDto, user: AuthUserPayload): Promise<string> {
    const summary = await this.getSummary(query, user);
    return buildUtf8BomCsv(
      [
        'รหัสสถานี',
        'สถานีตำรวจ',
        'จังหวัด',
        'สำนวนทั้งหมด',
        'ชำระครบแล้ว',
        'ยุติเรื่อง',
        'ส่งกลับแก้ไข',
        'รออนุมัติส่งอัยการ',
        'ส่งอัยการ ม.23',
        'ยอดค่าปรับรวม (บาท)',
        'ยอดจัดเก็บแล้ว (บาท)',
      ],
      summary.byStation.map((s) => [
        s.stationCode,
        s.stationName,
        s.province,
        s.totalCases,
        s.paidClosed,
        s.dismissed,
        s.returnedForRevision,
        s.pendingProsecution,
        s.referredProsecutor,
        s.totalFineAmount,
        s.collectedAmount,
      ]),
    );
  }
}
