import { validateSecurityEnv } from './env.validation';

describe('Security Env Validation (Fail-Fast in Production)', () => {
  it('allows default dev secrets in non-production environments', () => {
    expect(() =>
      validateSecurityEnv({ NODE_ENV: 'development' }),
    ).not.toThrow();
  });

  it('rejects missing or default JWT_SECRET in production', () => {
    expect(() =>
      validateSecurityEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'short',
        PII_ENCRYPTION_KEY: 'a'.repeat(64),
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('rejects invalid or default PII_ENCRYPTION_KEY in production', () => {
    expect(() =>
      validateSecurityEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-unique-production-jwt-secret-key-9999',
        PII_ENCRYPTION_KEY: 'not-64-hex',
      }),
    ).toThrow(/PII_ENCRYPTION_KEY/);
  });

  it('passes when valid strong production secrets are provided', () => {
    expect(() =>
      validateSecurityEnv({
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-unique-production-jwt-secret-key-9999',
        PII_ENCRYPTION_KEY:
          'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
      }),
    ).not.toThrow();
  });
});
