import {
  decryptPii,
  encryptPii,
  maskNationalId,
} from './pii-crypto.util';

describe('PII Crypto Utility (PDPA)', () => {
  it('masks 13-digit Thai national IDs consistently', () => {
    expect(maskNationalId('1100701234567')).toBe('1-xxxx-xxxxx-56-7');
    expect(maskNationalId('invalid')).toBe('***-****-***');
  });

  it('encrypts and decrypts national ID with AES-256-GCM cleanly', () => {
    const original = '1100701234567';
    const encrypted = encryptPii(original);
    expect(encrypted).not.toContain(original);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptPii(encrypted)).toBe(original);
  });
});
