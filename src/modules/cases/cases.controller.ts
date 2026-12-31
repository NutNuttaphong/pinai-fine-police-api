import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import {
  MAX_IMAGE_SIZE_BYTES,
  MAX_IMAGES_PER_REQUEST,
  UploadedImageFile,
} from '../../common/utils/image-upload.util';
import { CasesService } from './cases.service';
import { CaseWorkflowService } from './case-workflow.service';
import { ProsecutionApprovalService } from './prosecution-approval.service';
import { CaseEvidenceService } from './case-evidence.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../../common/constants/permissions.constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUserPayload } from '../../common/constants/domain.constants';
import {
  BatchImportCasesDto,
  BatchIssueNoticeDto,
  CancelCaseDto,
  CreateCaseDto,
  DecideApprovalStepDto,
  DecideInstallmentPlanDto,
  DismissCaseDto,
  IssueNoticeDto,
  IssueOrderDto,
  QueryCasesDto,
  RecordDeliveryDto,
  RecordPaymentDto,
  ReferProsecutorDto,
  ReissueDocumentDto,
  RequestProsecutionApprovalDto,
  ResubmitRevisionDto,
  ReturnForRevisionDto,
  RevealNationalIdDto,
  SubmitExplanationDto,
  UpdateCaseDto,
  UploadEvidenceDto,
} from './dto/case.dto';

@ApiTags('Cases')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('cases')
export class CasesController {
  constructor(
    private readonly casesService: CasesService,
    private readonly workflowService: CaseWorkflowService,
    private readonly approvalService: ProsecutionApprovalService,
    private readonly evidenceService: CaseEvidenceService,
  ) {}

  @Get()
  @RequirePermissions(Permission.CASE_VIEW)
  @ApiOperation({ summary: 'ค้นหาและแสดงรายการสำนวนพินัยจราจร' })
  findAll(@Query() query: QueryCasesDto, @CurrentUser() user: AuthUserPayload) {
    return this.casesService.findAll(query, user);
  }

  @Get('export')
  @RequirePermissions(Permission.REPORT_VIEW)
  @ApiOperation({ summary: 'ส่งออกทะเบียนสำนวนพินัยเป็นไฟล์ CSV (ปกปิดเลขบัตร ปชช. ตาม PDPA และบันทึก Audit Log)' })
  async exportCsv(
    @Query() query: QueryCasesDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const csv = await this.casesService.exportCsv(query, user, req.ip);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="pinai-cases-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(csv);
  }

  @Post('batch/issue-notice')
  @RequirePermissions(Permission.NOTICE_ISSUE)
  @ApiOperation({ summary: 'ออกหนังสือแจ้งข้อกล่าวหา พหน.1 แบบกลุ่ม (สูงสุด 50 สำนวน)' })
  batchIssueNotice(
    @Body() dto: BatchIssueNoticeDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.batchIssueNotice(dto, user, req.ip);
  }

  @Post('batch/import')
  @RequirePermissions(Permission.CASE_CREATE)
  @ApiOperation({ summary: 'นำเข้าร่างสำนวนจากข้อมูล PTM CSV แบบกลุ่ม (สูงสุด 100 แถว)' })
  batchImport(
    @Body() dto: BatchImportCasesDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.casesService.batchImport(dto, user, req.ip);
  }

