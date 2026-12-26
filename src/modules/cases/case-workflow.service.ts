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
  DecideInstallmentPlanDto,
  DismissCaseDto,
  IssueNoticeDto,
  IssueOrderDto,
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

    await this.prisma.fineCase.update({
      where: { id },
      data: {
        status: CaseStatus.DISMISSED,
        dismissReason: dto.reason.trim(),
      },
    });

    await this.auditService.record({
      caseId: id,
      actorId: user.sub,
      action: 'CASE_DISMISSED',
      before: { status: fineCase.status },
      after: { status: CaseStatus.DISMISSED, reason: dto.reason.trim() },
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
      const totalAfterSatang = paidSatang + paySatang;

      if (totalAfterSatang > fineSatang) {
        throw new BadRequestException(
          `ยอดชำระรวม (${(totalAfterSatang / 100).toFixed(2)}) เกินยอดค่าปรับเป็นพินัย (${(fineSatang / 100).toFixed(2)})`,
        );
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

      await tx.paymentRecord.create({
        data: {
          caseId: id,
          paymentType: dto.paymentType,
          installmentNo: dto.installmentNo ?? 1,
          totalInstallments: dto.totalInstallments ?? 1,
          amount: paySatang / 100,
          status: 'PAID',
          referenceNo: dto.referenceNo.trim(),
          receiptVerificationCode,
          note: dto.note?.trim() || null,
          recordedById: user.sub,
        },
      });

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
      fineCase.status === CaseStatus.REFERRED_PROSECUTOR
    ) {
      throw new BadRequestException(
        'ไม่สามารถออกเอกสารฉบับปรับปรุงในสำนวนที่ปิดคดีหรือส่งอัยการแล้วได้',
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
          explanationDueAt: fineCase.explanationDueAt?.toISOString() ?? null,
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
}
