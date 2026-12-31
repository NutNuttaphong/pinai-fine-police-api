import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AuditService } from './audit.service';
import { QueryAuditLogsDto } from './dto/audit.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../../common/constants/permissions.constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUserPayload } from '../../common/constants/domain.constants';

@ApiTags('Audit Logs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({
    summary: 'ตรวจสอบ Audit Log (ADMIN ดูทั้งระบบ / ผกก. ดูเฉพาะสถานีตนเอง)',
  })
  findAll(
    @Query() query: QueryAuditLogsDto,
    @CurrentUser() user: AuthUserPayload,
  ) {
    return this.auditService.findAll(query, user);
  }

  @Get('export')
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({
    summary: 'ส่งออก Audit Log เป็นไฟล์ CSV (ADMIN ทั้งระบบ / ผกก. เฉพาะสถานีตนเอง)',
  })
  async exportCsv(
    @Query() query: QueryAuditLogsDto,
    @CurrentUser() user: AuthUserPayload,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.auditService.exportCsv(query, user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="pinai-audit-logs.csv"',
    );
    res.send(csv);
  }
}
