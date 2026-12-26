import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthUserPayload } from '../../common/constants/domain.constants';
import { getJwtSecret } from '../../common/config/env.validation';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(),
    });
  }

  async validate(
    payload: AuthUserPayload & { scope?: string },
  ): Promise<AuthUserPayload> {
    if (!payload?.sub || payload.scope === 'CITIZEN_CASE') {
      throw new UnauthorizedException(
        'โทเค็นไม่ถูกต้องสำหรับการใช้งานฝั่งเจ้าหน้าที่',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { station: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('บัญชีผู้ใช้งานถูกระงับหรือไม่พบในระบบ');
    }

    if (
      payload.tokenVersion !== undefined &&
      user.tokenVersion !== payload.tokenVersion
    ) {
      throw new UnauthorizedException(
        'เซสชันนี้ถูกเพิกถอนแล้ว กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
      );
    }

    return {
      sub: user.id,
      officerCode: user.officerCode,
      fullName: user.fullName,
      rank: user.rank,
      role: user.role as AuthUserPayload['role'],
      stationId: user.stationId,
      stationName: user.station.name,
      tokenVersion: user.tokenVersion,
    };
  }
}
