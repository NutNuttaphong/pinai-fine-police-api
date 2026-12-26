const DEV_JWT_SECRET =
  'pinai-fine-police-dev-jwt-secret-change-in-production-32chars';
const DEV_PII_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export function validateSecurityEnv(env: NodeJS.ProcessEnv = process.env): void {
  const isProd = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET?.trim();
  const piiKey = env.PII_ENCRYPTION_KEY?.trim();

  if (isProd) {
    if (!jwtSecret || jwtSecret === DEV_JWT_SECRET || jwtSecret.length < 32) {
      throw new Error(
        'FATAL: JWT_SECRET must be set to a unique secret of at least 32 characters in production.',
      );
    }

    if (!piiKey || piiKey === DEV_PII_KEY || !/^[0-9a-fA-F]{64}$/.test(piiKey)) {
      throw new Error(
        'FATAL: PII_ENCRYPTION_KEY must be set to a unique 64-character hex key in production.',
      );
    }
  }
}

export function getJwtSecret(): string {
  validateSecurityEnv();
  return process.env.JWT_SECRET?.trim() || DEV_JWT_SECRET;
}

export function getPiiEncryptionKeyHex(): string {
  validateSecurityEnv();
  return process.env.PII_ENCRYPTION_KEY?.trim() || DEV_PII_KEY;
}
