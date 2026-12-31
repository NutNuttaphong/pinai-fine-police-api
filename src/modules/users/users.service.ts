import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AuthUserPayload,
  UserRole,
} from '../../common/constants/domain.constants';
import { CreateUserDto, QueryUsersDto, UpdateUserDto } from './dto/user.dto';

const USER_PUBLIC_SELECT = {
  id: true,
  officerCode: true,
  rank: true,
  fullName: true,
  role: true,
  isActive: true,
  station: {
    select: { id: true, code: true, name: true, province: true },
  },
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  findAll(currentUser: AuthUserPayload, query: QueryUsersDto = {}) {
    const where: Record<string, unknown> = {};

    if (currentUser.role !== UserRole.ADMIN) {
      where.stationId = currentUser.stationId;
    } else if (query.stationId) {
      where.stationId = query.stationId;
    }

    if (query.role) {
      where.role = query.role;
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { officerCode: { contains: term } },
        { fullName: { contains: term } },
        { rank: { contains: term } },
      ];
    }

    return this.prisma.user.findMany({
      where,
      orderBy: [{ station: { code: 'asc' } }, { officerCode: 'asc' }],
      select: USER_PUBLIC_SELECT,
    });
  }

  findStations(currentUser: AuthUserPayload) {
    const where =
      currentUser.role === UserRole.ADMIN
        ? {}
        : { id: currentUser.stationId };

    return this.prisma.policeStation.findMany({
      where,
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        province: true,
      },
    });
  }

  async create(
    dto: CreateUserDto,
    actor: AuthUserPayload,
    ipAddress?: string,
  ) {
    const normalizedCode = dto.officerCode.trim().toUpperCase();

    const [existingUser, station] = await Promise.all([
      this.prisma.user.findUnique({ where: { officerCode: normalizedCode } }),
      this.prisma.policeStation.findUnique({ where: { id: dto.stationId } }),
    ]);

    if (existingUser) {
      throw new ConflictException(
        `รหัสเจ้าหน้าที่ "${normalizedCode}" มีอยู่ในระบบแล้ว`,
      );
    }

    if (!station) {
      throw new BadRequestException('ไม่พบสถานีตำรวจที่ระบุ');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const created = await this.prisma.user.create({
      data: {
        officerCode: normalizedCode,
        passwordHash,
        rank: dto.rank.trim(),
        fullName: dto.fullName.trim(),
        role: dto.role,
        stationId: dto.stationId,
        isActive: dto.isActive ?? true,
      },
      select: USER_PUBLIC_SELECT,
    });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'USER_CREATED',
      after: {
        userId: created.id,
        officerCode: created.officerCode,
        role: created.role,
        stationId: dto.stationId,
      },
      ipAddress,
    });

    return created;
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    actor: AuthUserPayload,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        officerCode: true,
        rank: true,
        fullName: true,
        role: true,
        stationId: true,
        isActive: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('ไม่พบข้อมูลเจ้าหน้าที่ที่ระบุ');
    }

    if (id === actor.sub) {
      if (dto.isActive === false) {
        throw new BadRequestException(
          'ไม่สามารถระงับสิทธิ์บัญชีผู้ดูแลระบบของตนเองได้',
        );
      }
      if (dto.role && dto.role !== UserRole.ADMIN) {
        throw new BadRequestException(
          'ไม่สามารถลดระดับสิทธิ์บัญชีผู้ดูแลระบบของตนเองได้',
        );
      }
    }

    if (dto.stationId && dto.stationId !== existing.stationId) {
      const station = await this.prisma.policeStation.findUnique({
        where: { id: dto.stationId },
      });
      if (!station) {
        throw new BadRequestException('ไม่พบสถานีตำรวจที่ระบุ');
      }
    }

    const data: Record<string, unknown> = {};
    if (dto.rank !== undefined) data.rank = dto.rank.trim();
    if (dto.fullName !== undefined) data.fullName = dto.fullName.trim();
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.stationId !== undefined) data.stationId = dto.stationId;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.password) {
      data.passwordHash = await bcrypt.hash(dto.password, 10);
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data,
      select: USER_PUBLIC_SELECT,
    });

    const roleChanged = dto.role !== undefined && dto.role !== existing.role;
    const stationChanged =
      dto.stationId !== undefined && dto.stationId !== existing.stationId;

    if (dto.isActive === false || dto.password || roleChanged || stationChanged) {
      await this.prisma.$transaction([
        this.prisma.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
        this.prisma.user.update({
          where: { id },
          data: { tokenVersion: { increment: 1 } },
        }),
      ]);
    }

    await this.auditService.record({
      actorId: actor.sub,
      action: 'USER_UPDATED',
      before: existing,
      after: {
        id: updated.id,
        officerCode: updated.officerCode,
        rank: updated.rank,
        fullName: updated.fullName,
        role: updated.role,
        stationId: updated.station.id,
        isActive: updated.isActive,
        passwordReset: Boolean(dto.password),
      },
      ipAddress,
    });

    return updated;
  }

  async remove(id: string, actor: AuthUserPayload, ipAddress?: string) {
    if (id === actor.sub) {
      throw new BadRequestException('ไม่สามารถลบบัญชีผู้ใช้งานของตนเองได้');
    }

    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            cases: true,
            documents: true,
            evidences: true,
            payments: true,
            approvals: true,
            auditLogs: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('ไม่พบข้อมูลเจ้าหน้าที่ที่ระบุ');
    }

    const linkedRecords =
      existing._count.cases +
      existing._count.documents +
      existing._count.evidences +
      existing._count.payments +
      existing._count.approvals +
      existing._count.auditLogs;

    if (linkedRecords > 0) {
      throw new ConflictException(
        'ไม่สามารถลบบัญชีที่มีประวัติการดำเนินสำนวนหรือ Audit Log ได้ กรุณาใช้การระงับสิทธิ์การใช้งานแทน',
      );
    }

    await this.prisma.user.delete({ where: { id } });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'USER_DELETED',
      before: {
        id: existing.id,
        officerCode: existing.officerCode,
        fullName: existing.fullName,
        role: existing.role,
      },
      ipAddress,
    });

    return { deleted: true, id };
  }
}
