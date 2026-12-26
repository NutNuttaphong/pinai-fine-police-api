import { BadRequestException } from '@nestjs/common';
import {
  detectValidImageType,
  MAX_IMAGE_SIZE_BYTES,
  validateEvidenceImage,
} from './image-upload.util';

describe('Image Upload Utility (Security & Magic Bytes)', () => {
  const validPngBuffer = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const validJpegBuffer = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]);

  it('detects valid PNG and JPEG magic bytes', () => {
    expect(detectValidImageType(validPngBuffer)).toEqual({
      mimeType: 'image/png',
      ext: 'png',
    });
    expect(detectValidImageType(validJpegBuffer)).toEqual({
      mimeType: 'image/jpeg',
      ext: 'jpg',
    });
  });

  it('rejects disguised HTML/script content even with .jpg filename', () => {
    const fakeBuffer = Buffer.from('<script>alert(1)</script>');
    expect(() =>
      validateEvidenceImage({
        originalname: '../../evil.jpg',
        mimetype: 'image/jpeg',
        size: fakeBuffer.length,
        buffer: fakeBuffer,
      }),
    ).toThrow(BadRequestException);
  });

  it('sanitizes path traversal filename and rejects oversized files', () => {
    const result = validateEvidenceImage({
      originalname: '../../nested/offense-photo.png',
      mimetype: 'image/png',
      size: validPngBuffer.length,
      buffer: validPngBuffer,
    });
    expect(result.safeOriginalName).toBe('offense-photo.png');

    expect(() =>
      validateEvidenceImage({
        originalname: 'huge.png',
        mimetype: 'image/png',
        size: MAX_IMAGE_SIZE_BYTES + 1,
        buffer: validPngBuffer,
      }),
    ).toThrow(BadRequestException);
  });
});
