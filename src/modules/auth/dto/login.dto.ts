import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'POL-2001' })
  @IsString()
  @IsNotEmpty()
  officerCode!: string;

  @ApiProperty({ example: 'Police@2569' })
  @IsString()
  @IsNotEmpty()
  password!: string;
}
