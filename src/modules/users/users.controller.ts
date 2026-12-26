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
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../../common/constants/permissions.constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUserPayload } from '../../common/constants/domain.constants';
import { CreateUserDto, QueryUsersDto, UpdateUserDto } from './dto/user.dto';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions(Permission.USER_VIEW)
  @ApiOperation({ summary: 'ดูรายชื่อเจ้าหน้าที่ในสถานีหรือทั้งหมด' })
  findAll(
    @CurrentUser() user: AuthUserPayload,
    @Query() query: QueryUsersDto,
  ) {
    return this.usersService.findAll(user, query);
  }

  @Get('stations')
  @RequirePermissions(Permission.USER_VIEW)
  @ApiOperation({ summary: 'ดูรายชื่อสถานีตำรวจที่รับผิดชอบ' })
  findStations(@CurrentUser() user: AuthUserPayload) {
    return this.usersService.findStations(user);
  }

  @Post()
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({
    summary: 'เพิ่มบัญชีเจ้าหน้าที่ใหม่ภายในสถานีตำรวจ (เฉพาะผู้ดูแลระบบส่วนกลาง)',
  })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.usersService.create(dto, user, req.ip);
  }

  @Patch(':id')
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({
    summary: 'แก้ไขข้อมูล สิทธิ์ สถานี หรือสถานะของเจ้าหน้าที่ (เฉพาะผู้ดูแลระบบส่วนกลาง)',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.usersService.update(id, dto, user, req.ip);
  }

  @Delete(':id')
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({
    summary: 'ลบบัญชีเจ้าหน้าที่ (เฉพาะผู้ดูแลระบบส่วนกลาง และไม่มีประวัติสำนวนผูกอยู่)',
  })
  remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthUserPayload,
    @Req() req: Request,
  ) {
    return this.usersService.remove(id, user, req.ip);
  }
}
