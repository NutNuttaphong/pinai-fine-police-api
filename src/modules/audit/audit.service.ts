import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { buildUtf8BomCsv } from '../../common/utils/csv.util';
import { buildThaiDateRangeFilter } from '../../common/utils/date-range.util';
import {
  AuthUserPayload,
  UserRole,
} from '../../common/constants/domain.constants';
import { QueryAuditLogsDto } from './dto/audit.dto';

export interface AuditLogInput {
  caseId?: string;
  actorId?: string | null;
  action: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: AuditLogInput): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        caseId: input.caseId ?? null,
        actorId: input.actorId ?? null,
        action: input.action,
        beforeJson:
          input.before !== undefined ? JSON.stringify(input.before) : null,
        afterJson:
          input.after !== undefined ? JSON.stringify(input.after) : null,
        ipAddress: input.ipAddress ?? null,
      },
    });
  }

  private buildWhere(query: QueryAuditLogsDto, user?: AuthUserPayload) {
    const andClauses: Array<Record<string, unknown>> = [];

    if (user && user.role !== UserRole.ADMIN) {
      andClauses.push({
        OR: [
          { actor: { stationId: user.stationId } },
          { case: { stationId: user.stationId } },
        ],
      });
    }

    if (query.action?.trim()) {
      andClauses.push({ action: query.action.trim() });
    }

    const createdAtRange = buildThaiDateRangeFilter(
      query.dateFrom,
      query.dateTo,
    );
    if (createdAtRange) {
      andClauses.push({ createdAt: createdAtRange });
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      andClauses.push({
        OR: [
          { action: { contains: term } },
          { ipAddress: { contains: term } },
          { actor: { officerCode: { contains: term } } },
          { actor: { fullName: { contains: term } } },
          { case: { caseNumber: { contains: term } } },
        ],
      });
    }

    return andClauses.length > 0 ? { AND: andClauses } : {};
  }

  async findAll(query: QueryAuditLogsDto, user?: AuthUserPayload) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const where = this.buildWhere(query, user);

    const [items, total, distinctActions] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          actor: {
            select: {
              id: true,
              officerCode: true,
              rank: true,
              fullName: true,
              role: true,
            },
          },
          case: {
            select: { id: true, caseNumber: true },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
    ]);

    return {
      items,
      actions: distinctActions.map((a) => a.action),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async exportCsv(
    query: QueryAuditLogsDto,
    user?: AuthUserPayload,
  ): Promise<string> {
    const where = this.buildWhere(query, user);
    const items = await this.prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 2000,
      include: {
        actor: {
          select: {
            officerCode: true,
            rank: true,
            fullName: true,
            role: true,
          },
        },
        case: {
          select: { caseNumber: true },
        },
      },
    });

    return buildUtf8BomCsv(
      [
        'วันเวลา (ISO)',
        'การกระทำ (Action)',
        'รหัสเจ้าหน้าที่',
        'ผู้ดำเนินการ',
        'บทบาท',
        'เลขที่สำนวน',
        'IP Address',
        'ข้อมูลก่อนแก้ไข',
        'ข้อมูลหลังแก้ไข',
      ],
      items.map((item) => [
        item.createdAt.toISOString(),
        item.action,
        item.actor?.officerCode ?? 'CITIZEN-PORTAL',
        item.actor
          ? `${item.actor.rank} ${item.actor.fullName}`
          : 'ประชาชนผู้ถูกกล่าวหา (Citizen Portal)',
        item.actor?.role ?? 'CITIZEN',
        item.case?.caseNumber ?? '',
        item.ipAddress ?? '',
        item.beforeJson ?? '',
        item.afterJson ?? '',
      ]),
    );
  }
}
