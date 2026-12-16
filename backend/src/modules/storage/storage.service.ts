import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  type HeadObjectCommandOutput,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { logger } from '../../lib/logger';
import { AppConfig, config as defaultConfig } from '../../config/env';

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const MAX_BANNER_BYTES = 2 * 1024 * 1024;
export const MAX_COURSE_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_QUIZ_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;
export const MAX_HOMEWORK_SUBMISSION_BYTES = 10 * 1024 * 1024;

export const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const ALLOWED_ATTACHMENT_MIME_TYPES: ReadonlySet<string> = new Set([
  ...ALLOWED_IMAGE_MIME_TYPES,
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/aac',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/x-7z-compressed',
]);

export interface PresignedPutOptions {
  expiresIn?: number;
  contentType?: string;
  contentLength?: number;
  maxSizeBytes?: number;
  allowedMimeTypes?: ReadonlySet<string>;
}

export interface VerifiedUploadMetadata {
  contentLength?: number;
  contentType?: string;
}

@Injectable()
export class StorageService {
  private client: S3Client | null = null;
  private presignClient: S3Client | null = null;

  constructor(private readonly config: AppConfig = defaultConfig) {}

  private getClient(): S3Client {
    if (!this.client) {
      this.client = new S3Client({
        region: this.config.env.R2_REGION, // S3-compatible stores want a concrete region; Cloudflare R2 sets R2_REGION=auto
        endpoint: this.config.env.R2_ENDPOINT,
        credentials: {
          accessKeyId: this.config.env.R2_ACCESS_KEY_ID!,
          secretAccessKey: this.config.env.R2_SECRET_ACCESS_KEY!,
        },
        forcePathStyle: true, // R2 and self-hosted S3 stores use https://endpoint/bucket path style
      });
    }
    return this.client;
  }

  /** Client for presigning: must use the endpoint the user's browser can reach, not just this process. */
  private getPresignClient(): S3Client {
    const presignEndpoint = this.config.env.R2_PRESIGN_ENDPOINT;
    if (!presignEndpoint) return this.getClient();
    if (!this.presignClient) {
      this.presignClient = new S3Client({
        region: this.config.env.R2_REGION,
        endpoint: presignEndpoint,
        credentials: {
          accessKeyId: this.config.env.R2_ACCESS_KEY_ID!,
          secretAccessKey: this.config.env.R2_SECRET_ACCESS_KEY!,
        },
        forcePathStyle: true,
      });
    }
    return this.presignClient;
  }

  static buildObjectKey(courseId: string, lessonId: string, fileName: string) {
    const safeName = fileName.replace(/[^\w.\-]/g, '_');
    return `courses/${courseId}/lessons/${lessonId}/${randomUUID()}-${safeName}`;
  }

  static buildAvatarKey(userId: string, fileName: string) {
    const safeName = fileName.replace(/[^\w.\-]/g, '_');
    return `avatars/${userId}/${randomUUID()}-${safeName}`;
  }

  static buildBannerKey(userId: string, fileName: string) {
    const safeName = fileName.replace(/[^\w.\-]/g, '_');
    return `banners/${userId}/${randomUUID()}-${safeName}`;
  }

  static buildCourseImageKey(courseId: string, fileName: string) {
    const safeName = fileName.replace(/[^\w.\-]/g, '_');
    return `courses/${courseId}/cover/${randomUUID()}-${safeName}`;
  }

  static buildQuizImageKey(courseId: string, fileName: string) {
    const safeName = fileName.replace(/[^\w.\-]/g, '_');
    return `courses/${courseId}/quiz/${randomUUID()}-${safeName}`;
  }

