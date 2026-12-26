import {
  LocalEvidenceStorageAdapter,
  signS3Request,
} from './storage.adapter';

describe('StorageAdapter (Local & S3 SigV4)', () => {
  it('saves, reads stream, and deletes files cleanly with LocalEvidenceStorageAdapter', async () => {
    const adapter = new LocalEvidenceStorageAdapter();
    expect(adapter.driverName).toBe('local');

    const payload = Buffer.from('pinai-evidence-test-bytes');
    const savedName = await adapter.save(payload, 'png', 'image/png');
    expect(savedName).toMatch(/\.png$/);

    const stream = await adapter.readStream(savedName);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    expect(Buffer.concat(chunks).toString('utf8')).toBe(
      'pinai-evidence-test-bytes',
    );

    await adapter.delete(savedName);
    await expect(adapter.readStream(savedName)).rejects.toThrow();
  });

  it('produces deterministic AWS4-HMAC-SHA256 signature headers for S3/MinIO', () => {
    const url = new URL('http://minio:9000/pinai-evidence/evidence/test.jpg');
    const headers = signS3Request({
      method: 'PUT',
      url,
      region: 'ap-southeast-1',
      accessKeyId: 'MINIO_ACCESS_KEY',
      secretAccessKey: 'MINIO_SECRET_KEY',
      payloadHash:
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      contentType: 'image/jpeg',
      now: new Date('2026-12-14T10:00:00.000Z'),
    });

    expect(headers['x-amz-date']).toBe('20261214T100000Z');
    expect(headers['content-type']).toBe('image/jpeg');
    expect(headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=MINIO_ACCESS_KEY\/20261214\/ap-southeast-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/,
    );
  });
});
