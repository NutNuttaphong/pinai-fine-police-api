import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthUserPayload,
  CaseStatus,
} from '../../common/constants/domain.constants';
import {
  MAX_IMAGES_PER_CASE,
  UploadedImageFile,
  validateEvidenceImage,
} from '../../common/utils/image-upload.util';
import { EvidenceStorageService } from '../../common/storage/storage.adapter';
import { CasesService } from './cases.service';

@Injectable()
export class CaseEvidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly casesService: CasesService,
    private readonly storage: EvidenceStorageService,
  ) {}

  async uploadEvidences(
    id: string,
    files: UploadedImageFile[],
    caption: string | undefined,
    capturedAt: string | undefined,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);

    if (
      fineCase.status === CaseStatus.PAID_CLOSED ||
      fineCase.status === CaseStatus.DISMISSED ||
      fineCase.status === CaseStatus.CANCELLED ||
      fineCase.status === CaseStatus.REFERRED_PROSECUTOR
    ) {
      throw new BadRequestException(
        'ไม่สามารถเพิ่มรูปภาพหลักฐานในสำนวนที่ปิดคดี ยุติเรื่อง หรือส่งอัยการแล้วได้',
      );
    }

    if (!files || files.length === 0) {
      throw new BadRequestException('กรุณาเลือกรูปภาพอย่างน้อย 1 รูป');
    }

    const existingCount = fineCase.evidences.length;
    if (existingCount + files.length > MAX_IMAGES_PER_CASE) {
      throw new BadRequestException(
        `แนบรูปภาพได้สูงสุด ${MAX_IMAGES_PER_CASE} รูปต่อสำนวน (ปัจจุบันมีแล้ว ${existingCount} รูป)`,
      );
    }

    const validated = files.map((file) => ({
      file,
      meta: validateEvidenceImage(file),
    }));

    const parsedCapturedAt = capturedAt ? new Date(capturedAt) : null;
    const savedFileNames: string[] = [];
    try {
      const createdRecords = [];
      for (const item of validated) {
        const fileName = await this.storage.save(
          item.file.buffer,
          item.meta.ext,
          item.meta.mimeType,
        );
        savedFileNames.push(fileName);

        const rec = await this.prisma.caseEvidence.create({
          data: {
            caseId: id,
            fileName,
            originalName: item.meta.safeOriginalName,
            mimeType: item.meta.mimeType,
            fileSize: item.file.size,
            caption: caption?.trim() || null,
            capturedAt: parsedCapturedAt,
            uploadedById: user.sub,
          },
        });
        createdRecords.push(rec);
      }

      await this.auditService.record({
        caseId: id,
        actorId: user.sub,
        action: 'EVIDENCE_PHOTOS_UPLOADED',
        after: {
          count: createdRecords.length,
          capturedAt: parsedCapturedAt?.toISOString() ?? null,
          files: createdRecords.map((r) => r.originalName),
        },
        ipAddress,
      });

      return this.casesService.findOne(id, user);
    } catch (err) {
      await Promise.all(savedFileNames.map((f) => this.storage.delete(f)));
      throw err;
    }
  }

  async getEvidenceFile(
    caseId: string,
    evidenceId: string,
    user: AuthUserPayload,
  ) {
    const fineCase = await this.prisma.fineCase.findUnique({
      where: { id: caseId },
      select: { id: true, stationId: true },
    });

    if (!fineCase) {
      throw new NotFoundException('ไม่พบสำนวนพินัยที่ระบุ');
    }
    this.casesService.assertStationAccess(fineCase.stationId, user);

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

  async deleteEvidence(
    caseId: string,
    evidenceId: string,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(caseId, user);

    if (
      fineCase.status === CaseStatus.PAID_CLOSED ||
      fineCase.status === CaseStatus.DISMISSED ||
      fineCase.status === CaseStatus.CANCELLED ||
      fineCase.status === CaseStatus.REFERRED_PROSECUTOR
    ) {
      throw new BadRequestException(
        'ไม่สามารถลบรูปภาพหลักฐานในสำนวนที่ปิดคดีหรือส่งอัยการแล้วได้',
      );
    }

    const evidence = await this.prisma.caseEvidence.findFirst({
      where: { id: evidenceId, caseId },
    });

    if (!evidence) {
      throw new NotFoundException('ไม่พบรูปภาพหลักฐานที่ระบุ');
    }

    if (evidence.source === 'CITIZEN_EXPLANATION') {
      throw new ForbiddenException(
        'ไม่สามารถลบพยานหลักฐานแก้ข้อกล่าวหาที่ประชาชนยื่นผ่าน Citizen Portal ได้',
      );
    }

    await this.prisma.caseEvidence.delete({ where: { id: evidence.id } });
    await this.storage.delete(evidence.fileName);

    await this.auditService.record({
      caseId,
      actorId: user.sub,
      action: 'EVIDENCE_PHOTO_DELETED',
      before: { evidenceId: evidence.id, originalName: evidence.originalName },
      ipAddress,
    });

    return this.casesService.findOne(caseId, user);
  }
}