  static isVideoLink(url: string): boolean {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      return host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
    } catch {
      return false;
    }
  }

  static fileTypeFor(mimeType: string | undefined): 'PDF' | 'DOC' | 'AUDIO' | 'IMAGE' | 'ARCHIVE' | 'LINK' | 'VIDEO' {
    const m = mimeType ?? '';
    if (m.includes('pdf')) return 'PDF';
    if (m.startsWith('audio/')) return 'AUDIO';
    if (m.startsWith('image/')) return 'IMAGE';
    if (m.includes('zip') || m.includes('compressed')) return 'ARCHIVE';
    if (['doc', 'docx', 'ppt', 'pptx', 'msword'].some((x) => m.includes(x)))
      return 'DOC';
    if (m.startsWith('video/')) return 'VIDEO';
    return 'PDF';
  }

  static normalizeMimeType(mimeType: string): string {
    return mimeType.split(';')[0].trim().toLowerCase();
  }

  static validateUploadSpec(opts: {
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    maxSizeBytes?: number;
    allowedMimeTypes?: ReadonlySet<string>;
  }): string | undefined {
    const maxBytes = opts.maxSizeBytes ?? MAX_ATTACHMENT_BYTES;
    if (opts.fileSizeBytes !== undefined && opts.fileSizeBytes !== null) {
      if (!Number.isFinite(opts.fileSizeBytes) || opts.fileSizeBytes <= 0) {
        throw new BadRequestException('File size must be a positive integer');
      }
      if (opts.fileSizeBytes > maxBytes) {
        throw new BadRequestException(
          `File size exceeds maximum allowed limit of ${Math.round(maxBytes / (1024 * 1024))}MB`,
        );
      }
    }
    if (opts.mimeType !== undefined && opts.mimeType !== null) {
      const normalized = StorageService.normalizeMimeType(opts.mimeType);
      const allowlist = opts.allowedMimeTypes ?? ALLOWED_ATTACHMENT_MIME_TYPES;
      if (!normalized || !allowlist.has(normalized)) {
        throw new BadRequestException(`Unsupported file type: ${normalized || 'unknown'}`);
      }
      return normalized;
    }
    return undefined;
  }

  /** Endpoint embedded in presigned URLs — must be reachable from the user's browser, not just this process. */
  async presignedPut(
    objectKey: string,
    optionsOrExpiresIn: number | PresignedPutOptions = 900,
  ): Promise<string> {
    const opts: PresignedPutOptions =
      typeof optionsOrExpiresIn === 'number'
        ? { expiresIn: optionsOrExpiresIn }
        : optionsOrExpiresIn;
    const expiresIn = opts.expiresIn ?? 900;
    const normalizedContentType = StorageService.validateUploadSpec({
      mimeType: opts.contentType,
      fileSizeBytes: opts.contentLength,
      maxSizeBytes: opts.maxSizeBytes,
      allowedMimeTypes: opts.allowedMimeTypes,
    });

    this.assertConfigured();
    const cmd = new PutObjectCommand({
      Bucket: this.config.env.R2_BUCKET_NAME,
      Key: objectKey,
      ...(normalizedContentType ? { ContentType: normalizedContentType } : {}),
      ...(opts.contentLength !== undefined ? { ContentLength: opts.contentLength } : {}),
    });
    return getSignedUrl(this.getPresignClient(), cmd, { expiresIn });
  }

  async presignedGet(objectKey: string, downloadName?: string): Promise<string> {
    this.assertConfigured();
    const cmd = new GetObjectCommand({
      Bucket: this.config.env.R2_BUCKET_NAME,
      Key: objectKey,
      ...(downloadName
        ? { ResponseContentDisposition: `attachment; filename="${downloadName.replace(/[^\w.\-]+/g, '_')}"` }
        : {}),
    });
    return getSignedUrl(this.getPresignClient(), cmd, { expiresIn: 3600 });
  }

  /** Best-effort delete for replaced objects; never fails the caller. */
  async deleteObject(objectKey: string): Promise<void> {
    if (!this.isConfigured()) return;
    try {
      await this.getClient().send(
        new DeleteObjectCommand({ Bucket: this.config.env.R2_BUCKET_NAME, Key: objectKey }),
      );
    } catch (e) {
      logger.warn({ err: e, objectKey }, 'storage delete failed');
    }
  }

  /**
   * Verifies an uploaded object exists in R2/S3 via HeadObjectCommand and enforces
   * server-side size and MIME type limits when object storage is configured.
   * Returns null when object storage is not configured (local/test fallback).
   */
  async verifyUploadedObject(
    objectKey: string,
    opts: { maxSizeBytes?: number; allowedMimeTypes?: ReadonlySet<string> } = {},
  ): Promise<VerifiedUploadMetadata | null> {
    if (!this.isConfigured()) return null;
    let head: HeadObjectCommandOutput;
    try {
      head = await this.getClient().send(
        new HeadObjectCommand({ Bucket: this.config.env.R2_BUCKET_NAME, Key: objectKey }),
      );
    } catch (err: any) {
      const status = err?.$metadata?.httpStatusCode;
      const name = err?.name;
      if (status === 404 || name === 'NotFound' || name === 'NoSuchKey') {
        throw new BadRequestException('Uploaded object not found in storage');
      }
      logger.warn({ err, objectKey }, 'storage headObject failed');
      throw new ServiceUnavailableException('Unable to verify uploaded file');
    }

    const contentLength = head.ContentLength;
    if (contentLength !== undefined) {
      StorageService.validateUploadSpec({
        fileSizeBytes: contentLength,
        maxSizeBytes: opts.maxSizeBytes,
      });
    }

    const contentType = head.ContentType
      ? StorageService.validateUploadSpec({
          mimeType: head.ContentType,
          allowedMimeTypes: opts.allowedMimeTypes,
        })
      : undefined;

    return { contentLength, contentType };
  }

  private assertConfigured() {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException('Object storage is not configured');
    }
  }

  isConfigured(): boolean {
    const [endpoint, key, secret] = [
      this.config.env.R2_ENDPOINT,
      this.config.env.R2_ACCESS_KEY_ID,
      this.config.env.R2_SECRET_ACCESS_KEY,
    ];
    return !!(endpoint && key && secret && !key.startsWith('your-') && !endpoint.startsWith('https://your-'));
  }
}
