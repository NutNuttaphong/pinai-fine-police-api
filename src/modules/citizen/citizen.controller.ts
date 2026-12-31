import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { CitizenService } from './citizen.service';
import { LoginRateLimitGuard } from '../../common/guards/login-rate-limit.guard';
import {
  MAX_IMAGE_SIZE_BYTES,
  UploadedImageFile,
} from '../../common/utils/image-upload.util';
import {
  CitizenExplanationDto,
  CitizenInstallmentRequestDto,
  CitizenLookupDto,
} from './dto/citizen.dto';

@ApiTags('Citizen Portal (Public)')
@Controller('citizen')
export class CitizenController {
  constructor(private readonly citizenService: CitizenService) {}

  @Post('lookup')
  @UseGuards(LoginRateLimitGuard)
  @ApiOperation({
    summary: 'ประชาชนตรวจสอบสถานะสำนวนด้วยเลขใบสั่ง/เลขสำนวน + เลขบัตรประชาชน 13 หลัก',
  })
  lookup(@Body() dto: CitizenLookupDto) {
    return this.citizenService.lookup(dto);
  }

  @Post('cases/:caseId/explanation')
  @ApiOperation({ summary: 'ประชาชนยื่นคำชี้แจงข้อกล่าวหาออนไลน์' })
  submitExplanation(
    @Param('caseId') caseId: string,
    @Body() dto: CitizenExplanationDto,
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: Request,
  ) {
    return this.citizenService.submitExplanation(
      caseId,
      dto,
      authHeader,
      req.ip,
    );
  }

  @Post('cases/:caseId/explanation-evidences')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'ประชาชนแนบรูปภาพหลักฐานประกอบคำชี้แจงออนไลน์ (สูงสุด 3 รูป)',
  })
  @UseInterceptors(
    FilesInterceptor('files', 3, {
      limits: { fileSize: MAX_IMAGE_SIZE_BYTES },
    }),
  )
  uploadExplanationEvidences(
    @Param('caseId') caseId: string,
    @UploadedFiles() files: UploadedImageFile[],
    @Body('caption') caption: unknown,
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: Request,
  ) {
    return this.citizenService.uploadExplanationEvidences(
      caseId,
      files,
      caption,
      authHeader,
      req.ip,
    );
  }

  @Post('cases/:caseId/installment-request')
  @ApiOperation({ summary: 'ประชาชนยื่นคำร้องขอผ่อนชำระค่าปรับออนไลน์' })
  requestInstallment(
    @Param('caseId') caseId: string,
    @Body() dto: CitizenInstallmentRequestDto,
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: Request,
  ) {
    return this.citizenService.requestInstallment(
      caseId,
      dto,
      authHeader,
      req.ip,
    );
  }

  @Get('cases/:caseId/evidences/:evidenceId/file')
  @ApiOperation({
    summary: 'ประชาชนเปิดดูรูปภาพหลักฐานความผิดและหลักฐานคำชี้แจงในสำนวนของตนเอง',
  })
  async getEvidenceFile(
    @Param('caseId') caseId: string,
    @Param('evidenceId') evidenceId: string,
    @Headers('authorization') authHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const fileMeta = await this.citizenService.getEvidenceFile(
      caseId,
      evidenceId,
      authHeader,
    );
    res.setHeader('Content-Type', fileMeta.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return new StreamableFile(fileMeta.stream);
  }

  @Get('verify-document/:code')
  @ApiOperation({ summary: 'ตรวจสอบความถูกต้องของเอกสารทางกฎหมายด้วยรหัส QR' })
  verifyDocument(@Param('code') code: string) {
    return this.citizenService.verifyDocument(code);
  }
}
