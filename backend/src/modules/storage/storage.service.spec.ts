import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { AppConfig } from '../../config/env';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_AVATAR_BYTES,
  StorageService,
} from './storage.service';

describe('StorageService helpers', () => {
  it('builds namespaced object keys and strips unsafe filename characters', () => {
    const key = StorageService.buildObjectKey('course-1', 'lesson-2', '../../My File (final).pdf');
    expect(key).toMatch(/^courses\/course-1\/lessons\/lesson-2\/[0-9a-f-]{36}-\.\._\.\._My_File__final_\.pdf$/);
  });

  it('builds avatar keys under the user prefix', () => {
    const key = StorageService.buildAvatarKey('user-9', 'pic.png');
    expect(key).toMatch(/^avatars\/user-9\/[0-9a-f-]{36}-pic\.png$/);
  });

  it('maps mime types to attachment types', () => {
    expect(StorageService.fileTypeFor('application/pdf')).toBe('PDF');
    expect(StorageService.fileTypeFor('image/png')).toBe('IMAGE');
    expect(StorageService.fileTypeFor('audio/mpeg')).toBe('AUDIO');
    expect(StorageService.fileTypeFor('video/mp4')).toBe('VIDEO');
    expect(StorageService.fileTypeFor('application/zip')).toBe('ARCHIVE');
    expect(StorageService.fileTypeFor('application/msword')).toBe('DOC');
    expect(StorageService.fileTypeFor(undefined)).toBe('PDF');
  });
});

describe('StorageService upload validation', () => {
  const configuredConfig = new AppConfig({
    R2_ENDPOINT: 'http://127.0.0.1:9',
    R2_ACCESS_KEY_ID: 'test-key',
    R2_SECRET_ACCESS_KEY: 'test-secret',
    R2_BUCKET_NAME: 'test-bucket',
    R2_REGION: 'us-east-1',
  });

  it('rejects disallowed MIME types and oversized files in presignedPut', async () => {
    const service = new StorageService(configuredConfig);

    await expect(
      service.presignedPut('avatars/u1/bad.svg', {
        contentType: 'image/svg+xml',
        contentLength: 1024,
        maxSizeBytes: MAX_AVATAR_BYTES,
        allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.presignedPut('courses/c1/lessons/l1/bad.html', {
        contentType: 'text/html; charset=utf-8',
        contentLength: 512,
        allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.presignedPut('avatars/u1/huge.png', {
        contentType: 'image/png',
        contentLength: MAX_AVATAR_BYTES + 1,
        maxSizeBytes: MAX_AVATAR_BYTES,
        allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.presignedPut('avatars/u1/zero.png', {
        contentType: 'image/png',
        contentLength: 0,
        maxSizeBytes: MAX_AVATAR_BYTES,
        allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('signs ContentLength and returns presigned URL for valid uploads', async () => {
    const service = new StorageService(configuredConfig);
    const url = await service.presignedPut('courses/c1/lessons/l1/doc.pdf', {
      contentType: 'application/pdf',
      contentLength: 2048,
      allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
    });
    expect(url).toContain('courses/c1/lessons/l1/doc.pdf');
    expect(url).toContain('content-length');
  });

  it('throws ServiceUnavailableException when storage is unconfigured', async () => {
    const service = new StorageService(new AppConfig({}));
    await expect(service.presignedPut('courses/c1/lessons/l1/doc.pdf')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('returns null from verifyUploadedObject when storage is unconfigured', async () => {
    const service = new StorageService(new AppConfig({}));
    await expect(service.verifyUploadedObject('courses/c1/lessons/l1/doc.pdf')).resolves.toBeNull();
  });

  it('verifies uploaded objects via HeadObjectCommand and enforces size and MIME limits', async () => {
    const service = new StorageService(configuredConfig);
    const sendMock = jest.spyOn(S3Client.prototype, 'send');

    try {
      sendMock.mockResolvedValueOnce({ ContentLength: 1024, ContentType: 'application/pdf' } as never);
      const ok = await service.verifyUploadedObject('courses/c1/lessons/l1/doc.pdf', {
        maxSizeBytes: 5000,
        allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
      });
      expect(sendMock).toHaveBeenCalledWith(expect.any(HeadObjectCommand));
      expect(ok).toEqual({ contentLength: 1024, contentType: 'application/pdf' });

      sendMock.mockRejectedValueOnce({ name: 'NotFound', $metadata: { httpStatusCode: 404 } } as never);
      await expect(
        service.verifyUploadedObject('courses/c1/lessons/l1/missing.pdf', {
          maxSizeBytes: 5000,
          allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
        }),
      ).rejects.toThrow(BadRequestException);

      sendMock.mockResolvedValueOnce({ ContentLength: 99999, ContentType: 'application/pdf' } as never);
      await expect(
        service.verifyUploadedObject('courses/c1/lessons/l1/too-big.pdf', {
          maxSizeBytes: 5000,
          allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
        }),
      ).rejects.toThrow(BadRequestException);

      sendMock.mockResolvedValueOnce({ ContentLength: 100, ContentType: 'text/html' } as never);
      await expect(
        service.verifyUploadedObject('courses/c1/lessons/l1/evil.html', {
          maxSizeBytes: 5000,
          allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
        }),
      ).rejects.toThrow(BadRequestException);
    } finally {
      sendMock.mockRestore();
    }
  });
});
