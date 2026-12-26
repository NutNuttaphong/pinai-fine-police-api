import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../../common/constants/domain.constants';

export class QueryUsersDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  stationId?: string;

  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;
}

export class CreateUserDto {
  @ApiProperty({ example: 'POL-1002' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[A-Za-z0-9-]{4,24}$/, {
    message: 'รหัสเจ้าหน้าที่ต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือขีด (-) 4-24 ตัวอักษร',
  })
  officerCode!: string;

  @ApiProperty({ example: 'Police@2569', minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'รหัสผ่านต้องมีความยาวอย่างน้อย 8 ตัวอักษร' })
  @MaxLength(64)
  password!: string;

  @ApiProperty({ example: 'ร.ต.อ.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  rank!: string;

  @ApiProperty({ example: 'สมศักดิ์ รักความยุติธรรม' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ enum: UserRole, example: UserRole.OFFICER })
  @IsEnum(UserRole)
  role!: UserRole;

  @ApiProperty({ description: 'UUID ของสถานีตำรวจ' })
  @IsString()
  @IsNotEmpty()
  stationId!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean = true;
}

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'พ.ต.ต.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  rank?: string;

  @ApiPropertyOptional({ example: 'สมศักดิ์ รักความยุติธรรม' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  stationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'ระบุเฉพาะกรณีต้องการรีเซ็ตรหัสผ่านใหม่' })
  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 8 ตัวอักษร' })
  @MaxLength(64)
  password?: string;
}
