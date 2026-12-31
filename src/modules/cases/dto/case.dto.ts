import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CaseStatus, TicketType } from '../../../common/constants/domain.constants';

const trimValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCaseDto {
  @ApiPropertyOptional({ example: 'PTM-6900199999' })
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  ptmTicketNo?: string;

  @ApiProperty({ enum: TicketType, example: TicketType.ON_SITE })
  @IsEnum(TicketType)
  ticketType!: TicketType;

  @ApiProperty({ example: 'TR-101' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  offenseCode!: string;

  @ApiProperty({ example: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  offenseTitle!: string;

  @ApiProperty({ example: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  offenseLawSection!: string;

  @ApiProperty({ example: 'กข 1234 กรุงเทพมหานคร' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  licensePlate!: string;

  @ApiPropertyOptional({ example: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน' })
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  vehicleType?: string;

  @ApiProperty({ example: '2026-12-10T09:30:00.000Z' })
  @IsDateString()
  incidentAt!: string;

  @ApiProperty({ example: 'ถนนพระรามที่ 1 เขตปทุมวัน กรุงเทพมหานคร' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  location!: string;

  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(100000)
  fineAmount!: number;

  @ApiProperty({ example: '1100701234567' })
  @Transform(trimValue)
  @IsString()
  @Matches(/^\d{13}$/, { message: 'เลขบัตรประจำตัวประชาชนต้องเป็นตัวเลข 13 หลัก' })
  accusedNationalId!: string;

  @ApiProperty({ example: 'นายสมหมาย รักดี' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  accusedFullName!: string;

  @ApiProperty({ example: '123 ถนนพญาไท เขตราชเทวี กรุงเทพมหานคร 10400' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  accusedAddress!: string;

  @ApiPropertyOptional({ example: '081-234-5678' })
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  accusedPhone?: string;
}

export class QueryCasesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: CaseStatus })
  @IsOptional()
  @IsEnum(CaseStatus)
  status?: CaseStatus;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 10;

  @ApiPropertyOptional({ enum: ['createdAt', 'updatedAt'], default: 'createdAt' })
  @IsOptional()
  @IsEnum(['createdAt', 'updatedAt'])
  sortBy?: 'createdAt' | 'updatedAt' = 'createdAt';

  @ApiPropertyOptional({ description: 'กรองเฉพาะสำนวนที่มีคำร้องขอผ่อนชำระรออนุมัติ (true)' })
  @IsOptional()
  @IsString()
  installmentPending?: string;
}

export class IssueNoticeDto {
  @ApiPropertyOptional({ default: 30, minimum: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(30)
  @Max(90)
  explanationDays?: number = 30;
}

export class SubmitExplanationDto {
  @ApiProperty({ example: 'ผู้ถูกกล่าวหาชี้แจงว่ามีเหตุฉุกเฉินทางการแพทย์พร้อมเอกสารรับรอง' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  explanationText!: string;
}

export class IssueOrderDto {
  @ApiPropertyOptional({ example: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(100000)
  adjustedFineAmount?: number;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(90)
  paymentDays?: number = 30;
}

export class DismissCaseDto {
  @ApiProperty({ example: 'ตรวจสอบหลักฐานแล้วพบว่าป้ายทะเบียนรถไม่ตรงกับผู้ถูกกล่าวหา' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  reason!: string;
}

export class CancelCaseDto {
  @ApiProperty({ example: 'บันทึกข้อมูลร่างสำนวนซ้ำซ้อนหรือผิดพลาดก่อนออก พหน.1' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty({ message: 'กรุณาระบุเหตุผลการยกเลิกสำนวนร่าง' })
  @MaxLength(500)
  reason!: string;
}

export class RecordPaymentDto {
  @ApiProperty({ enum: ['FULL', 'INSTALLMENT'], example: 'FULL' })
  @IsEnum(['FULL', 'INSTALLMENT'])
  paymentType!: 'FULL' | 'INSTALLMENT';

  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  installmentNo?: number = 1;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  totalInstallments?: number = 1;

  @ApiProperty({ example: 'RCP-2569-10101-0102' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  referenceNo!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  note?: string;
}

export class ReferProsecutorDto {
  @ApiProperty({ example: 'อส.2569/10101-0021' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  prosecutorRefNo!: string;

  @ApiProperty({ example: 'ผู้ถูกกล่าวหาปฏิเสธข้อกล่าวหาและไม่ชำระค่าปรับภายในกำหนด ส่งสำนวนฟ้องศาลตาม ม.23' })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  prosecutorNotes!: string;
}

export class UploadEvidenceDto {
  @ApiPropertyOptional({ example: 'ภาพจากกล้องตรวจจับความเร็วขณะกระทำผิด' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  caption?: string;

  @ApiPropertyOptional({ example: '2026-12-14T09:15:00.000Z' })
  @IsOptional()
  @IsDateString()
  capturedAt?: string;
}

export class RequestProsecutionApprovalDto {
  @ApiProperty({
    example:
      'ผู้ถูกกล่าวหาไม่ชำระค่าปรับภายใน 30 วันหลังได้รับคำสั่ง พหน.2-1 เอกสารและพยานหลักฐานครบถ้วน ขอเสนอพิจารณาอนุมัติส่งอัยการตามมาตรา 23',
  })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  notes!: string;

  @ApiPropertyOptional({
    enum: ['OVERDUE', 'OBJECTED'],
    default: 'OVERDUE',
    description:
      'OVERDUE = ไม่ชำระภายในกำหนดตาม พหน.2-1, OBJECTED = ผู้ถูกกล่าวหาปฏิเสธ/โต้แย้งคำสั่งปรับ ม.23',
  })
  @IsOptional()
  @IsEnum(['OVERDUE', 'OBJECTED'])
  referralTrigger?: 'OVERDUE' | 'OBJECTED' = 'OVERDUE';
}

export class RecordDeliveryDto {
  @ApiProperty({ enum: ['PHN_1', 'PHN_2_1'], example: 'PHN_1' })
  @IsEnum(['PHN_1', 'PHN_2_1'])
  docType!: 'PHN_1' | 'PHN_2_1';

  @ApiProperty({ example: '2026-12-20T09:00:00.000Z' })
  @IsDateString()
  deliveredAt!: string;

  @ApiPropertyOptional({ example: 'RF123456789TH' })
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(100)
  postalTrackingNo?: string;
}

export class DecideApprovalStepDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'], example: 'APPROVED' })
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({
    example: 'ตรวจสอบสำนวน เอกสาร พหน.1 และ พหน.2-1 ครบถ้วนถูกต้อง เห็นควรอนุมัติ',
  })
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class ReturnForRevisionDto {
  @ApiProperty({
    example: 'กรุณาตรวจสอบเลขทะเบียนรถและแนบภาพถ่ายประกอบความผิดเพิ่มเติมให้ชัดเจน',
  })
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason!: string;
}

export class ResubmitRevisionDto {
  @ApiPropertyOptional({
    example: 'แก้ไขสถานที่เกิดเหตุและแนบภาพถ่ายหลักฐานเพิ่มเติมเรียบร้อยแล้ว',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  revisionNote?: string;
}

export class ReissueDocumentDto {
  @ApiProperty({ enum: ['PHN_1', 'PHN_2_1'], example: 'PHN_1' })
  @IsEnum(['PHN_1', 'PHN_2_1'])
  docType!: 'PHN_1' | 'PHN_2_1';

  @ApiPropertyOptional({ example: 'ออกฉบับปรับปรุงหลังแก้ไขรายละเอียดสถานที่เกิดเหตุ' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    example: 30,
    minimum: 30,
    maximum: 90,
    description: 'รีเซ็ตวันครบกำหนดชี้แจงใหม่ (สำหรับ พหน.1 ฉบับปรับปรุง)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(30)
  @Max(90)
  resetDueDays?: number;
}

export class UpdateCaseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  ptmTicketNo?: string;

  @ApiPropertyOptional({ enum: TicketType })
  @IsOptional()
  @IsEnum(TicketType)
  ticketType?: TicketType;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  offenseCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  offenseTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  offenseLawSection?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  licensePlate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  vehicleType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  incidentAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  location?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(100000)
  fineAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @Matches(/^\d{13}$/, {
    message: 'เลขบัตรประจำตัวประชาชนต้องเป็นตัวเลข 13 หลัก',
  })
  accusedNationalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  accusedFullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  accusedAddress?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  accusedPhone?: string;
}

export class RevealNationalIdDto {
  @ApiProperty({
    example: 'ตรวจสอบยืนยันตัวตนเพื่อจัดทำหนังสือนำส่งพนักงานอัยการ',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'กรุณาระบุเหตุผลการเปิดดูเลขประจำตัวประชาชน' })
  @MinLength(5, { message: 'กรุณาระบุเหตุผลการเปิดดูอย่างน้อย 5 ตัวอักษร' })
  @MaxLength(500)
  reason!: string;
}

export class DecideInstallmentPlanDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'], example: 'APPROVED' })
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({ example: 3, minimum: 2, maximum: 6 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(6)
  approvedMonths?: number;

  @ApiPropertyOptional({
    example: 'อนุมัติผ่อนชำระ 3 งวด ตามหลักฐานรายได้ของผู้ถูกกล่าวหา',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  decisionNote?: string;
}

export class BatchIssueNoticeDto {
  @ApiProperty({ type: [String], example: ['case-id-1', 'case-id-2'] })
  @IsArray()
  @ArrayMinSize(1, { message: 'กรุณาเลือกอย่างน้อย 1 สำนวน' })
  @ArrayMaxSize(50, { message: 'ออก พหน.1 แบบกลุ่มได้สูงสุด 50 สำนวนต่อครั้ง' })
  @IsString({ each: true })
  caseIds!: string[];

  @ApiPropertyOptional({ default: 30, minimum: 30, maximum: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(30)
  @Max(90)
  explanationDays?: number = 30;
}

export class BatchImportRowDto {
  @IsOptional()
  @IsString()
  ptmTicketNo?: string;

  @IsOptional()
  @IsString()
  ticketType?: string;

  @IsOptional()
  @IsString()
  offenseCode?: string;

  @IsOptional()
  @IsString()
  offenseTitle?: string;

  @IsOptional()
  @IsString()
  offenseLawSection?: string;

  @IsOptional()
  @IsString()
  licensePlate?: string;

  @IsOptional()
  @IsString()
  vehicleType?: string;

  @IsOptional()
  @IsString()
  incidentAt?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  fineAmount?: number;

  @IsOptional()
  @IsString()
  accusedNationalId?: string;

  @IsOptional()
  @IsString()
  accusedFullName?: string;

  @IsOptional()
  @IsString()
  accusedAddress?: string;

  @IsOptional()
  @IsString()
  accusedPhone?: string;
}

export class BatchImportCasesDto {
  @ApiProperty({ type: [BatchImportRowDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'ไม่พบข้อมูลแถวสำหรับนำเข้า' })
  @ArrayMaxSize(100, { message: 'นำเข้าสำนวนแบบกลุ่มได้สูงสุด 100 แถวต่อครั้ง' })
  @ValidateNested({ each: true })
  @Type(() => BatchImportRowDto)
  rows!: BatchImportRowDto[];
}
