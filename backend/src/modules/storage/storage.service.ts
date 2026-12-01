import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { logger } from '../../lib/logger';
import { AppConfig, config as defaultConfig } from '../../config/env';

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

  /** Endpoint embedded in presigned URLs — must be reachable from the user's browser, not just this process. */
  async presignedPut(objectKey: string, expiresIn = 900): Promise<string> {
    this.assertConfigured();
    const cmd = new PutObjectCommand({
      Bucket: this.config.env.R2_BUCKET_NAME,
      Key: objectKey,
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

  /** Verifies an object exists after the client claims to have PUT it. */
  async objectExists(objectKey: string): Promise<boolean> {
    if (!this.isConfigured()) return false;
    try {
      await this.getClient().send(
        new GetObjectCommand({ Bucket: this.config.env.R2_BUCKET_NAME, Key: objectKey }),
      );
      return true;
    } catch {
      return false;
    }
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
