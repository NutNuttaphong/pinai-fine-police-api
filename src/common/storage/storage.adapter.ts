import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import { Readable } from 'stream';
import { resolveEvidenceFilePath } from '../utils/image-upload.util';

export type StorageDriverName = 'local' | 's3';

export interface EvidenceStorageAdapter {
  readonly driverName: StorageDriverName;
  save(buffer: Buffer, ext: string, mimeType: string): Promise<string>;
  readStream(fileName: string): Promise<Readable>;
  delete(fileName: string): Promise<void>;
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

export function signS3Request(params: {
  method: 'GET' | 'PUT' | 'DELETE';
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const canonicalHeadersList: Array<[string, string]> = [
    ['host', params.url.host],
    ['x-amz-content-sha256', params.payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (params.contentType) {
    canonicalHeadersList.push(['content-type', params.contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList
    .map(([k, v]) => `${k}:${v.trim()}\n`)
    .join('');
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(';');

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    params.url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');

  const headers: Record<string, string> = {
    'x-amz-date': amzDate,
    'x-amz-content-sha256': params.payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (params.contentType) {
    headers['content-type'] = params.contentType;
  }
  return headers;
}

export class LocalEvidenceStorageAdapter implements EvidenceStorageAdapter {
  readonly driverName: StorageDriverName = 'local';

  async save(buffer: Buffer, ext: string, _mimeType?: string): Promise<string> {
    void _mimeType;
    const fileName = `${crypto.randomUUID()}.${ext}`;
    const fullPath = resolveEvidenceFilePath(fileName);
    await fsPromises.mkdir(path.dirname(fullPath), { recursive: true });
    await fsPromises.writeFile(fullPath, buffer);
    return fileName;
  }

  async readStream(fileName: string): Promise<Readable> {
    const fullPath = resolveEvidenceFilePath(fileName);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('ไม่พบไฟล์รูปภาพในระบบจัดเก็บ');
    }
    return fs.createReadStream(fullPath);
  }

  async delete(fileName: string): Promise<void> {
    const fullPath = resolveEvidenceFilePath(fileName);
    await fsPromises.unlink(fullPath).catch(() => {});
  }
}

export class S3EvidenceStorageAdapter implements EvidenceStorageAdapter {
  readonly driverName: StorageDriverName = 's3';

  constructor(private readonly config: S3Config) {}

  private objectUrl(fileName: string): URL {
    const safeKey = path.basename(fileName);
    const base = this.config.endpoint.replace(/\/+$/, '');
    return new URL(`${base}/${this.config.bucket}/evidence/${safeKey}`);
  }

  async save(buffer: Buffer, ext: string, mimeType: string): Promise<string> {
    const fileName = `${crypto.randomUUID()}.${ext}`;
    const url = this.objectUrl(fileName);
    const headers = signS3Request({
      method: 'PUT',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(buffer),
      contentType: mimeType,
    });

    const response = await fetch(url.toString(), {
      method: 'PUT',
      headers,
      body: new Uint8Array(buffer),
    });
    if (!response.ok) {
      throw new InternalServerErrorException(
        `ไม่สามารถอัปโหลดไฟล์ไปยัง Object Storage (HTTP ${response.status})`,
      );
    }
    return fileName;
  }

  async readStream(fileName: string): Promise<Readable> {
    const url = this.objectUrl(fileName);
    const headers = signS3Request({
      method: 'GET',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(''),
    });

    const response = await fetch(url.toString(), { method: 'GET', headers });
    if (response.status === 404) {
      throw new NotFoundException('ไม่พบไฟล์รูปภาพใน Object Storage');
    }
    if (!response.ok) {
      throw new InternalServerErrorException(
        `ไม่สามารถดึงไฟล์จาก Object Storage (HTTP ${response.status})`,
      );
    }
    const arrayBuffer = await response.arrayBuffer();
    return Readable.from(Buffer.from(arrayBuffer));
  }

  async delete(fileName: string): Promise<void> {
    const url = this.objectUrl(fileName);
    const headers = signS3Request({
      method: 'DELETE',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(''),
    });
    await fetch(url.toString(), { method: 'DELETE', headers }).catch(() => {});
  }
}

@Injectable()
export class EvidenceStorageService implements EvidenceStorageAdapter {
  private readonly adapter: EvidenceStorageAdapter;
  readonly driverName: StorageDriverName;

  constructor() {
    const driver = (process.env.STORAGE_DRIVER || 'local').toLowerCase();
    if (driver === 's3') {
      const endpoint = process.env.S3_ENDPOINT?.trim();
      const bucket = process.env.S3_BUCKET?.trim();
      const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
      const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();
      if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
        throw new Error(
          'STORAGE_DRIVER=s3 requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY',
        );
      }
      this.adapter = new S3EvidenceStorageAdapter({
        endpoint,
        bucket,
        region: process.env.S3_REGION?.trim() || 'ap-southeast-1',
        accessKeyId,
        secretAccessKey,
      });
    } else {
      this.adapter = new LocalEvidenceStorageAdapter();
    }
    this.driverName = this.adapter.driverName;
  }

  save(buffer: Buffer, ext: string, mimeType: string): Promise<string> {
    return this.adapter.save(buffer, ext, mimeType);
  }

  readStream(fileName: string): Promise<Readable> {
    return this.adapter.readStream(fileName);
  }

  delete(fileName: string): Promise<void> {
    return this.adapter.delete(fileName);
  }
}
