import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { MasterDataService } from './master-data.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../../common/constants/permissions.constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  AuthUserPayload,
  UserRole,
} from '../../common/constants/domain.constants';
import {
  CreateOffenseDto,
  CreateStationDto,
  UpdateOffenseDto,
  UpdateStationDto,
} from './dto/master-data.dto';

@ApiTags('Master Data')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('master-data')
export class MasterDataController {
  constructor(private readonly masterDataService: MasterDataService) {}

  @Get('stations')
  @ApiOperation({ summary: 'ดูรายชื่อสถานีตำรวจพร้อมจำนวนเจ้าหน้าที่และสำนวน' })
  findStations(@CurrentUser() user: AuthUserPayload) {
    return this.masterDataService.findStations(user);
  }

  @Post('stations')
  @RequirePermissions(Permission.MASTER_DATA_MANAGE)
  @ApiOperation({ summary: 'เพิ่มสถานีตำรวจใหม่ (เฉพาะผู้ดูแลระบบส่วนกลาง)' })
  createStation(
    @Body() dto: CreateStationDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.masterDataService.createStation(dto, user, req.ip);
  }

  @Patch('stations/:id')
  @RequirePermissions(Permission.MASTER_DATA_MANAGE)
  @ApiOperation({ summary: 'แก้ไขข้อมูลสถานีตำรวจ (เฉพาะผู้ดูแลระบบส่วนกลาง)' })
  updateStation(
    @Param('id') id: string,
    @Body() dto: UpdateStationDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.masterDataService.updateStation(id, dto, user, req.ip);
  }

  @Delete('stations/:id')
  @RequirePermissions(Permission.MASTER_DATA_MANAGE)
  @ApiOperation({ summary: 'ลบสถานีตำรวจ (เฉพาะผู้ดูแลระบบส่วนกลาง)' })
  deleteStation(
    @Param('id') id: string,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.masterDataService.deleteStation(id, user, req.ip);
  }

  @Get('offenses')
  @ApiOperation({ summary: 'ดึงรายการฐานความผิดและอัตราค่าปรับมาตรฐาน' })
  findOffenses(
    @Query('includeInactive') includeInactive: string | undefined,
    @CurrentUser() user: AuthUserPayload,
  ) {
    const allowInactive =
      includeInactive === 'true' && user.role === UserRole.ADMIN;
    return this.masterDataService.findOffenses(allowInactive);
  }

  @Post('offenses')
  @RequirePermissions(Permission.MASTER_DATA_MANAGE)
  @ApiOperation({ summary: 'เพิ่มฐานความผิดและอัตราค่าปรับใหม่ (เฉพาะ ADMIN)' })
  createOffense(
    @Body() dto: CreateOffenseDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.masterDataService.createOffense(dto, user, req.ip);
  }

  @Patch('offenses/:id')
  @RequirePermissions(Permission.MASTER_DATA_MANAGE)
  @ApiOperation({ summary: 'แก้ไขฐานความผิดและอัตราค่าปรับ (เฉพาะ ADMIN)' })
  updateOffense(
    @Param('id') id: string,
    @Body() dto: UpdateOffenseDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.masterDataService.updateOffense(id, dto, user, req.ip);
  }

  @Delete('offenses/:id')
  @RequirePermissions(Permission.MASTER_DATA_MANAGE)
  @ApiOperation({ summary: 'ลบฐานความผิด (เฉพาะ ADMIN และยังไม่ถูกใช้ในสำนวน)' })
  deleteOffense(
    @Param('id') id: string,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.masterDataService.deleteOffense(id, user, req.ip);
  }
}
