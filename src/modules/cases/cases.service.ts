import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthUserPayload,
  CaseStatus,
  UserRole,
} from '../../common/constants/domain.constants';
import {
  decryptPii,
  encryptPii,
  maskNationalId,
} from '../../common/utils/pii-crypto.util';
import { calculatePrescriptionDueDate } from './case-state-machine';
import { CreateCaseDto, QueryCasesDto, UpdateCaseDto } from './dto/case.dto';

@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  assertStationAccess(stationId: string, user: AuthUserPayload): void {
    if (user.role !== UserRole.ADMIN && stationId !== user.stationId) {
      throw new ForbiddenException(
        'ไม่สามารถเข้าถึงสำนวนของสถานีตำรวจอื่นได้',
      );
    }
  }

  private assertValidIncidentAt(incidentAt: Date): void {
    if (Number.isNaN(incidentAt.getTime())) {
      throw new BadRequestException('วันและเวลาที่เกิดเหตุไม่ถูกต้อง');
    }
    const maxAllowedMs = Date.now() + 5 * 60 * 1000;
    if (incidentAt.getTime() > maxAllowedMs) {
      throw new BadRequestException('วันและเวลาที่เกิดเหตุต้องไม่เป็นเวลาในอนาคต');
    }
  }

  private async allocateCaseNumberTx(
    tx: Prisma.TransactionClient,
    stationId: string,
  ): Promise<string> {
    const station = await tx.policeStation.findUnique({
      where: { id: stationId },
    });
    const stationCode = station?.code.replace('STN-', '') ?? '00000';
    const thaiYear = new Date().getFullYear() + 543;
    const prefix = `พน.${thaiYear}/${stationCode}-`;

    const existingSequence = await tx.stationSequence.findUnique({
      where: { stationId_thaiYear: { stationId, thaiYear } },
    });

    let nextSeq: number;
    if (!existingSequence) {
      // Seed sequence from highest existing case number for backward compatibility
      const existingYearCases = await tx.fineCase.findMany({
        where: { stationId, caseNumber: { startsWith: prefix } },
        select: { caseNumber: true },
      });
      const maxExisting = existingYearCases.reduce((max, row) => {
        const suffix = Number(row.caseNumber.slice(prefix.length));
        return Number.isFinite(suffix) ? Math.max(max, suffix) : max;
      }, 0);

      const createdSeq = await tx.stationSequence.create({
        data: { stationId, thaiYear, lastSeq: maxExisting + 1 },
      });
      nextSeq = createdSeq.lastSeq;
    } else {
      const updatedSeq = await tx.stationSequence.update({
        where: { stationId_thaiYear: { stationId, thaiYear } },
        data: { lastSeq: { increment: 1 } },
      });
      nextSeq = updatedSeq.lastSeq;
    }

    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }

  async findAll(query: QueryCasesDto, user: AuthUserPayload) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (user.role !== UserRole.ADMIN) {
      where.stationId = user.stationId;
    }
    if (query.status) {
      where.status = query.status;
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { caseNumber: { contains: term } },
        { ptmTicketNo: { contains: term } },
        { licensePlate: { contains: term } },
        { offenseTitle: { contains: term } },
        { accused: { fullName: { contains: term } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.fineCase.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          station: true,
          officer: {
            select: { id: true, officerCode: true, rank: true, fullName: true },
          },
          accused: {
            select: {
              id: true,
              nationalIdMasked: true,
              fullName: true,
              phone: true,
            },
          },
          _count: {
            select: { evidences: true },
          },
          approvalSteps: {
            orderBy: [{ round: 'desc' }, { stepOrder: 'asc' }],
            take: 3,
            select: {
              id: true,
              round: true,
              stepOrder: true,
              requiredRole: true,
              stepTitle: true,
              status: true,
            },
          },
        },
      }),
      this.prisma.fineCase.count({ where }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(id: string, user: AuthUserPayload) {
    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id },
      include: {
        station: true,
        officer: {
          select: { id: true, officerCode: true, rank: true, fullName: true },
        },
        revisionReturnedBy: {
          select: { id: true, officerCode: true, rank: true, fullName: true },
        },
        accused: {
          select: {
            id: true,
            nationalIdMasked: true,
            fullName: true,
            address: true,
            phone: true,
          },
        },
        documents: {
          orderBy: { issuedAt: 'desc' },
          include: {
            issuedBy: {
              select: { id: true, rank: true, fullName: true, officerCode: true },
            },
          },
        },
        evidences: {
          orderBy: { uploadedAt: 'desc' },
          include: {
            uploadedBy: {
              select: { id: true, rank: true, fullName: true, officerCode: true },
            },
          },
        },
        payments: {
          orderBy: { paidAt: 'desc' },
          include: {
            recordedBy: {
              select: { id: true, rank: true, fullName: true },
            },
          },
        },
        installments: {
          orderBy: { installmentNo: 'asc' },
        },
        approvalSteps: {
          orderBy: [{ round: 'desc' }, { stepOrder: 'asc' }],
          include: {
            decidedBy: {
              select: { id: true, rank: true, fullName: true, officerCode: true },
            },
          },
        },
        auditLogs: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            actor: {
              select: { id: true, rank: true, fullName: true, officerCode: true },
            },
          },
        },
      },
    });

    if (!fineCase) {
      throw new NotFoundException('ไม่พบสำนวนพินัยที่ระบุ');
    }

    this.assertStationAccess(fineCase.stationId, user);
    return fineCase;
  }

  async create(dto: CreateCaseDto, user: AuthUserPayload, ipAddress?: string) {
    const incidentAtDate = new Date(dto.incidentAt);
    this.assertValidIncidentAt(incidentAtDate);

    const created = await this.prisma.$transaction(async (tx) => {
      const caseNumber = await this.allocateCaseNumberTx(tx, user.stationId);
      return tx.fineCase.create({
        data: {
          caseNumber,
          ptmTicketNo: dto.ptmTicketNo?.trim() || null,
          ticketType: dto.ticketType,
          offenseCode: dto.offenseCode,
          offenseTitle: dto.offenseTitle,
          offenseLawSection: dto.offenseLawSection,
          licensePlate: dto.licensePlate.trim(),
          vehicleType: dto.vehicleType?.trim() || 'รถยนต์ส่วนบุคคล',
          incidentAt: incidentAtDate,
          prescriptionDueAt: calculatePrescriptionDueDate(incidentAtDate),
          location: dto.location.trim(),
          fineAmount: dto.fineAmount,
          status: CaseStatus.DRAFT,
          stationId: user.stationId,
          officerId: user.sub,
          accused: {
            create: {
              nationalIdMasked: maskNationalId(dto.accusedNationalId),
              nationalIdEncrypted: encryptPii(dto.accusedNationalId),
              fullName: dto.accusedFullName.trim(),
              address: dto.accusedAddress.trim(),
              phone: dto.accusedPhone?.trim() || null,
            },
          },
        },
        include: {
          station: true,
          accused: {
            select: {
              id: true,
              nationalIdMasked: true,
              fullName: true,
              address: true,
              phone: true,
            },
          },
        },
      });
    });

    await this.auditService.record({
      caseId: created.id,
      actorId: user.sub,
      action: 'CASE_CREATED',
      after: { caseNumber: created.caseNumber, status: created.status },
      ipAddress,
    });

    return created;
  }

  async updateCase(
    id: string,
    dto: UpdateCaseDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.findOne(id, user);
    if (
      fineCase.status !== CaseStatus.DRAFT &&
      fineCase.status !== CaseStatus.RETURNED_FOR_REVISION
    ) {
      throw new BadRequestException(
        'แก้ไขข้อมูลสำนวนได้เฉพาะสถานะร่างสำนวนหรือสำนวนที่ถูกส่งกลับเพื่อแก้ไขเท่านั้น',
      );
    }

    const isPostOrderOrPaid =
      fineCase.orderIssuedAt !== null ||
      fineCase.payments.length > 0 ||
      fineCase.installments.length > 0;
    if (
      isPostOrderOrPaid &&
      (dto.fineAmount !== undefined ||
        dto.offenseCode !== undefined ||
        dto.offenseTitle !== undefined ||
        dto.offenseLawSection !== undefined)
    ) {
      throw new BadRequestException(
        'ไม่สามารถแก้ไขฐานความผิดหรือยอดค่าปรับหลังจากออกคำสั่งปรับ พหน.2-1 หรือมีการรับชำระเงินแล้ว',
      );
    }

    const caseData: Record<string, unknown> = {};
    if (dto.ptmTicketNo !== undefined) {
      caseData.ptmTicketNo = dto.ptmTicketNo.trim() || null;
    }
    if (dto.ticketType !== undefined) caseData.ticketType = dto.ticketType;
    if (dto.offenseCode !== undefined) caseData.offenseCode = dto.offenseCode;
    if (dto.offenseTitle !== undefined) {
      caseData.offenseTitle = dto.offenseTitle.trim();
    }
    if (dto.offenseLawSection !== undefined) {
      caseData.offenseLawSection = dto.offenseLawSection.trim();
    }
    if (dto.licensePlate !== undefined) {
      caseData.licensePlate = dto.licensePlate.trim();
    }
    if (dto.vehicleType !== undefined) {
      caseData.vehicleType = dto.vehicleType.trim() || 'รถยนต์ส่วนบุคคล';
    }
    if (dto.incidentAt !== undefined) {
      const incidentDate = new Date(dto.incidentAt);
      this.assertValidIncidentAt(incidentDate);
      caseData.incidentAt = incidentDate;
      caseData.prescriptionDueAt = calculatePrescriptionDueDate(incidentDate);
    }
    if (dto.location !== undefined) caseData.location = dto.location.trim();
    if (dto.fineAmount !== undefined) caseData.fineAmount = dto.fineAmount;

    const accusedData: Record<string, unknown> = {};
    if (dto.accusedNationalId !== undefined) {
      accusedData.nationalIdMasked = maskNationalId(dto.accusedNationalId);
      accusedData.nationalIdEncrypted = encryptPii(dto.accusedNationalId);
    }
    if (dto.accusedFullName !== undefined) {
      accusedData.fullName = dto.accusedFullName.trim();
    }
    if (dto.accusedAddress !== undefined) {
      accusedData.address = dto.accusedAddress.trim();
    }
    if (dto.accusedPhone !== undefined) {
      accusedData.phone = dto.accusedPhone.trim() || null;
    }

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(caseData).length > 0) {
        await tx.fineCase.update({
          where: { id },
          data: caseData,
        });
      }
      if (Object.keys(accusedData).length > 0 && fineCase.accused) {
        await tx.accusedPerson.update({
          where: { caseId: id },
          data: accusedData,
        });
      }
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'CASE_UPDATED',
      before: {
        offenseCode: fineCase.offenseCode,
        licensePlate: fineCase.licensePlate,
        location: fineCase.location,
        fineAmount: fineCase.fineAmount,
      },
      after: {
        updatedFields: [
          ...Object.keys(caseData),
          ...Object.keys(accusedData),
        ],
      },
      ipAddress,
    });

    return this.findOne(id, user);
  }

  async revealNationalId(
    id: string,
    reason: string,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const trimmedReason = reason?.trim() ?? '';
    if (trimmedReason.length < 5) {
      throw new BadRequestException(
        'กรุณาระบุเหตุผลการเปิดดูอย่างน้อย 5 ตัวอักษร',
      );
    }

    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id },
      select: {
        id: true,
        caseNumber: true,
        stationId: true,
        accused: {
          select: {
            fullName: true,
            nationalIdEncrypted: true,
            nationalIdMasked: true,
          },
        },
      },
    });

    if (!fineCase || !fineCase.accused) {
      throw new NotFoundException('ไม่พบสำนวนหรือข้อมูลผู้ถูกกล่าวหาที่ระบุ');
    }

    this.assertStationAccess(fineCase.stationId, user);

    let digits = '';
    try {
      digits = decryptPii(fineCase.accused.nationalIdEncrypted).replace(
        /\D/g,
        '',
      );
    } catch {
      throw new BadRequestException(
        'ไม่สามารถถอดรหัสเลขประจำตัวประชาชนได้ กรุณาติดต่อผู้ดูแลระบบ',
      );
    }

    const formatted =
      digits.length === 13
        ? `${digits[0]}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits[12]}`
        : digits;

    await this.auditService.record({
      caseId: fineCase.id,
      actorId: user.sub,
      action: 'PII_NATIONAL_ID_REVEALED',
      after: {
        caseNumber: fineCase.caseNumber,
        reason: trimmedReason,
      },
      ipAddress,
    });

    return {
      caseId: fineCase.id,
      caseNumber: fineCase.caseNumber,
      fullName: fineCase.accused.fullName,
      nationalId: digits,
      nationalIdFormatted: formatted,
      revealedAt: new Date().toISOString(),
    };
  }
}
