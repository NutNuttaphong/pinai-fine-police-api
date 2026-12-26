import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @ApiProperty({ example: 'Police@2569' })
  @IsString()
  @IsNotEmpty({ message: 'กรุณาระบุรหัสผ่านปัจจุบัน' })
  currentPassword!: string;

  @ApiProperty({ example: 'NewPolice@2569', minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร' })
  @MaxLength(100)
  newPassword!: string;
}
