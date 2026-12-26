import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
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
} from 'class-validator';
import { CaseStatus, TicketType } from '../../../common/constants/domain.constants';

export class CreateCaseDto {
  @ApiPropertyOptional({ example: 'PTM-6900199999' })
  @IsOptional()
  @IsString()
  ptmTicketNo?: string;

  @ApiProperty({ enum: TicketType, example: TicketType.ON_SITE })
  @IsEnum(TicketType)
  ticketType!: TicketType;

  @ApiProperty({ example: 'TR-101' })
  @IsString()
  @IsNotEmpty()
  offenseCode!: string;

  @ApiProperty({ example: 'ขับรถเร็วเกินกว่าอัตราที่กฎหมายกำหนด' })
  @IsString()
  @IsNotEmpty()
  offenseTitle!: string;

  @ApiProperty({ example: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 67 วรรคหนึ่ง' })
  @IsString()
  @IsNotEmpty()
  offenseLawSection!: string;

  @ApiProperty({ example: 'กข 1234 กรุงเทพมหานคร' })
  @IsString()
  @IsNotEmpty()
  licensePlate!: string;

  @ApiPropertyOptional({ example: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน' })
  @IsOptional()
  @IsString()
  vehicleType?: string;

  @ApiProperty({ example: '2026-12-10T09:30:00.000Z' })
  @IsDateString()
  incidentAt!: string;

  @ApiProperty({ example: 'ถนนพระรามที่ 1 เขตปทุมวัน กรุงเทพมหานคร' })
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
  @IsString()
  @Matches(/^\d{13}$/, { message: 'เลขบัตรประจำตัวประชาชนต้องเป็นตัวเลข 13 หลัก' })
  accusedNationalId!: string;

  @ApiProperty({ example: 'นายสมหมาย รักดี' })
  @IsString()
  @IsNotEmpty()
  accusedFullName!: string;

  @ApiProperty({ example: '123 ถนนพญาไท เขตราชเทวี กรุงเทพมหานคร 10400' })
  @IsString()
  @IsNotEmpty()
  accusedAddress!: string;

  @ApiPropertyOptional({ example: '081-234-5678' })
  @IsOptional()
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
  @IsString()
  @IsNotEmpty()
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
  @IsString()
  @IsNotEmpty()
  referenceNo!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;
}

export class ReferProsecutorDto {
  @ApiProperty({ example: 'อส.2569/10101-0021' })
  @IsString()
  @IsNotEmpty()
  prosecutorRefNo!: string;

  @ApiProperty({ example: 'ผู้ถูกกล่าวหาปฏิเสธข้อกล่าวหาและไม่ชำระค่าปรับภายในกำหนด ส่งสำนวนฟ้องศาลตาม ม.23' })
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
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  notes!: string;
}

export class DecideApprovalStepDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'], example: 'APPROVED' })
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({
    example: 'ตรวจสอบสำนวน เอกสาร พหน.1 และ พหน.2-1 ครบถ้วนถูกต้อง เห็นควรอนุมัติ',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class ReturnForRevisionDto {
  @ApiProperty({
    example: 'กรุณาตรวจสอบเลขทะเบียนรถและแนบภาพถ่ายประกอบความผิดเพิ่มเติมให้ชัดเจน',
  })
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
}

export class UpdateCaseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  ptmTicketNo?: string;

  @ApiPropertyOptional({ enum: TicketType })
  @IsOptional()
  @IsEnum(TicketType)
  ticketType?: TicketType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offenseCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offenseTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  offenseLawSection?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  licensePlate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  vehicleType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  incidentAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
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
  @IsString()
  @Matches(/^\d{13}$/, {
    message: 'เลขบัตรประจำตัวประชาชนต้องเป็นตัวเลข 13 หลัก',
  })
  accusedNationalId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accusedFullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accusedAddress?: string;

  @ApiPropertyOptional()
  @IsOptional()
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
