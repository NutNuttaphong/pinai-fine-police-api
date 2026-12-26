import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CitizenLookupDto {
  @ApiProperty({ example: 'PTM-6900182441' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  referenceNo!: string;

  @ApiProperty({ example: '1100701234567' })
  @IsString()
  @Matches(/^\d{13}$/, {
    message: 'เลขประจำตัวประชาชนต้องเป็นตัวเลข 13 หลัก',
  })
  nationalId!: string;
}

export class CitizenExplanationDto {
  @ApiProperty({
    example: 'ข้าพเจ้าขอชี้แจงข้อเท็จจริงเนื่องจากเกิดเหตุฉุกเฉินพร้อมหลักฐานอ้างอิง',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1500)
  explanationText!: string;
}

export class CitizenInstallmentRequestDto {
  @ApiProperty({ example: 3, minimum: 2, maximum: 6 })
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(6)
  requestedMonths!: number;

  @ApiProperty({ example: 'มีรายได้จำกัดและภาระค่าใช้จ่ายครอบครัว ขอผ่อนชำระเป็นรายเดือน' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason!: string;
}
