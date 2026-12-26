import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateStationDto {
  @ApiProperty({ example: 'STN-10201' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Za-z0-9-]{3,24}$/, {
    message: 'รหัสสถานีต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือขีด (-) 3-24 ตัวอักษร',
  })
  code!: string;

  @ApiProperty({ example: 'สน.บางรัก' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'กรุงเทพมหานคร' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  province!: string;
}

export class UpdateStationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  province?: string;
}

export class CreateOffenseDto {
  @ApiProperty({ example: 'TR-501' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Za-z0-9-]{2,20}$/, {
    message: 'รหัสฐานความผิดต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือขีด (-) 2-20 ตัวอักษร',
  })
  code!: string;

  @ApiProperty({ example: 'ใช้โทรศัพท์เคลื่อนที่ขณะขับรถโดยไม่ใช้อุปกรณ์เสริม' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({ example: 'พ.ร.บ.จราจรทางบก พ.ศ. 2522 มาตรา 43(9)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  lawSection!: string;

  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(100000)
  defaultFine!: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean = true;
}

export class UpdateOffenseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  lawSection?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(100000)
  defaultFine?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
