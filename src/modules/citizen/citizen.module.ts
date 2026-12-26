import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CitizenController } from './citizen.controller';
import { CitizenService } from './citizen.service';
import { getJwtSecret } from '../../common/config/env.validation';
import { LoginRateLimitGuard } from '../../common/guards/login-rate-limit.guard';

@Module({
  imports: [
    JwtModule.register({
      secret: getJwtSecret(),
      signOptions: { expiresIn: '30m' },
    }),
  ],
  controllers: [CitizenController],
  providers: [CitizenService, LoginRateLimitGuard],
})
export class CitizenModule {}
