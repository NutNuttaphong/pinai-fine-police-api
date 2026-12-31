import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { decryptPii } from '../../common/utils/pii-crypto.util';
import {
  MAX_IMAGES_PER_CASE,
  UploadedImageFile,
  validateEvidenceImage,
} from '../../common/utils/image-upload.util';
import { EvidenceStorageService } from '../../common/storage/storage.adapter';
import { CaseStatus } from '../../common/constants/domain.constants';
import { assertValidTransition } from '../cases/case-state-machine';
import {
  CitizenExplanationDto,
  CitizenInstallmentRequestDto,
  CitizenLookupDto,
} from './dto/citizen.dto';

interface CitizenTokenPayload {
  scope: 'CITIZEN_CASE';
  caseId: string;
}

@Injectable()
export class CitizenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
    private readonly storage: EvidenceStorageService,
  ) {}

  private safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private async verifyCitizenToken(
    authHeader: string | undefined,
    expectedCaseId: string,
  ): Promise<void> {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('กรุณายืนยันตัวตนประชาชนก่อนดำเนินการ');
    }
    const token = authHeader.slice(7).trim();
    try {
      const payload = await this.jwtService.verifyAsync<CitizenTokenPayload>(
        token,
      );
      if (
        payload.scope !== 'CITIZEN_CASE' ||
        payload.caseId !== expectedCaseId
      ) {
        throw new UnauthorizedException('โทเค็นไม่ตรงกับสำนวนที่ระบุ');
      }
    } catch {
      throw new UnauthorizedException(
        'เซสชันการตรวจสอบหมดอายุหรือไม่ถูกต้อง กรุณาค้นหาใหม่อีกครั้ง',
      );
    }
  }

  private async formatCitizenCase(caseId: string) {
    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id: caseId },
      include: {
        station: {
          select: { name: true, province: true, code: true, address: true, phone: true },
        },
        accused: { select: { fullName: true, nationalIdMasked: true } },
        documents: {
          orderBy: { issuedAt: 'desc' },
          select: {
            id: true,
            docType: true,
            docNumber: true,
            version: true,
            verificationCode: true,
            payloadJson: true,
            issuedAt: true,
            issuedBy: { select: { rank: true, fullName: true } },
          },
        },
        payments: {
          orderBy: { paidAt: 'desc' },
          select: {
            id: true,
            amount: true,
            paymentType: true,
            installmentNo: true,
            totalInstallments: true,
            referenceNo: true,
            receiptVerificationCode: true,
            paidAt: true,
            recordedBy: { select: { rank: true, fullName: true } },
          },
        },
        installments: {
          orderBy: { installmentNo: 'asc' },
          select: {
            id: true,
            installmentNo: true,
            dueDate: true,
            amount: true,
            status: true,
            paidAt: true,
          },
        },
        evidences: {
          orderBy: { uploadedAt: 'desc' },
          select: {
            id: true,
            originalName: true,
            caption: true,
            capturedAt: true,
            uploadedAt: true,
            source: true,
          },
        },
      },
    });

    if (!fineCase) {
      throw new NotFoundException('ไม่พบข้อมูลสำนวน');
    }

    const paidTotal = fineCase.payments.reduce((s, p) => s + p.amount, 0);
    const remainingFine = Math.max(0, fineCase.fineAmount - paidTotal);
    const nextUnpaidInstallment =
      fineCase.status === CaseStatus.INSTALLMENT_ACTIVE
        ? fineCase.installments.find((i) => i.status !== 'PAID')
        : undefined;
    const qrPayAmount = nextUnpaidInstallment
      ? Math.min(nextUnpaidInstallment.amount, remainingFine)
      : remainingFine;

    const sanitizedDocuments = fineCase.documents.map((doc) => {
      let safePayloadJson: string | undefined;
      if (doc.payloadJson) {
        try {
          const parsed = JSON.parse(doc.payloadJson) as Record<string, unknown>;
          safePayloadJson = JSON.stringify({
            fineAmount: parsed.fineAmount,
            explanationDueAt: parsed.explanationDueAt,
            paymentDueAt: parsed.paymentDueAt,
            prosecutorRefNo: parsed.prosecutorRefNo,
            referredAt: parsed.referredAt,
          });
        } catch {
          safePayloadJson = undefined;
        }
      }
      return {
        ...doc,
        payloadJson: safePayloadJson,
      };
    });

    return {
      id: fineCase.id,
      caseNumber: fineCase.caseNumber,
      ptmTicketNo: fineCase.ptmTicketNo,
      offenseTitle: fineCase.offenseTitle,
      offenseLawSection: fineCase.offenseLawSection,
      licensePlate: fineCase.licensePlate,
      incidentAt: fineCase.incidentAt,
      prescriptionDueAt: fineCase.prescriptionDueAt,
      location: fineCase.location,
      fineAmount: fineCase.fineAmount,
      paidTotal,
      remainingFine,
      nextInstallmentAmount: nextUnpaidInstallment?.amount ?? null,
      status: fineCase.status,
      noticeDeliveredAt: fineCase.noticeDeliveredAt,
      orderDeliveredAt: fineCase.orderDeliveredAt,
      postalTrackingNo: fineCase.postalTrackingNo,
      dismissReason: fineCase.dismissReason,
      prosecutorRefNo: fineCase.prosecutorRefNo,
      explanationDueAt: fineCase.explanationDueAt,
      explanationText: fineCase.explanationText,
      explanationAt: fineCase.explanationAt,
      paymentDueAt: fineCase.paymentDueAt,
      installmentRequestMonths: fineCase.installmentRequestMonths,
      installmentRequestStatus: fineCase.installmentRequestStatus,
      installmentRequestNote: fineCase.installmentRequestNote,
      installmentDecisionNote: fineCase.installmentDecisionNote,
      station: fineCase.station,
      accused: fineCase.accused,
      documents: sanitizedDocuments,
      payments: fineCase.payments,
      installments: fineCase.installments,
      officerEvidences: fineCase.evidences.filter((e) => e.source !== 'CITIZEN_EXPLANATION'),
      citizenEvidences: fineCase.evidences.filter((e) => e.source === 'CITIZEN_EXPLANATION'),
      promptPayPayload: `PINAI-FINE|${fineCase.caseNumber}|${qrPayAmount}`,
    };
  }

  async lookup(dto: CitizenLookupDto) {
    const ref = dto.referenceNo.trim();
    const candidates = await this.prisma.fineCase.findMany({
      where: {
        OR: [{ caseNumber: ref }, { ptmTicketNo: ref }],
        status: { notIn: [CaseStatus.DRAFT, CaseStatus.CANCELLED] },
      },
      include: { accused: true },
      orderBy: { createdAt: 'desc' },
    });

    const inputNationalId = dto.nationalId.trim();
    let matchedCase: (typeof candidates)[number] | null = null;
    for (const candidate of candidates) {
      if (!candidate.accused) continue;
      try {
        const decryptedId = decryptPii(candidate.accused.nationalIdEncrypted);
        if (this.safeEqual(decryptedId, inputNationalId)) {
          matchedCase = candidate;
          break;
        }
      } catch {
        continue;
      }
    }

    if (!matchedCase) {
      throw new UnauthorizedException(
        'ไม่พบข้อมูลสำนวน หรือเลขประจำตัวประชาชนไม่ตรงกับข้อมูลในระบบ',
      );
    }

    const citizenToken = await this.jwtService.signAsync(
      {
        scope: 'CITIZEN_CASE',
        caseId: matchedCase.id,
      } satisfies CitizenTokenPayload,
      { expiresIn: '30m' },
    );

    return {
      citizenToken,
      case: await this.formatCitizenCase(matchedCase.id),
    };
  }

  async submitExplanation(
    caseId: string,
    dto: CitizenExplanationDto,
    authHeader: string | undefined,
    ipAddress?: string,
  ) {
    await this.verifyCitizenToken(authHeader, caseId);

    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id: caseId },
    });
    if (!fineCase) {
      throw new NotFoundException('ไม่พบข้อมูลสำนวน');
    }

    if (fineCase.status !== CaseStatus.NOTICE_ISSUED) {
      throw new BadRequestException(
        'สามารถยื่นคำชี้แจงออนไลน์ได้เฉพาะสำนวนสถานะออกหนังสือแจ้งข้อกล่าวหา (พหน.1) เท่านั้น',
      );
    }
    assertValidTransition(fineCase.status, CaseStatus.EXPLANATION_RECEIVED);

    await this.prisma.fineCase.update({
      where: { id: caseId },
      data: {
        status: CaseStatus.EXPLANATION_RECEIVED,
        explanationText: dto.explanationText.trim(),
        explanationAt: new Date(),
      },
    });

    await this.auditService.record({
      caseId,
      actorId: null,
      action: 'CITIZEN_EXPLANATION_SUBMITTED',
      before: { status: fineCase.status },
      after: {
        status: CaseStatus.EXPLANATION_RECEIVED,
        source: 'CITIZEN_PORTAL',
      },
      ipAddress,
    });

    return this.formatCitizenCase(caseId);
  }

  async requestInstallment(
    caseId: string,
    dto: CitizenInstallmentRequestDto,
    authHeader: string | undefined,
    ipAddress?: string,
  ) {
    await this.verifyCitizenToken(authHeader, caseId);

    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id: caseId },
      include: { payments: { select: { amount: true } } },
    });
    if (!fineCase) {
      throw new NotFoundException('ไม่พบข้อมูลสำนวน');
    }

    if (fineCase.status !== CaseStatus.ORDER_ISSUED) {
      throw new BadRequestException(
        'สามารถยื่นคำร้องขอผ่อนชำระได้เฉพาะสำนวนที่ออกคำสั่งปรับ พหน.2-1 แล้วเท่านั้น',
      );
    }

    if (fineCase.installmentRequestStatus === 'APPROVED') {
      throw new BadRequestException('สำนวนนี้ได้รับอนุมัติแผนผ่อนชำระแล้ว');
    }
    if (fineCase.installmentRequestStatus === 'REJECTED') {
      throw new BadRequestException(
        'คำร้องขอผ่อนชำระของสำนวนนี้ถูกพิจารณาไม่อนุมัติแล้ว กรุณาชำระค่าปรับเต็มจำนวนหรือติดต่อสถานีตำรวจโดยตรง',
      );
    }
    if (
      fineCase.paymentDueAt &&
      Date.now() > fineCase.paymentDueAt.getTime()
    ) {
      throw new BadRequestException(
        'เลยกำหนดวันชำระค่าปรับตามคำสั่ง พหน.2-1 แล้ว ไม่สามารถยื่นคำร้องขอผ่อนชำระออนไลน์ได้',
      );
    }

    const paidSoFar = fineCase.payments.reduce((sum, p) => sum + p.amount, 0);
    const remaining = Math.max(0, fineCase.fineAmount - paidSoFar);
    if (remaining < 500) {
      throw new BadRequestException(
        'ยอดค่าปรับคงค้างต่ำกว่า 500 บาท ไม่เข้าเงื่อนไขการยื่นคำร้องขอผ่อนชำระรายเดือน',
      );
    }

    if (fineCase.prescriptionDueAt) {
      const lastDueDate = new Date(
        Date.now() + dto.requestedMonths * 30 * 86400000,
      );
      if (lastDueDate.getTime() > fineCase.prescriptionDueAt.getTime()) {
        const maxAllowedMonths = Math.floor(
          (fineCase.prescriptionDueAt.getTime() - Date.now()) /
            (30 * 86400000),
        );
        if (maxAllowedMonths < 2) {
          throw new BadRequestException(
            'ไม่สามารถขอผ่อนชำระได้ เนื่องจากระยะเวลาที่เหลือก่อนครบอายุความคดี 1 ปี น้อยกว่า 60 วัน',
          );
        }
        throw new BadRequestException(
          `จำนวนงวดที่ขอ (${dto.requestedMonths} งวด) เกินกำหนดอายุความคดี 1 ปี กรุณาเลือกไม่เกิน ${maxAllowedMonths} งวด`,
        );
      }
    }

    const note = `ขอผ่อนชำระ ${dto.requestedMonths} งวด — เหตุผล: ${dto.reason.trim()}`;

    await this.prisma.fineCase.update({
      where: { id: caseId },
      data: {
        installmentRequestNote: note,
        installmentRequestMonths: dto.requestedMonths,
        installmentRequestStatus: 'PENDING',
        installmentDecisionNote: null,
      },
    });

    await this.auditService.record({
      caseId,
      actorId: null,
      action: 'CITIZEN_INSTALLMENT_REQUESTED',
      after: {
        source: 'CITIZEN_PORTAL',
        requestedMonths: dto.requestedMonths,
        reason: dto.reason.trim(),
      },
      ipAddress,
    });

    return this.formatCitizenCase(caseId);
  }

  async uploadExplanationEvidences(
    caseId: string,
    files: UploadedImageFile[],
    caption: unknown,
    authHeader: string | undefined,
    ipAddress?: string,
  ) {
    const normalizedCaption = Array.isArray(caption)
      ? typeof caption[0] === 'string'
        ? caption[0]
        : undefined
      : typeof caption === 'string'
        ? caption
        : undefined;
    await this.verifyCitizenToken(authHeader, caseId);

    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id: caseId },
      include: {
        evidences: { select: { id: true, source: true } },
      },
    });
    if (!fineCase) {
      throw new NotFoundException('ไม่พบข้อมูลสำนวน');
    }

    if (
      fineCase.status !== CaseStatus.NOTICE_ISSUED &&
      fineCase.status !== CaseStatus.EXPLANATION_RECEIVED
    ) {
      throw new BadRequestException(
        'สามารถแนบหลักฐานประกอบคำชี้แจงได้เฉพาะช่วงรอคำชี้แจงหรือหลังยื่นคำชี้แจงแล้วเท่านั้น',
      );
    }

    if (!files || files.length === 0) {
      throw new BadRequestException('กรุณาเลือกรูปภาพหลักฐานอย่างน้อย 1 รูป');
    }

    const citizenCount = fineCase.evidences.filter(
      (e) => e.source === 'CITIZEN_EXPLANATION',
    ).length;
    if (citizenCount + files.length > 3) {
      throw new BadRequestException(
        `ประชาชนแนบรูปภาพประกอบคำชี้แจงได้สูงสุด 3 รูป (ปัจจุบันแนบแล้ว ${citizenCount} รูป)`,
      );
    }
    if (fineCase.evidences.length + files.length > MAX_IMAGES_PER_CASE) {
      throw new BadRequestException(
        `จำนวนรูปภาพรวมในสำนวนเกินขีดจำกัด (${MAX_IMAGES_PER_CASE} รูป)`,
      );
    }

    const validated = files.map((file) => ({
      file,
      meta: validateEvidenceImage(file),
    }));

    const savedFileNames: string[] = [];
    try {
      for (const item of validated) {
        const fileName = await this.storage.save(
          item.file.buffer,
          item.meta.ext,
          item.meta.mimeType,
        );
        savedFileNames.push(fileName);
        await this.prisma.caseEvidence.create({
          data: {
            caseId,
            fileName,
            originalName: item.meta.safeOriginalName,
            mimeType: item.meta.mimeType,
            fileSize: item.file.size,
            caption:
              normalizedCaption?.trim() ||
              'หลักฐานประกอบคำชี้แจงจากผู้ถูกกล่าวหา',
            source: 'CITIZEN_EXPLANATION',
            uploadedById: null,
          },
        });
      }

      await this.auditService.record({
        caseId,
        actorId: null,
        action: 'CITIZEN_EVIDENCE_UPLOADED',
        after: {
          source: 'CITIZEN_PORTAL',
          count: validated.length,
        },
        ipAddress,
      });

      return this.formatCitizenCase(caseId);
    } catch (err) {
      await Promise.all(savedFileNames.map((f) => this.storage.delete(f)));
      throw err;
    }
  }

  async getEvidenceFile(
    caseId: string,
    evidenceId: string,
    authHeader: string | undefined,
  ) {
    await this.verifyCitizenToken(authHeader, caseId);
    const evidence = await this.prisma.caseEvidence.findFirst({
      where: { id: evidenceId, caseId },
    });
    if (!evidence) {
      throw new NotFoundException('ไม่พบรูปภาพหลักฐานที่ระบุ');
    }
    const stream = await this.storage.readStream(evidence.fileName);
    return {
      stream,
      mimeType: evidence.mimeType,
      originalName: evidence.originalName,
    };
  }

  async verifyDocument(code: string) {
    const normalized = code.trim().toUpperCase();
    const doc = await this.prisma.caseDocument.findUnique({
      where: { verificationCode: normalized },
      include: {
        case: {
          select: {
            id: true,
            caseNumber: true,
            status: true,
            fineAmount: true,
            licensePlate: true,
            station: { select: { name: true, province: true } },
          },
        },
        issuedBy: { select: { rank: true, fullName: true } },
      },
    });

    if (doc) {
      let snapshotFineAmount = doc.case.fineAmount;
      try {
        const parsed = JSON.parse(doc.payloadJson) as { fineAmount?: unknown };
        if (typeof parsed.fineAmount === 'number') {
          snapshotFineAmount = parsed.fineAmount;
        }
      } catch {
        // Fallback to live case fineAmount when payloadJson has no fineAmount
      }
      const latestDoc = await this.prisma.caseDocument.findFirst({
        where: { caseId: doc.case.id, docType: doc.docType },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const latestVersion = latestDoc?.version ?? doc.version;

      return {
        valid: true,
        verificationCode: doc.verificationCode,
        docType: doc.docType,
        docNumber: doc.docNumber,
        version: doc.version,
        latestVersion,
        hasNewerVersion: latestVersion > doc.version,
        issuedAt: doc.issuedAt,
        issuedBy: `${doc.issuedBy.rank} ${doc.issuedBy.fullName}`,
        caseNumber: doc.case.caseNumber,
        caseStatus: doc.case.status,
        licensePlate: doc.case.licensePlate,
        fineAmount: snapshotFineAmount,
        stationName: doc.case.station.name,
        province: doc.case.station.province,
      };
    }

    const payment = await this.prisma.paymentRecord.findUnique({
      where: { receiptVerificationCode: normalized },
      include: {
        case: {
          select: {
            caseNumber: true,
            status: true,
            fineAmount: true,
            licensePlate: true,
            station: { select: { name: true, province: true } },
          },
        },
        recordedBy: { select: { rank: true, fullName: true } },
      },
    });

    if (payment) {
      return {
        valid: true,
        verificationCode: payment.receiptVerificationCode,
        docType: 'PAYMENT_RECEIPT',
        docNumber: payment.referenceNo,
        version: payment.installmentNo,
        issuedAt: payment.paidAt,
        issuedBy: `${payment.recordedBy.rank} ${payment.recordedBy.fullName}`,
        caseNumber: payment.case.caseNumber,
        caseStatus: payment.case.status,
        licensePlate: payment.case.licensePlate,
        fineAmount: payment.case.fineAmount,
        paidAmount: payment.amount,
        paymentType: payment.paymentType,
        installmentNo: payment.installmentNo,
        totalInstallments: payment.totalInstallments,
        stationName: payment.case.station.name,
        province: payment.case.station.province,
      };
    }

    throw new NotFoundException(
      'ไม่พบรหัสยืนยันเอกสารหรือใบเสร็จนี้ในระบบ กรุณาตรวจสอบความถูกต้องของ QR Code',
    );
  }
}
