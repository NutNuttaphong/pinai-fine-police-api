import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { ReportsService } from './reports.service';
import { QueryReportDto } from './dto/report.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../../common/constants/permissions.constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUserPayload } from '../../common/constants/domain.constants';

@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('summary')
  @RequirePermissions(Permission.REPORT_VIEW)
  @ApiOperation({ summary: 'ดูรายงานสรุปสถิติสำนวนพินัยแยกตามสถานีและฐานความผิด' })
  getSummary(
    @Query() query: QueryReportDto,
    @CurrentUser() user: AuthUserPayload,
  ) {
    return this.reportsService.getSummary(query, user);
  }

  @Get('export')
  @RequirePermissions(Permission.REPORT_VIEW)
  @ApiOperation({ summary: 'ส่งออกรายงานสรุปสถิติแยกตามสถานีเป็นไฟล์ CSV' })
  async exportCsv(
    @Query() query: QueryReportDto,
    @CurrentUser() user: AuthUserPayload,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.reportsService.exportCsv(query, user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="pinai-fine-report.csv"',
    );
    res.send(csv);
  }
}
