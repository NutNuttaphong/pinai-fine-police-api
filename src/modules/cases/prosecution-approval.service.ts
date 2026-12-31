import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ApprovalStepStatus,
  AuthUserPayload,
  CaseStatus,
  DocumentType,
  PROSECUTION_APPROVAL_CHAIN,
  UserRole,
} from '../../common/constants/domain.constants';
import {
  assertValidTransition,
  generateVerificationCode,
  isProsecutionApprovalComplete,
} from './case-state-machine';
import { CasesService } from './cases.service';
import {
  DecideApprovalStepDto,
  ReferProsecutorDto,
  RequestProsecutionApprovalDto,
} from './dto/case.dto';

@Injectable()
export class ProsecutionApprovalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly casesService: CasesService,
  ) {}

  async requestApproval(
    id: string,
    dto: RequestProsecutionApprovalDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    assertValidTransition(
      fineCase.status,
      CaseStatus.PENDING_PROSECUTION_APPROVAL,
    );

    const now = new Date();
    const isObjected = dto.referralTrigger === 'OBJECTED';
    if (!isObjected) {
      const hasOverdueInstallment = fineCase.installments.some(
        (s) => s.status !== 'PAID' && s.dueDate.getTime() < now.getTime(),
      );
      const isPaymentOverdue =
        (fineCase.paymentDueAt !== null &&
          fineCase.paymentDueAt.getTime() < now.getTime()) ||
        hasOverdueInstallment;
      if (!isPaymentOverdue) {
        throw new BadRequestException(
          'ยังไม่พ้นกำหนดชำระค่าปรับตามคำสั่ง พหน.2-1 จึงยังไม่สามารถเสนอขออนุมัติส่งอัยการได้ (หากผู้ถูกกล่าวหาปฏิเสธ/โต้แย้งคำสั่ง พหน.2-1 กรุณาเลือกเหตุส่งอัยการแบบปฏิเสธคำสั่งตาม ม.23)',
        );
      }
    }

    const formattedNotes =
      isObjected && !dto.notes.includes('ปฏิเสธ') && !dto.notes.includes('โต้แย้ง')
        ? `[ผู้ถูกกล่าวหาปฏิเสธ/โต้แย้งคำสั่ง พหน.2-1 ม.23] ${dto.notes.trim()}`
        : dto.notes.trim();

    const lastRound = fineCase.approvalSteps.reduce(
      (max, step) => Math.max(max, step.round),
      0,
    );
    const nextRound = lastRound + 1;

    await this.prisma.$transaction(async (tx) => {
      await tx.fineCase.update({
        where: { id },
        data: { status: CaseStatus.PENDING_PROSECUTION_APPROVAL },
      });

      for (const def of PROSECUTION_APPROVAL_CHAIN) {
        const isStepOne = def.stepOrder === 1;
        await tx.prosecutionApprovalStep.create({
          data: {
            caseId: id,
            round: nextRound,
            stepOrder: def.stepOrder,
            requiredRole: def.requiredRole,
            stepTitle: def.stepTitle,
            status: isStepOne
              ? ApprovalStepStatus.APPROVED
              : def.stepOrder === 2
                ? ApprovalStepStatus.PENDING
                : ApprovalStepStatus.WAITING,
            comment: isStepOne ? formattedNotes : null,
            decidedById: isStepOne ? user.sub : null,
            decidedAt: isStepOne ? now : null,
          },
        });
      }
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'PROSECUTION_APPROVAL_REQUESTED',
      before: { status: fineCase.status },
      after: {
        status: CaseStatus.PENDING_PROSECUTION_APPROVAL,
        round: nextRound,
        referralTrigger: isObjected ? 'OBJECTED' : 'OVERDUE',
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async decideStep(
    id: string,
    stepOrder: number,
    dto: DecideApprovalStepDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    if (fineCase.status !== CaseStatus.PENDING_PROSECUTION_APPROVAL) {
      throw new BadRequestException(
        'สำนวนนี้ไม่ได้อยู่ในสถานะรออนุมัติส่งพนักงานอัยการ',
      );
    }

    const latestRound = fineCase.approvalSteps.reduce(
      (max, s) => Math.max(max, s.round),
      0,
    );
    const targetStep = fineCase.approvalSteps.find(
      (s) => s.round === latestRound && s.stepOrder === stepOrder,
    );

    if (!targetStep) {
      throw new NotFoundException('ไม่พบลำดับขั้นการอนุมัติที่ระบุ');
    }

    if (targetStep.status !== ApprovalStepStatus.PENDING) {
      throw new BadRequestException(
        targetStep.status === ApprovalStepStatus.WAITING
          ? 'ต้องรอการอนุมัติจากลำดับก่อนหน้าให้เสร็จสิ้นก่อน'
          : 'ลำดับขั้นการอนุมัตินี้ได้รับการพิจารณาไปแล้ว',
      );
    }

    if (user.role !== (targetStep.requiredRole as UserRole)) {
      throw new ForbiddenException(
        `ลำดับขั้นที่ ${stepOrder} ต้องพิจารณาโดยผู้มีสิทธิ์ "${targetStep.requiredRole}" เท่านั้น`,
      );
    }

    if (dto.decision === 'REJECTED' && !dto.comment?.trim()) {
      throw new BadRequestException('กรุณาระบุเหตุผลการตีกลับแก้ไขสำนวน');
    }

    const now = new Date();

    if (dto.decision === 'REJECTED') {
      const previousPayableStatus =
        fineCase.payments.length > 0 ||
        fineCase.installments.length > 0 ||
        fineCase.installmentRequestStatus === 'APPROVED'
          ? CaseStatus.INSTALLMENT_ACTIVE
          : CaseStatus.ORDER_ISSUED;

      await this.prisma.$transaction(async (tx) => {
        await tx.prosecutionApprovalStep.update({
          where: { id: targetStep.id },
          data: {
            status: ApprovalStepStatus.REJECTED,
            comment: dto.comment?.trim() || null,
            decidedById: user.sub,
            decidedAt: now,
          },
        });

        await tx.fineCase.update({
          where: { id },
          data: {
            status: CaseStatus.RETURNED_FOR_REVISION,
            revisionReason: dto.comment?.trim() || null,
            revisionReturnedAt: now,
            revisionReturnedById: user.sub,
            revisionPreviousStatus: previousPayableStatus,
          },
        });
      });

      await this.auditService.record({
        caseId: id,
        actorId: user.sub,
        action: `PROSECUTION_APPROVAL_STEP_${stepOrder}_REJECTED`,
        before: { status: fineCase.status, round: latestRound },
        after: {
          status: CaseStatus.RETURNED_FOR_REVISION,
          returnTargetStatus: previousPayableStatus,
          stepOrder,
          comment: dto.comment?.trim(),
        },
        ipAddress,
      });

      return this.casesService.findOne(id, user);
    }

    const nextStep = fineCase.approvalSteps.find(
      (s) => s.round === latestRound && s.stepOrder === stepOrder + 1,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.prosecutionApprovalStep.update({
        where: { id: targetStep.id },
        data: {
          status: ApprovalStepStatus.APPROVED,
          comment: dto.comment?.trim() || null,
          decidedById: user.sub,
          decidedAt: now,
        },
      });

      if (nextStep && nextStep.status === ApprovalStepStatus.WAITING) {
        await tx.prosecutionApprovalStep.update({
          where: { id: nextStep.id },
          data: { status: ApprovalStepStatus.PENDING },
        });
      }
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: `PROSECUTION_APPROVAL_STEP_${stepOrder}_APPROVED`,
      before: { round: latestRound, stepOrder, status: 'PENDING' },
      after: {
        round: latestRound,
        stepOrder,
        status: 'APPROVED',
        unlockedNextStep: nextStep?.stepOrder ?? null,
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async referProsecutor(
    id: string,
    dto: ReferProsecutorDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    assertValidTransition(fineCase.status, CaseStatus.REFERRED_PROSECUTOR);

    if (!isProsecutionApprovalComplete(fineCase.approvalSteps)) {
      throw new BadRequestException(
        'ไม่สามารถนำส่งสำนวนให้อัยการได้ ต้องผ่านการอนุมัติครบทั้ง 3 ลำดับขั้นก่อน',
      );
    }

    const now = new Date();
    const docNumber = `อส-${fineCase.caseNumber.replace('พน.', '').replace('/', '-')}`;

    await this.prisma.$transaction(async (tx) => {
      await tx.fineCase.update({
        where: { id },
        data: {
          status: CaseStatus.REFERRED_PROSECUTOR,
          prosecutorRefNo: dto.prosecutorRefNo.trim(),
          prosecutorNotes: dto.prosecutorNotes.trim(),
          referredAt: now,
        },
      });

      await tx.caseDocument.create({
        data: {
          caseId: id,
          docType: DocumentType.PROSECUTION_SUMMARY,
          docNumber,
          version: 1,
          verificationCode: generateVerificationCode(),
          payloadJson: JSON.stringify({
            prosecutorRefNo: dto.prosecutorRefNo.trim(),
            prosecutorNotes: dto.prosecutorNotes.trim(),
            referredAt: now.toISOString(),
            fineAmount: fineCase.fineAmount,
            offenseCode: fineCase.offenseCode,
            offenseTitle: fineCase.offenseTitle,
            offenseLawSection: fineCase.offenseLawSection,
            licensePlate: fineCase.licensePlate,
            vehicleType: fineCase.vehicleType,
            location: fineCase.location,
            incidentAt: fineCase.incidentAt.toISOString(),
            paymentDueAt: fineCase.paymentDueAt?.toISOString() ?? null,
          }),
          issuedById: user.sub,
        },
      });
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'CASE_REFERRED_PROSECUTOR',
      before: { status: fineCase.status },
      after: {
        status: CaseStatus.REFERRED_PROSECUTOR,
        prosecutorRefNo: dto.prosecutorRefNo.trim(),
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }
}
