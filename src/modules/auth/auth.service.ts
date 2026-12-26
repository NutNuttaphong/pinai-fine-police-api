import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUserPayload, UserRole } from '../../common/constants/domain.constants';
import { ROLE_PERMISSIONS } from '../../common/constants/permissions.constants';
import { AuditService } from '../audit/audit.service';
import { ChangePasswordDto } from './dto/change-password.dto';

export const REFRESH_COOKIE_NAME = 'pinai_refresh_token';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookieValue(
  cookieHeader: string | undefined,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const raw = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return undefined;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
  ) {}

  async login(
    officerCode: string,
    password: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { officerCode: officerCode.trim().toUpperCase() },
      include: { station: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('รหัสเจ้าหน้าที่หรือรหัสผ่านไม่ถูกต้อง');
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedException('รหัสเจ้าหน้าที่หรือรหัสผ่านไม่ถูกต้อง');
    }

    const payload: AuthUserPayload = {
      sub: user.id,
      officerCode: user.officerCode,
      fullName: user.fullName,
      rank: user.rank,
      role: user.role as UserRole,
      stationId: user.stationId,
      stationName: user.station.name,
      tokenVersion: user.tokenVersion,
    };

    const refreshToken = crypto.randomBytes(48).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: hashRefreshToken(refreshToken),
        userId: user.id,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        ipAddress,
        userAgent: userAgent?.slice(0, 250) || null,
      },
    });

    await this.auditService.record({
      actorId: user.id,
      action: 'AUTH_LOGIN',
      after: { officerCode: user.officerCode, role: user.role },
      ipAddress,
    });

    return {
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken,
      user: {
        id: user.id,
        officerCode: user.officerCode,
        fullName: user.fullName,
        rank: user.rank,
        role: user.role,
        permissions: ROLE_PERMISSIONS[user.role as UserRole] ?? [],
        stationId: user.stationId,
        stationName: user.station.name,
        province: user.station.province,
      },
    };
  }

  async refreshSession(
    rawToken: string | undefined,
    ipAddress?: string,
    userAgent?: string,
  ) {
    if (!rawToken) {
      throw new UnauthorizedException('ไม่พบ Refresh Token กรุณาเข้าสู่ระบบใหม่');
    }

    const tokenHash = hashRefreshToken(rawToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { station: true } } },
    });

    if (!existing) {
      throw new UnauthorizedException('Refresh Token ไม่ถูกต้องหรือหมดอายุ');
    }

    if (existing.revokedAt) {
      // Reuse detection: revoke all remaining tokens of this user
      await this.revokeAllForUser(existing.userId);
      await this.auditService.record({
        actorId: existing.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        after: { officerCode: existing.user.officerCode },
        ipAddress,
      });
      throw new UnauthorizedException(
        'ตรวจพบการใช้โทเค็นซ้ำ ระบบได้ยกเลิกเซสชันทั้งหมดเพื่อความปลอดภัย กรุณาเข้าสู่ระบบใหม่',
      );
    }

    if (existing.expiresAt.getTime() <= Date.now() || !existing.user.isActive) {
      await this.prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('เซสชันหมดอายุหรือบัญชีถูกระงับการใช้งาน');
    }

    const nextRefreshToken = crypto.randomBytes(48).toString('base64url');
    const now = new Date();
    const rotated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (claimed.count !== 1) {
        return false;
      }
      await tx.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(nextRefreshToken),
          userId: existing.userId,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
          ipAddress,
          userAgent: userAgent?.slice(0, 250) || null,
        },
      });
      return true;
    });

    if (!rotated) {
      await this.revokeAllForUser(existing.userId);
      await this.auditService.record({
        actorId: existing.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        after: { officerCode: existing.user.officerCode, concurrent: true },
        ipAddress,
      });
      throw new UnauthorizedException(
        'ตรวจพบการใช้โทเค็นซ้ำพร้อมกัน ระบบได้ยกเลิกเซสชันทั้งหมดเพื่อความปลอดภัย กรุณาเข้าสู่ระบบใหม่',
      );
    }

    const { user } = existing;
    const payload: AuthUserPayload = {
      sub: user.id,
      officerCode: user.officerCode,
      fullName: user.fullName,
      rank: user.rank,
      role: user.role as UserRole,
      stationId: user.stationId,
      stationName: user.station.name,
      tokenVersion: user.tokenVersion,
    };

    return {
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken: nextRefreshToken,
      user: {
        id: user.id,
        officerCode: user.officerCode,
        fullName: user.fullName,
        rank: user.rank,
        role: user.role,
        permissions: ROLE_PERMISSIONS[user.role as UserRole] ?? [],
        stationId: user.stationId,
        stationName: user.station.name,
        province: user.station.province,
      },
    };
  }

  async logout(
    rawToken: string | undefined,
    ipAddress?: string,
    authHeader?: string,
  ) {
    let targetUserId: string | null = null;

    if (rawToken) {
      const tokenHash = hashRefreshToken(rawToken);
      const existing = await this.prisma.refreshToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, revokedAt: true },
      });
      if (existing) {
        targetUserId = existing.userId;
        if (!existing.revokedAt) {
          await this.prisma.refreshToken.update({
            where: { id: existing.id },
            data: { revokedAt: new Date() },
          });
        }
      }
    }

    if (!targetUserId && authHeader?.startsWith('Bearer ')) {
      try {
        const verified = await this.jwtService.verifyAsync<AuthUserPayload>(
          authHeader.slice(7).trim(),
        );
        if (verified?.sub) {
          targetUserId = verified.sub;
        }
      } catch {
        // ignore invalid/expired bearer on logout
      }
    }

    if (targetUserId) {
      await this.prisma.user
        .update({
          where: { id: targetUserId },
          data: { tokenVersion: { increment: 1 } },
        })
        .catch(() => {});
      await this.auditService.record({
        actorId: targetUserId,
        action: 'AUTH_LOGOUT',
        ipAddress,
      });
    }

    return { loggedOut: true };
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      }),
    ]);
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { station: true },
    });

    if (!user) {
      throw new UnauthorizedException('ไม่พบข้อมูลผู้ใช้งาน');
    }

    return {
      id: user.id,
      officerCode: user.officerCode,
      fullName: user.fullName,
      rank: user.rank,
      role: user.role,
      permissions: ROLE_PERMISSIONS[user.role as UserRole] ?? [],
      stationId: user.stationId,
      stationName: user.station.name,
      province: user.station.province,
    };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    ipAddress?: string,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('ไม่พบข้อมูลผู้ใช้งาน');
    }

    const isCurrentValid = await bcrypt.compare(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!isCurrentValid) {
      throw new BadRequestException('รหัสผ่านปัจจุบันไม่ถูกต้อง');
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('รหัสผ่านใหม่ต้องแตกต่างจากรหัสผ่านปัจจุบัน');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
    await this.revokeAllForUser(userId);

    await this.auditService.record({
      actorId: userId,
      action: 'AUTH_PASSWORD_CHANGED',
      after: { officerCode: user.officerCode },
      ipAddress,
    });

    return { message: 'เปลี่ยนรหัสผ่านสำเร็จเรียบร้อยแล้ว' };
  }
}
