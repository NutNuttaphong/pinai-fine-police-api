import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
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

@Injectable()
export class MasterDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  // --- Police Stations ---
  findStations(user: AuthUserPayload) {
    const where =
      user.role === UserRole.ADMIN ? {} : { id: user.stationId };
    return this.prisma.policeStation.findMany({
      where,
      orderBy: { code: 'asc' },
      include: {
        _count: { select: { users: true, cases: true } },
      },
    });
  }

  async createStation(
    dto: CreateStationDto,
    actor: AuthUserPayload,
    ipAddress?: string,
  ) {
    const code = dto.code.trim().toUpperCase();
    const exists = await this.prisma.policeStation.findUnique({
      where: { code },
    });
    if (exists) {
      throw new ConflictException(`รหัสสถานีตำรวจ "${code}" มีอยู่ในระบบแล้ว`);
    }

    const created = await this.prisma.policeStation.create({
      data: {
        code,
        name: dto.name.trim(),
        province: dto.province.trim(),
      },
      include: {
        _count: { select: { users: true, cases: true } },
      },
    });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'STATION_CREATED',
      after: { id: created.id, code: created.code, name: created.name },
      ipAddress,
    });

    return created;
  }

  async updateStation(
    id: string,
    dto: UpdateStationDto,
    actor: AuthUserPayload,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.policeStation.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('ไม่พบสถานีตำรวจที่ระบุ');
    }

    const updated = await this.prisma.policeStation.update({
      where: { id },
      data: {
        name: dto.name !== undefined ? dto.name.trim() : existing.name,
        province:
          dto.province !== undefined ? dto.province.trim() : existing.province,
      },
      include: {
        _count: { select: { users: true, cases: true } },
      },
    });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'STATION_UPDATED',
      before: { name: existing.name, province: existing.province },
      after: { name: updated.name, province: updated.province },
      ipAddress,
    });

    return updated;
  }

  async deleteStation(id: string, actor: AuthUserPayload, ipAddress?: string) {
    const existing = await this.prisma.policeStation.findUnique({
      where: { id },
      include: { _count: { select: { users: true, cases: true } } },
    });
    if (!existing) {
      throw new NotFoundException('ไม่พบสถานีตำรวจที่ระบุ');
    }
    if (existing._count.users > 0 || existing._count.cases > 0) {
      throw new ConflictException(
        'ไม่สามารถลบสถานีตำรวจที่มีบัญชีเจ้าหน้าที่หรือสำนวนพินัยผูกอยู่ได้',
      );
    }

    await this.prisma.policeStation.delete({ where: { id } });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'STATION_DELETED',
      before: { id: existing.id, code: existing.code, name: existing.name },
      ipAddress,
    });

    return { deleted: true, id };
  }

  // --- Offense Catalog ---
  findOffenses(includeInactive = false) {
    return this.prisma.offenseCatalog.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { code: 'asc' },
    });
  }

  async createOffense(
    dto: CreateOffenseDto,
    actor: AuthUserPayload,
    ipAddress?: string,
  ) {
    const code = dto.code.trim().toUpperCase();
    const exists = await this.prisma.offenseCatalog.findUnique({
      where: { code },
    });
    if (exists) {
      throw new ConflictException(`รหัสฐานความผิด "${code}" มีอยู่ในระบบแล้ว`);
    }

    const created = await this.prisma.offenseCatalog.create({
      data: {
        code,
        title: dto.title.trim(),
        lawSection: dto.lawSection.trim(),
        defaultFine: dto.defaultFine,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'OFFENSE_CATALOG_CREATED',
      after: {
        code: created.code,
        title: created.title,
        defaultFine: created.defaultFine,
      },
      ipAddress,
    });

    return created;
  }

  async updateOffense(
    id: string,
    dto: UpdateOffenseDto,
    actor: AuthUserPayload,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.offenseCatalog.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('ไม่พบฐานความผิดที่ระบุ');
    }

    const updated = await this.prisma.offenseCatalog.update({
      where: { id },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : existing.title,
        lawSection:
          dto.lawSection !== undefined
            ? dto.lawSection.trim()
            : existing.lawSection,
        defaultFine:
          dto.defaultFine !== undefined
            ? dto.defaultFine
            : existing.defaultFine,
        isActive:
          dto.isActive !== undefined ? dto.isActive : existing.isActive,
      },
    });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'OFFENSE_CATALOG_UPDATED',
      before: {
        code: existing.code,
        defaultFine: existing.defaultFine,
        isActive: existing.isActive,
      },
      after: {
        code: updated.code,
        defaultFine: updated.defaultFine,
        isActive: updated.isActive,
      },
      ipAddress,
    });

    return updated;
  }

  async deleteOffense(id: string, actor: AuthUserPayload, ipAddress?: string) {
    const existing = await this.prisma.offenseCatalog.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('ไม่พบฐานความผิดที่ระบุ');
    }

    const usedCount = await this.prisma.fineCase.count({
      where: { offenseCode: existing.code },
    });
    if (usedCount > 0) {
      throw new ConflictException(
        'ไม่สามารถลบฐานความผิดที่ถูกอ้างอิงในสำนวนแล้วได้ กรุณาปิดการใช้งานแทน',
      );
    }

    await this.prisma.offenseCatalog.delete({ where: { id } });

    await this.auditService.record({
      actorId: actor.sub,
      action: 'OFFENSE_CATALOG_DELETED',
      before: { id: existing.id, code: existing.code, title: existing.title },
      ipAddress,
    });

    return { deleted: true, id };
  }
}
