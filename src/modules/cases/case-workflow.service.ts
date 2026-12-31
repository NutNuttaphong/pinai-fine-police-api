import {
  BadRequestException,
  ConflictException,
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
  UserRole,
} from '../../common/constants/domain.constants';
import {
  assertValidTransition,
  calculateExplanationDueDate,
  calculatePaymentDueDate,
  generateReceiptCode,
  generateVerificationCode,
} from './case-state-machine';
import { CasesService } from './cases.service';
import {
  BatchIssueNoticeDto,
  CancelCaseDto,
  DecideInstallmentPlanDto,
  DismissCaseDto,
  IssueNoticeDto,
  IssueOrderDto,
  RecordDeliveryDto,
  RecordPaymentDto,
  ReissueDocumentDto,
  ResubmitRevisionDto,
  ReturnForRevisionDto,
  SubmitExplanationDto,
} from './dto/case.dto';

@Injectable()
export class CaseWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly casesService: CasesService,
  ) {}

  async returnForRevision(
    id: string,
    dto: ReturnForRevisionDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    if (user.role !== UserRole.SUPERVISOR) {
      throw new ForbiddenException(
        'การส่งกลับแก้ไขในขั้นตรวจสอบก่อนออกคำสั่งปรับเป็นอำนาจของหัวหน้างานจราจรเท่านั้น',
      );
    }

    const fineCase = await this.casesService.findOne(id, user);
    if (
      fineCase.status !== CaseStatus.NOTICE_ISSUED &&
      fineCase.status !== CaseStatus.EXPLANATION_RECEIVED
    ) {
      throw new BadRequestException(
        'สามารถส่งสำนวนกลับแก้ไขโดยตรงได้เฉพาะสถานะแจ้งข้อกล่าวหา (พหน.1) หรือรับคำชี้แจงแล้วเท่านั้น (หากอยู่ระหว่างรออนุมัติส่งอัยการ กรุณาใช้การตีกลับในขั้นตอนอนุมัติ)',
      );
    }
    assertValidTransition(fineCase.status, CaseStatus.RETURNED_FOR_REVISION);

    const now = new Date();
    await this.prisma.fineCase.update({
      where: { id },
      data: {
        status: CaseStatus.RETURNED_FOR_REVISION,
        revisionReason: dto.reason.trim(),
        revisionReturnedAt: now,
        revisionReturnedById: user.sub,
        revisionPreviousStatus: fineCase.status,
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'CASE_RETURNED_FOR_REVISION',
      before: { status: fineCase.status },
      after: {
        status: CaseStatus.RETURNED_FOR_REVISION,
        reason: dto.reason.trim(),
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async resubmitAfterRevision(
    id: string,
    dto: ResubmitRevisionDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    if (fineCase.status !== CaseStatus.RETURNED_FOR_REVISION) {
      throw new BadRequestException(
        'สำนวนนี้ไม่ได้อยู่ในสถานะส่งกลับเพื่อแก้ไข',
      );
    }

    const targetStatus =
      (fineCase.revisionPreviousStatus as CaseStatus) || CaseStatus.DRAFT;
    assertValidTransition(fineCase.status, targetStatus);

    await this.prisma.fineCase.update({
      where: { id },
      data: {
        status: targetStatus,
        revisionReason: null,
        revisionReturnedAt: null,
        revisionReturnedById: null,
        revisionPreviousStatus: null,
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'CASE_REVISION_RESUBMITTED',
      before: {
        status: CaseStatus.RETURNED_FOR_REVISION,
        previousReason: fineCase.revisionReason,
      },
      after: {
        status: targetStatus,
        revisionNote: dto.revisionNote?.trim() || null,
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async issueNotice(
    id: string,
    dto: IssueNoticeDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    if (fineCase.status !== CaseStatus.DRAFT) {
      throw new BadRequestException(
        'สามารถออกหนังสือแจ้งข้อกล่าวหา พหน.1 ฉบับแรกได้เฉพาะสถานะร่างสำนวนเท่านั้น (หากสำนวนถูกส่งกลับแก้ไข กรุณากดส่งพิจารณาใหม่หรือออกเอกสารฉบับปรับปรุง)',
      );
    }
    assertValidTransition(fineCase.status, CaseStatus.NOTICE_ISSUED);

    const now = new Date();
    const explanationDueAt = calculateExplanationDueDate(
      now,
      dto.explanationDays ?? 30,
    );
    const docNumber = `พหน.1-${fineCase.caseNumber.replace('พน.', '').replace('/', '-')}`;

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.fineCase.update({
        where: { id },
        data: {
          status: CaseStatus.NOTICE_ISSUED,
          noticeIssuedAt: now,
          explanationDueAt,
        },
      });

      await tx.caseDocument.create({
        data: {
          caseId: id,
          docType: DocumentType.PHN_1,
          docNumber,
          version: 1,
          verificationCode: generateVerificationCode(),
          payloadJson: JSON.stringify({
            noticeDate: now.toISOString(),
            explanationDueAt: explanationDueAt.toISOString(),
            fineAmount: fineCase.fineAmount,
            offenseCode: fineCase.offenseCode,
            offenseTitle: fineCase.offenseTitle,
            offenseLawSection: fineCase.offenseLawSection,
            licensePlate: fineCase.licensePlate,
            vehicleType: fineCase.vehicleType,
            location: fineCase.location,
            incidentAt: fineCase.incidentAt.toISOString(),
          }),
          issuedById: user.sub,
        },
      });

      return next;
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'NOTICE_PHN1_ISSUED',
      before: { status: fineCase.status },
      after: {
        status: updated.status,
        docNumber,
        explanationDueAt: explanationDueAt.toISOString(),
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async submitExplanation(
    id: string,
    dto: SubmitExplanationDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    if (fineCase.status !== CaseStatus.NOTICE_ISSUED) {
      throw new BadRequestException(
        'สามารถบันทึกคำชี้แจงได้เฉพาะสำนวนสถานะออกหนังสือแจ้งข้อกล่าวหา (พหน.1) เท่านั้น',
      );
    }
    assertValidTransition(fineCase.status, CaseStatus.EXPLANATION_RECEIVED);

    const now = new Date();
    await this.prisma.fineCase.update({
      where: { id },
      data: {
        status: CaseStatus.EXPLANATION_RECEIVED,
        explanationText: dto.explanationText.trim(),
        explanationAt: now,
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'EXPLANATION_RECORDED',
      before: { status: fineCase.status },
      after: { status: CaseStatus.EXPLANATION_RECEIVED },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async issueOrder(
    id: string,
    dto: IssueOrderDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    if (
      fineCase.status !== CaseStatus.NOTICE_ISSUED &&
      fineCase.status !== CaseStatus.EXPLANATION_RECEIVED
    ) {
      throw new BadRequestException(
        'สามารถออกคำสั่งปรับ พหน.2-1 ได้เฉพาะสำนวนสถานะแจ้งข้อกล่าวหาหรือรับคำชี้แจงแล้วเท่านั้น',
      );
    }
    assertValidTransition(fineCase.status, CaseStatus.ORDER_ISSUED);

    const now = new Date();
    if (
      fineCase.status === CaseStatus.NOTICE_ISSUED &&
      fineCase.explanationDueAt &&
      now.getTime() < fineCase.explanationDueAt.getTime()
    ) {
      throw new BadRequestException(
        'ยังไม่ครบกำหนดระยะเวลาชี้แจง 30 วันตาม พหน.1 จึงยังไม่สามารถออกคำสั่งปรับ พหน.2-1 ได้ (หากผู้ถูกกล่าวหามาชี้แจงหรือรับสารภาพก่อนกำหนด กรุณาบันทึกคำชี้แจงก่อน)',
      );
    }
    const finalFineAmount = dto.adjustedFineAmount ?? fineCase.fineAmount;
    const paymentDueAt = calculatePaymentDueDate(now, dto.paymentDays ?? 30);
    const docNumber = `พหน.2-1-${fineCase.caseNumber.replace('พน.', '').replace('/', '-')}`;

    await this.prisma.$transaction(async (tx) => {
      await tx.fineCase.update({
        where: { id },
        data: {
          status: CaseStatus.ORDER_ISSUED,
          fineAmount: finalFineAmount,
          orderIssuedAt: now,
          paymentDueAt,
        },
      });

      await tx.caseDocument.create({
        data: {
          caseId: id,
          docType: DocumentType.PHN_2_1,
          docNumber,
          version: 1,
          verificationCode: generateVerificationCode(),
          payloadJson: JSON.stringify({
            orderDate: now.toISOString(),
            paymentDueAt: paymentDueAt.toISOString(),
            fineAmount: finalFineAmount,
            offenseCode: fineCase.offenseCode,
            offenseTitle: fineCase.offenseTitle,
            offenseLawSection: fineCase.offenseLawSection,
            licensePlate: fineCase.licensePlate,
            vehicleType: fineCase.vehicleType,
            location: fineCase.location,
            incidentAt: fineCase.incidentAt.toISOString(),
          }),
          issuedById: user.sub,
        },
      });
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'ORDER_PHN2_1_ISSUED',
      before: { status: fineCase.status, fineAmount: fineCase.fineAmount },
      after: {
        status: CaseStatus.ORDER_ISSUED,
        fineAmount: finalFineAmount,
        docNumber,
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async dismissCase(
    id: string,
    dto: DismissCaseDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    assertValidTransition(fineCase.status, CaseStatus.DISMISSED);

    const isPostOrderRevocation =
      fineCase.status === CaseStatus.ORDER_ISSUED ||
      fineCase.status === CaseStatus.INSTALLMENT_ACTIVE;

    if (isPostOrderRevocation) {
      if (user.role !== UserRole.COMMANDER) {
        throw new ForbiddenException(
          'การเพิกถอนคำสั่งปรับ พหน.2-1 หรือสั่งยุติเรื่องหลังออกคำสั่งปรับแล้ว เป็นอำนาจของผู้กำกับการสถานีตำรวจ (ผกก.) เท่านั้น',
        );
      }
      if (fineCase.payments.length > 0) {
        throw new BadRequestException(
          'ไม่สามารถเพิกถอนคำสั่งปรับได้ เนื่องจากมีการบันทึกรับชำระค่าปรับในสำนวนนี้แล้ว',
        );
      }
    } else if (user.role === UserRole.COMMANDER) {
      throw new ForbiddenException(
        'การสั่งยุติเรื่องก่อนออกคำสั่งปรับเป็นอำนาจพิจารณาของหัวหน้างานจราจร ส่วนผู้กำกับการสถานีตำรวจมีอำนาจเพิกถอนคำสั่งปรับหลังออก พหน.2-1 แล้ว',
      );
    }

    const reason = dto.reason.trim();
    await this.prisma.fineCase.update({
      where: { id },
      data: {
        status: CaseStatus.DISMISSED,
        dismissReason: reason,
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: isPostOrderRevocation
        ? 'ORDER_REVOKED_DISMISSED'
        : 'CASE_DISMISSED',
      before: { status: fineCase.status },
      after: { status: CaseStatus.DISMISSED, reason },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async cancelCase(
    id: string,
    dto: CancelCaseDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    if (fineCase.status !== CaseStatus.DRAFT) {
      throw new BadRequestException(
        'สามารถยกเลิกสำนวนได้เฉพาะสำนวนในสถานะร่างสำนวน (DRAFT) ที่ยังไม่ได้ออก พหน.1 เท่านั้น',
      );
    }
    assertValidTransition(fineCase.status, CaseStatus.CANCELLED);

    const reason = dto.reason.trim();
    await this.prisma.fineCase.update({
      where: { id },
      data: {
        status: CaseStatus.CANCELLED,
        dismissReason: reason,
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'CASE_CANCELLED',
      before: { status: fineCase.status },
      after: { status: CaseStatus.CANCELLED, reason },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async recordPayment(
    id: string,
    dto: RecordPaymentDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    // Verify existence and station access upfront
    await this.casesService.findOne(id, user);
    const receiptVerificationCode = generateReceiptCode();
    const now = new Date();
    const paySatang = Math.round(dto.amount * 100);
    if (paySatang <= 0) {
      throw new BadRequestException('จำนวนเงินที่รับชำระต้องมากกว่า 0 บาท');
    }

    const txResult = await this.prisma.$transaction(async (tx) => {
      const currentCase = await tx.fineCase.findUnique({
        where: { id },
        include: {
          payments: { select: { amount: true } },
          installments: { orderBy: { installmentNo: 'asc' } },
        },
      });
      if (!currentCase) {
        throw new NotFoundException('ไม่พบสำนวนพินัยที่ระบุ');
      }

      const previousStatus = currentCase.status;
      const fineSatang = Math.round(currentCase.fineAmount * 100);
      const paidSatang = currentCase.payments.reduce(
        (sum, p) => sum + Math.round(p.amount * 100),
        0,
      );
      const remainingSatang = Math.max(0, fineSatang - paidSatang);
      const totalAfterSatang = paidSatang + paySatang;

      if (totalAfterSatang > fineSatang) {
        throw new BadRequestException(
          `ยอดชำระรวม (${(totalAfterSatang / 100).toFixed(2)}) เกินยอดค่าปรับเป็นพินัย (${(fineSatang / 100).toFixed(2)})`,
        );
      }

      if (dto.paymentType === 'FULL' && paySatang !== remainingSatang) {
        throw new BadRequestException(
          `การรับชำระเต็มจำนวน (FULL) ต้องมียอดชำระเท่ากับยอดคงค้างทั้งหมด (${(remainingSatang / 100).toFixed(2)} บาท)`,
        );
      }

      if (dto.paymentType === 'INSTALLMENT') {
        const instNo = dto.installmentNo ?? 1;
        const totalInst = dto.totalInstallments ?? 1;
        if (instNo > totalInst) {
          throw new BadRequestException(
            `ลำดับงวดที่ชำระ (${instNo}) ต้องไม่เกินจำนวนงวดทั้งหมด (${totalInst})`,
          );
        }
        const hasApprovedInstallmentPlan =
          currentCase.status === CaseStatus.INSTALLMENT_ACTIVE ||
          currentCase.installmentRequestStatus === 'APPROVED' ||
          currentCase.installments.length > 0;
        if (!hasApprovedInstallmentPlan) {
          throw new BadRequestException(
            'ไม่สามารถรับชำระแบบผ่อนชำระได้ กรุณาให้หัวหน้างานจราจรอนุมัติแผนผ่อนชำระก่อน',
          );
        }
      }

      const paidSoFar = paidSatang / 100;
      const totalAfter = totalAfterSatang / 100;
      const nextStatus: CaseStatus =
        totalAfterSatang >= fineSatang
          ? CaseStatus.PAID_CLOSED
          : CaseStatus.INSTALLMENT_ACTIVE;

      if (currentCase.status !== nextStatus) {
        assertValidTransition(currentCase.status, nextStatus);
      } else if (currentCase.status !== CaseStatus.INSTALLMENT_ACTIVE) {
        assertValidTransition(currentCase.status, nextStatus);
      }

      let nextPaymentDueAt: Date | undefined;
      if (currentCase.installments.length > 0) {
        let cumulativeRequiredSatang = 0;
        for (const row of currentCase.installments) {
          cumulativeRequiredSatang += Math.round(row.amount * 100);
          const isCovered = totalAfterSatang >= cumulativeRequiredSatang;
          if (row.status !== 'PAID' && !isCovered && !nextPaymentDueAt) {
            nextPaymentDueAt = row.dueDate;
          }
        }
      }

      // Optimistic concurrency lock prevents double-payment TOCTOU races on both SQLite & PostgreSQL
      const claimed = await tx.fineCase.updateMany({
        where: {
          id,
          status: currentCase.status,
          updatedAt: currentCase.updatedAt,
        },
        data: {
          status: nextStatus,
          updatedAt: now,
          ...(nextPaymentDueAt ? { paymentDueAt: nextPaymentDueAt } : {}),
        },
      });

      if (claimed.count !== 1) {
        throw new ConflictException(
          'มีการบันทึกการชำระเงินของสำนวนนี้พร้อมกัน กรุณารีเฟรชและตรวจสอบยอดคงค้างใหม่อีกครั้ง',
        );
      }

      const trimmedRef = dto.referenceNo.trim();
      const duplicateReceipt = await tx.paymentRecord.findFirst({
        where: {
          referenceNo: trimmedRef,
          case: { stationId: currentCase.stationId },
        },
        select: { id: true, case: { select: { caseNumber: true } } },
      });
      if (duplicateReceipt) {
        throw new ConflictException(
          `เลขที่ใบเสร็จ/เลขอ้างอิงการโอน (${trimmedRef}) ถูกบันทึกไว้แล้วในสำนวน ${duplicateReceipt.case.caseNumber}`,
        );
      }

      await tx.paymentRecord.create({
        data: {
          caseId: id,
          paymentType: dto.paymentType,
          installmentNo: dto.installmentNo ?? 1,
          totalInstallments: dto.totalInstallments ?? 1,
          amount: paySatang / 100,
          status: 'PAID',
          referenceNo: trimmedRef,
          receiptVerificationCode,
          note: dto.note?.trim() || null,
          recordedById: user.sub,
        },
      });

      if (
        previousStatus === CaseStatus.PENDING_PROSECUTION_APPROVAL &&
        nextStatus === CaseStatus.PAID_CLOSED
      ) {
        await tx.prosecutionApprovalStep.updateMany({
          where: {
            caseId: id,
            status: {
              in: [ApprovalStepStatus.WAITING, ApprovalStepStatus.PENDING],
            },
          },
          data: {
            status: ApprovalStepStatus.CANCELLED_BY_PAYMENT,
            comment:
              'ยุติคำขอส่งอัยการอัตโนมัติเนื่องจากผู้ถูกกล่าวหาชำระค่าปรับครบถ้วนแล้ว',
            decidedAt: now,
          },
        });
      }

      if (currentCase.installments.length > 0) {
        let cumulativeRequiredSatang = 0;
        for (const row of currentCase.installments) {
          cumulativeRequiredSatang += Math.round(row.amount * 100);
          const isCovered = totalAfterSatang >= cumulativeRequiredSatang;
          if (row.status !== 'PAID' && isCovered) {
            await tx.installmentSchedule.update({
              where: { id: row.id },
              data: { status: 'PAID', paidAt: now },
            });
          }
        }
      }

      return { previousStatus, paidSoFar, totalAfter, nextStatus };
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action:
        txResult.nextStatus === CaseStatus.PAID_CLOSED
          ? 'PAYMENT_COMPLETED'
          : 'PAYMENT_INSTALLMENT_RECORDED',
      before: {
        status: txResult.previousStatus,
        paidSoFar: txResult.paidSoFar,
      },
      after: {
        status: txResult.nextStatus,
        paidTotal: txResult.totalAfter,
        ref: dto.referenceNo,
        receiptVerificationCode,
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async decideInstallmentPlan(
    id: string,
    dto: DecideInstallmentPlanDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);

    if (fineCase.status !== CaseStatus.ORDER_ISSUED) {
      throw new BadRequestException(
        'สามารถพิจารณาอนุมัติแผนผ่อนชำระได้เฉพาะสำนวนสถานะ "ออกคำสั่งปรับแล้ว (พหน.2-1)" เท่านั้น',
      );
    }

    const paidSoFar = fineCase.payments.reduce((sum, p) => sum + p.amount, 0);
    const remaining = Math.max(0, fineCase.fineAmount - paidSoFar);
    if (remaining <= 0) {
      throw new BadRequestException('สำนวนนี้ชำระค่าปรับครบถ้วนแล้ว');
    }

    if (dto.decision === 'REJECTED') {
      const note = dto.decisionNote?.trim();
      if (!note) {
        throw new BadRequestException(
          'กรุณาระบุเหตุผลในการไม่อนุมัติคำร้องขอผ่อนชำระ',
        );
      }

      await this.prisma.fineCase.update({
        where: { id },
        data: {
          installmentRequestStatus: 'REJECTED',
          installmentDecisionNote: note,
        },
      });

      await this.auditService.record({
        caseId: id,
        actorId: user.sub,
        action: 'INSTALLMENT_PLAN_REJECTED',
        before: { status: fineCase.installmentRequestStatus },
        after: { status: 'REJECTED', decisionNote: note },
        ipAddress,
      });

      return this.casesService.findOne(id, user);
    }

    const months = dto.approvedMonths ?? fineCase.installmentRequestMonths ?? 3;
    if (remaining < 500) {
      throw new BadRequestException(
        'ยอดค่าปรับคงค้างต่ำกว่า 500 บาท ไม่เข้าเงื่อนไขการผ่อนชำระรายเดือน',
      );
    }
    if (months < 2 || months > 6) {
      throw new BadRequestException(
        'จำนวนงวดผ่อนชำระต้องอยู่ระหว่าง 2 ถึง 6 งวด',
      );
    }

    assertValidTransition(fineCase.status, CaseStatus.INSTALLMENT_ACTIVE);

    const baseAmount = Math.floor(remaining / months);
    const now = new Date();
    const scheduleItems = Array.from({ length: months }, (_, index) => {
      const installmentNo = index + 1;
      const isLast = installmentNo === months;
      const amount = isLast
        ? Math.round((remaining - baseAmount * (months - 1)) * 100) / 100
        : baseAmount;
      const dueDate = new Date(now.getTime() + installmentNo * 30 * 86400000);
      return {
        caseId: id,
        installmentNo,
        dueDate,
        amount,
        status: 'PENDING',
      };
    });

    const finalDueDate = scheduleItems[scheduleItems.length - 1].dueDate;
    if (
      fineCase.prescriptionDueAt &&
      finalDueDate.getTime() > fineCase.prescriptionDueAt.getTime()
    ) {
      const maxAllowedMonths = Math.floor(
        (fineCase.prescriptionDueAt.getTime() - now.getTime()) /
          (30 * 86400000),
      );
      if (maxAllowedMonths < 2) {
        throw new BadRequestException(
          'ไม่สามารถอนุมัติแผนผ่อนชำระได้ เนื่องจากระยะเวลาที่เหลือก่อนครบอายุความคดี 1 ปี น้อยกว่า 60 วัน (ไม่เพียงพอสำหรับผ่อนชำระอย่างน้อย 2 งวด)',
        );
      }
      throw new BadRequestException(
        `แผนผ่อนชำระ ${months} งวด มีวันครบกำหนดงวดสุดท้ายเกินอายุความคดี 1 ปี (${fineCase.prescriptionDueAt.toISOString().slice(0, 10)}) กรุณาเลือกจำนวนงวดไม่เกิน ${maxAllowedMonths} งวด`,
      );
    }

    const decisionNote =
      dto.decisionNote?.trim() || `อนุมัติแผนผ่อนชำระ ${months} งวด รายเดือน`;

    await this.prisma.$transaction(async (tx) => {
      await tx.installmentSchedule.deleteMany({ where: { caseId: id } });
      await tx.installmentSchedule.createMany({ data: scheduleItems });
      await tx.fineCase.update({
        where: { id },
        data: {
          status: CaseStatus.INSTALLMENT_ACTIVE,
          installmentRequestMonths: months,
          installmentRequestStatus: 'APPROVED',
          installmentDecisionNote: decisionNote,
          paymentDueAt: scheduleItems[0].dueDate,
        },
      });
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'INSTALLMENT_PLAN_APPROVED',
      before: { status: fineCase.status },
      after: {
        status: CaseStatus.INSTALLMENT_ACTIVE,
        months,
        firstDueDate: scheduleItems[0].dueDate.toISOString(),
        decisionNote,
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async reissueDocument(
    id: string,
    dto: ReissueDocumentDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    if (dto.docType === 'PHN_1' && user.role !== UserRole.OFFICER) {
      throw new ForbiddenException(
        'การออกเอกสาร พหน.1 ฉบับปรับปรุงเป็นอำนาจของพนักงานเจ้าหน้าที่เท่านั้น',
      );
    }
    if (dto.docType === 'PHN_2_1' && user.role !== UserRole.SUPERVISOR) {
      throw new ForbiddenException(
        'การออกเอกสาร พหน.2-1 ฉบับปรับปรุงเป็นอำนาจของหัวหน้างานจราจรเท่านั้น',
      );
    }

    const fineCase = await this.casesService.findOne(id, user);
    if (
      fineCase.status === CaseStatus.PAID_CLOSED ||
      fineCase.status === CaseStatus.DISMISSED ||
      fineCase.status === CaseStatus.CANCELLED ||
      fineCase.status === CaseStatus.REFERRED_PROSECUTOR
    ) {
      throw new BadRequestException(
        'ไม่สามารถออกเอกสารฉบับปรับปรุงในสำนวนที่ปิดคดีหรือส่งอัยการแล้วได้',
      );
    }

    if (
      dto.docType === 'PHN_1' &&
      (fineCase.orderIssuedAt !== null ||
        fineCase.status === CaseStatus.ORDER_ISSUED ||
        fineCase.status === CaseStatus.INSTALLMENT_ACTIVE ||
        fineCase.status === CaseStatus.PENDING_PROSECUTION_APPROVAL)
    ) {
      throw new BadRequestException(
        'ไม่สามารถออกหนังสือแจ้งข้อกล่าวหา พหน.1 ฉบับปรับปรุงได้ เนื่องจากสำนวนได้ออกคำสั่งปรับ พหน.2-1 แล้ว',
      );
    }

    const existingOfType = fineCase.documents.filter(
      (d) => d.docType === dto.docType,
    );
    if (existingOfType.length === 0) {
      throw new BadRequestException(
        `ยังไม่เคยออกเอกสาร ${dto.docType} ฉบับที่ 1 ในสำนวนนี้`,
      );
    }

    const nextVersion =
      existingOfType.reduce((max, d) => Math.max(max, d.version), 0) + 1;
    const basePrefix = dto.docType === 'PHN_1' ? 'พหน.1' : 'พหน.2-1';
    const docNumber = `${basePrefix}-${fineCase.caseNumber.replace('พน.', '').replace('/', '-')}-v${nextVersion}`;
    const verificationCode = generateVerificationCode();

    let updatedExplanationDueAt = fineCase.explanationDueAt;
    if (dto.docType === 'PHN_1' && dto.resetDueDays) {
      updatedExplanationDueAt = calculateExplanationDueDate(
        new Date(),
        dto.resetDueDays,
      );
      await this.prisma.fineCase.update({
        where: { id },
        data: { explanationDueAt: updatedExplanationDueAt },
      });
    }

    await this.prisma.caseDocument.create({
      data: {
        caseId: id,
        docType: dto.docType,
        docNumber,
        version: nextVersion,
        verificationCode,
        payloadJson: JSON.stringify({
          reissuedAt: new Date().toISOString(),
          note: dto.note?.trim() || null,
          fineAmount: fineCase.fineAmount,
          offenseCode: fineCase.offenseCode,
          offenseTitle: fineCase.offenseTitle,
          offenseLawSection: fineCase.offenseLawSection,
          licensePlate: fineCase.licensePlate,
          vehicleType: fineCase.vehicleType,
          location: fineCase.location,
          incidentAt: fineCase.incidentAt.toISOString(),
          explanationDueAt: updatedExplanationDueAt?.toISOString() ?? null,
          paymentDueAt: fineCase.paymentDueAt?.toISOString() ?? null,
        }),
        issuedById: user.sub,
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'DOCUMENT_REISSUED',
      after: {
        docType: dto.docType,
        docNumber,
        version: nextVersion,
        verificationCode,
      },
      ipAddress,
    });

    return this.casesService.findOne(id, user);
  }

  async recordDelivery(
    id: string,
    dto: RecordDeliveryDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const fineCase = await this.casesService.findOne(id, user);
    const deliveredAt = new Date(dto.deliveredAt);
    if (Number.isNaN(deliveredAt.getTime())) {
      throw new BadRequestException('วันที่ผู้ถูกกล่าวหาได้รับเอกสารไม่ถูกต้อง');
    }
    if (deliveredAt.getTime() > Date.now() + 5 * 60 * 1000) {
      throw new BadRequestException('วันที่ได้รับเอกสารต้องไม่เป็นเวลาในอนาคต');
    }

    if (dto.docType === 'PHN_1') {
      if (fineCase.status !== CaseStatus.NOTICE_ISSUED || !fineCase.noticeIssuedAt) {
        throw new BadRequestException(
          'สามารถบันทึกวันรับเอกสาร พหน.1 (ป.133 ก.) ได้เฉพาะสำนวนที่อยู่ในสถานะออกหนังสือแจ้งข้อกล่าวหาแล้วเท่านั้น',
        );
      }
      if (deliveredAt.getTime() < fineCase.noticeIssuedAt.getTime() - 86400000) {
        throw new BadRequestException(
          'วันที่ได้รับเอกสารต้องไม่ก่อนวันที่ออกหนังสือแจ้งข้อกล่าวหา พหน.1',
        );
      }
      const nextExplanationDueAt = calculateExplanationDueDate(deliveredAt, 30);
      await this.prisma.fineCase.update({
        where: { id },
        data: {
          noticeDeliveredAt: deliveredAt,
          explanationDueAt: nextExplanationDueAt,
          ...(dto.postalTrackingNo?.trim()
            ? { postalTrackingNo: dto.postalTrackingNo.trim() }
            : {}),
        },
      });
      await this.auditService.record({
        caseId: id,
        actorId: user.sub,
        action: 'DOCUMENT_DELIVERY_RECORDED',
        before: {
          docType: 'PHN_1',
          explanationDueAt: fineCase.explanationDueAt?.toISOString() ?? null,
        },
        after: {
          docType: 'PHN_1',
          deliveredAt: deliveredAt.toISOString(),
          explanationDueAt: nextExplanationDueAt.toISOString(),
          postalTrackingNo: dto.postalTrackingNo?.trim() || null,
        },
        ipAddress,
      });
    } else {
      if (fineCase.status !== CaseStatus.ORDER_ISSUED || !fineCase.orderIssuedAt) {
        throw new BadRequestException(
          'สามารถบันทึกวันรับเอกสาร พหน.2-1 (ป.133 ก.) ได้เฉพาะสำนวนที่อยู่ในสถานะออกคำสั่งปรับแล้วเท่านั้น',
        );
      }
      if (deliveredAt.getTime() < fineCase.orderIssuedAt.getTime() - 86400000) {
        throw new BadRequestException(
          'วันที่ได้รับเอกสารต้องไม่ก่อนวันที่ออกคำสั่งปรับ พหน.2-1',
        );
      }
      const nextPaymentDueAt = calculatePaymentDueDate(deliveredAt, 30);
      await this.prisma.fineCase.update({
        where: { id },
        data: {
          orderDeliveredAt: deliveredAt,
          paymentDueAt: nextPaymentDueAt,
          ...(dto.postalTrackingNo?.trim()
            ? { postalTrackingNo: dto.postalTrackingNo.trim() }
            : {}),
        },
      });
      await this.auditService.record({
        caseId: id,
        actorId: user.sub,
        action: 'DOCUMENT_DELIVERY_RECORDED',
        before: {
          docType: 'PHN_2_1',
          paymentDueAt: fineCase.paymentDueAt?.toISOString() ?? null,
        },
        after: {
          docType: 'PHN_2_1',
          deliveredAt: deliveredAt.toISOString(),
          paymentDueAt: nextPaymentDueAt.toISOString(),
          postalTrackingNo: dto.postalTrackingNo?.trim() || null,
        },
        ipAddress,
      });
    }

    return this.casesService.findOne(id, user);
  }

  async batchIssueNotice(
    dto: BatchIssueNoticeDto,
    user: AuthUserPayload,
    ipAddress?: string,
  ) {
    const uniqueIds = Array.from(new Set(dto.caseIds));
    const succeeded: Array<{ id: string; caseNumber: string }> = [];
    const failed: Array<{ id: string; reason: string }> = [];

    for (const caseId of uniqueIds) {
      try {
        const updated = await this.issueNotice(
          caseId,
          { explanationDays: dto.explanationDays ?? 30 },
          user,
          ipAddress,
        );
        succeeded.push({ id: updated.id, caseNumber: updated.caseNumber });
      } catch (err) {
        failed.push({
          id: caseId,
          reason:
            err instanceof Error ? err.message : 'ไม่สามารถออก พหน.1 ได้',
        });
      }
    }

    return {
      succeededCount: succeeded.length,
      failedCount: failed.length,
      succeeded,
      failed,
    };
  }
}
