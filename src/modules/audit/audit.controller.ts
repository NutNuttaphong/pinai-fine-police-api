import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AuditService } from './audit.service';
import { QueryAuditLogsDto } from './dto/audit.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../../common/constants/permissions.constants';

@ApiTags('Audit Logs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'ตรวจสอบ Global Audit Log ทั้งระบบ (เฉพาะ ADMIN)' })
  findAll(@Query() query: QueryAuditLogsDto) {
    return this.auditService.findAll(query);
  }

  @Get('export')
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'ส่งออก Global Audit Log เป็นไฟล์ CSV (เฉพาะ ADMIN)' })
  async exportCsv(
    @Query() query: QueryAuditLogsDto,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.auditService.exportCsv(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="pinai-audit-logs.csv"',
    );
    res.send(csv);
  }
}
