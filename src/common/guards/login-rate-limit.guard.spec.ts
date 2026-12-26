import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { LoginRateLimitGuard } from './login-rate-limit.guard';

function mockContext(ip: string, officerCode: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        ip,
        body: { officerCode },
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('LoginRateLimitGuard', () => {
  it('allows attempts within limit and blocks excess attempts with 429', () => {
    const prevMax = process.env.LOGIN_RATE_MAX_ATTEMPTS;
    process.env.LOGIN_RATE_MAX_ATTEMPTS = '3';
    try {
      const guard = new LoginRateLimitGuard();
      const ctx = mockContext('10.0.0.1', 'POL-1001');

      expect(guard.canActivate(ctx)).toBe(true);
      expect(guard.canActivate(ctx)).toBe(true);
      expect(guard.canActivate(ctx)).toBe(true);

      let caught: unknown;
      try {
        guard.canActivate(ctx);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(HttpException);
      expect((caught as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );

      // Different IP bucket remains unaffected
      expect(guard.canActivate(mockContext('10.0.0.2', 'POL-2001'))).toBe(true);

      // Same IP trying different officer codes (password spraying — BUG-012) MUST be blocked with 429
      let sprayCaught: unknown;
      try {
        guard.canActivate(mockContext('10.0.0.1', 'SPRAY-9999'));
      } catch (err) {
        sprayCaught = err;
      }
      expect(sprayCaught).toBeInstanceOf(HttpException);
      expect((sprayCaught as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    } finally {
      if (prevMax === undefined) {
        delete process.env.LOGIN_RATE_MAX_ATTEMPTS;
      } else {
        process.env.LOGIN_RATE_MAX_ATTEMPTS = prevMax;
      }
    }
  });
});
