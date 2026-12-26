import { BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface UploadedImageFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGES_PER_REQUEST = 5;
export const MAX_IMAGES_PER_CASE = 10;

const EVIDENCE_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'evidence');

export function detectValidImageType(
  buffer: Buffer,
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; ext: string } | null {
  if (!buffer || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  return null;
}

export function validateEvidenceImage(file: UploadedImageFile): {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: string;
  safeOriginalName: string;
} {
  if (!file || !file.buffer || file.size === 0) {
    throw new BadRequestException('ไฟล์รูปภาพไม่ถูกต้องหรือไฟล์ว่าง');
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new BadRequestException('ขนาดไฟล์รูปภาพต้องไม่เกิน 5 MB ต่อรูป');
  }

  const detected = detectValidImageType(file.buffer);
  if (!detected) {
    throw new BadRequestException(
      'รองรับเฉพาะไฟล์รูปภาพ JPEG, PNG หรือ WebP ที่ถูกต้องเท่านั้น',
    );
  }

  const safeOriginalName = path
    .basename(file.originalname || `evidence.${detected.ext}`)
    .slice(0, 180);

  return {
    mimeType: detected.mimeType,
    ext: detected.ext,
    safeOriginalName,
  };
}

export function resolveEvidenceFilePath(fileName: string): string {
  const safeName = path.basename(fileName);
  return path.join(EVIDENCE_UPLOAD_DIR, safeName);
}

export async function saveEvidenceFile(
  buffer: Buffer,
  ext: string,
): Promise<string> {
  await fs.mkdir(EVIDENCE_UPLOAD_DIR, { recursive: true });
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const fullPath = resolveEvidenceFilePath(fileName);
  await fs.writeFile(fullPath, buffer);
  return fileName;
}

export async function deleteEvidenceFile(fileName: string): Promise<void> {
  const fullPath = resolveEvidenceFilePath(fileName);
  await fs.unlink(fullPath).catch(() => {});
}