  @Get(':id')
  @RequirePermissions(Permission.CASE_VIEW)
  @ApiOperation({ summary: 'ดึงรายละเอียดสำนวน เอกสาร การชำระ และ Audit Log' })
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUserPayload) {
    return this.casesService.findOne(id, user);
  }

  @Post()
  @RequirePermissions(Permission.CASE_CREATE)
  @ApiOperation({ summary: 'สร้างสำนวนพินัยจราจรใหม่ (เฉพาะพนักงานเจ้าหน้าที่)' })
  create(
    @Body() dto: CreateCaseDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.casesService.create(dto, user, req.ip);
  }

  @Patch(':id')
  @RequirePermissions(Permission.CASE_EDIT)
  @ApiOperation({
    summary: 'แก้ไขข้อมูลสำนวน (เฉพาะพนักงานเจ้าหน้าที่ เมื่ออยู่สถานะร่างหรือส่งกลับแก้ไข)',
  })
  updateCase(
    @Param('id') id: string,
    @Body() dto: UpdateCaseDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.casesService.updateCase(id, dto, user, req.ip);
  }

  @Post(':id/return-for-revision')
  @RequirePermissions(Permission.CASE_RETURN_REVISION)
  @ApiOperation({
    summary: 'ส่งสำนวนกลับให้พนักงานเจ้าหน้าที่แก้ไข (หัวหน้างานจราจร)',
  })
  returnForRevision(
    @Param('id') id: string,
    @Body() dto: ReturnForRevisionDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.returnForRevision(id, dto, user, req.ip);
  }

  @Post(':id/resubmit')
  @RequirePermissions(Permission.CASE_EDIT)
  @ApiOperation({
    summary: 'ส่งสำนวนกลับเพื่อพิจารณาใหม่หลังแก้ไขเรียบร้อยแล้ว (เฉพาะพนักงานเจ้าหน้าที่)',
  })
  resubmitAfterRevision(
    @Param('id') id: string,
    @Body() dto: ResubmitRevisionDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.resubmitAfterRevision(id, dto, user, req.ip);
  }

  @Post(':id/issue-notice')
  @RequirePermissions(Permission.NOTICE_ISSUE)
  @ApiOperation({ summary: 'ออกหนังสือแจ้งข้อกล่าวหา พหน.1 (เฉพาะพนักงานเจ้าหน้าที่)' })
  issueNotice(
    @Param('id') id: string,
    @Body() dto: IssueNoticeDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.issueNotice(id, dto, user, req.ip);
  }

  @Post(':id/explanation')
  @RequirePermissions(Permission.EXPLANATION_RECORD)
  @ApiOperation({ summary: 'บันทึกคำชี้แจงของผู้ถูกกล่าวหา (เฉพาะพนักงานเจ้าหน้าที่)' })
  submitExplanation(
    @Param('id') id: string,
    @Body() dto: SubmitExplanationDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.submitExplanation(id, dto, user, req.ip);
  }

  @Post(':id/issue-order')
  @RequirePermissions(Permission.ORDER_ISSUE)
  @ApiOperation({ summary: 'อนุมัติและออกคำสั่งปรับเป็นพินัย พหน.2-1 (เฉพาะหัวหน้างานจราจร)' })
  issueOrder(
    @Param('id') id: string,
    @Body() dto: IssueOrderDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.issueOrder(id, dto, user, req.ip);
  }

  @Post(':id/dismiss')
  @RequirePermissions(Permission.CASE_DISMISS)
  @ApiOperation({ summary: 'สั่งยุติเรื่อง (เฉพาะหัวหน้างานจราจร)' })
  dismissCase(
    @Param('id') id: string,
    @Body() dto: DismissCaseDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.dismissCase(id, dto, user, req.ip);
  }

  @Post(':id/cancel')
  @RequirePermissions(Permission.CASE_EDIT)
  @ApiOperation({
    summary: 'ยกเลิกสำนวนร่างที่บันทึกผิดพลาดก่อนออก พหน.1 (เก็บประวัติ Audit Log ถาวร)',
  })
  cancelCase(
    @Param('id') id: string,
    @Body() dto: CancelCaseDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.cancelCase(id, dto, user, req.ip);
  }

  @Post(':id/payments')
  @RequirePermissions(Permission.PAYMENT_RECORD)
  @ApiOperation({ summary: 'บันทึกการชำระค่าปรับหรือผ่อนชำระ (เฉพาะเจ้าหน้าที่การเงิน)' })
  recordPayment(
    @Param('id') id: string,
    @Body() dto: RecordPaymentDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.recordPayment(id, dto, user, req.ip);
  }

  @Post(':id/installment-plan/decide')
  @RequirePermissions(Permission.INSTALLMENT_APPROVE)
  @ApiOperation({
    summary: 'อนุมัติหรือไม่อนุมัติแผนผ่อนชำระค่าปรับและสร้างตารางงวดรายเดือน (เฉพาะหัวหน้างานจราจร)',
  })
  decideInstallmentPlan(
    @Param('id') id: string,
    @Body() dto: DecideInstallmentPlanDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.decideInstallmentPlan(id, dto, user, req.ip);
  }

  @Post(':id/reveal-national-id')
  @RequirePermissions(Permission.PII_REVEAL)
  @ApiOperation({
    summary: 'เปิดดูเลขประจำตัวประชาชนฉบับเต็มตามเงื่อนไข PDPA (บันทึก Audit Log พร้อมเหตุผล)',
  })
  revealNationalId(
    @Param('id') id: string,
    @Body() dto: RevealNationalIdDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.casesService.revealNationalId(id, dto.reason, user, req.ip);
  }

  @Post(':id/prosecution-approval/request')
  @RequirePermissions(Permission.PROSECUTION_REQUEST)
  @ApiOperation({
    summary: 'ยื่นขออนุมัติส่งสำนวนพนักงานอัยการ ขั้นที่ 1 (เฉพาะพนักงานเจ้าหน้าที่)',
  })
  requestProsecutionApproval(
    @Param('id') id: string,
    @Body() dto: RequestProsecutionApprovalDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.approvalService.requestApproval(id, dto, user, req.ip);
  }

  @Post(':id/prosecution-approval/steps/:stepOrder/decide')
  @ApiOperation({
    summary: 'พิจารณาอนุมัติหรือตีกลับสำนวนตามลำดับขั้น (ขั้นที่ 2 หัวหน้างาน / ขั้นที่ 3 ผกก.)',
  })
  decideProsecutionApprovalStep(
    @Param('id') id: string,
    @Param('stepOrder', ParseIntPipe) stepOrder: number,
    @Body() dto: DecideApprovalStepDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.approvalService.decideStep(id, stepOrder, dto, user, req.ip);
  }

  @Post(':id/refer-prosecutor')
  @RequirePermissions(Permission.PROSECUTION_REFER)
  @ApiOperation({
    summary: 'นำส่งสำนวนพนักงานอัยการตามมาตรา 23 (เฉพาะผู้กำกับการสถานี หลังอนุมัติครบ 3 ขั้น)',
  })
  referProsecutor(
    @Param('id') id: string,
    @Body() dto: ReferProsecutorDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.approvalService.referProsecutor(id, dto, user, req.ip);
  }

  @Post(':id/documents/reissue')
  @ApiOperation({
    summary: 'ออกเอกสาร พหน.1 / พหน.2-1 ฉบับปรับปรุง (v2+) พร้อมรหัสยืนยัน QR ใหม่',
  })
  reissueDocument(
    @Param('id') id: string,
    @Body() dto: ReissueDocumentDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.reissueDocument(id, dto, user, req.ip);
  }

  @Post(':id/record-delivery')
  @RequirePermissions(Permission.CASE_EDIT)
  @ApiOperation({
    summary: 'บันทึกวันที่ผู้ถูกกล่าวหาได้รับเอกสารตามใบตอบรับไปรษณีย์ (ป.133 ก.) เพื่อคำนวณกรอบเวลา 30 วันใหม่',
  })
  recordDelivery(
    @Param('id') id: string,
    @Body() dto: RecordDeliveryDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.workflowService.recordDelivery(id, dto, user, req.ip);
  }

  @Post(':id/evidences')
  @RequirePermissions(Permission.EVIDENCE_MANAGE)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'อัปโหลดรูปภาพประกอบความผิด (เฉพาะพนักงานเจ้าหน้าที่)' })
  @UseInterceptors(
    FilesInterceptor('files', MAX_IMAGES_PER_REQUEST, {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    }),
  )
  uploadEvidences(
    @Param('id') id: string,
    @UploadedFiles() files: UploadedImageFile[],
    @Body() dto: UploadEvidenceDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.evidenceService.uploadEvidences(
      id,
      files,
      dto.caption,
      dto.capturedAt,
      user,
      req.ip,
    );
  }

  @Get(':id/evidences/:evidenceId/file')
  @RequirePermissions(Permission.CASE_VIEW)
  @ApiOperation({ summary: 'ดึงไฟล์รูปภาพประกอบความผิด (ตรวจสอบสิทธิ์และสถานี)' })
  async getEvidenceFile(
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
    @CurrentUser() user: AuthUserPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const fileMeta = await this.evidenceService.getEvidenceFile(
      id,
      evidenceId,
      user,
    );

    res.setHeader('Content-Type', fileMeta.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return new StreamableFile(fileMeta.stream);
  }

  @Delete(':id/evidences/:evidenceId')
  @RequirePermissions(Permission.EVIDENCE_MANAGE)
  @ApiOperation({ summary: 'ลบรูปภาพประกอบความผิด (เฉพาะพนักงานเจ้าหน้าที่)' })
  deleteEvidence(
    @Param('id') id: string,
    @Param('evidenceId') evidenceId: string,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.evidenceService.deleteEvidence(id, evidenceId, user, req.ip);
  }
}
