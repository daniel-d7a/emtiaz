import { Injectable } from '@nestjs/common';
import { db } from '../../db';
import { usageEvents } from '../../db/schema';
import { logger } from '../../lib/logger';

const BLOCKED_METADATA_KEYS = new Set([
  'email',
  'phone',
  'phoneNumber',
  'name',
  'password',
  'token',
  'body',
  'message',
  'content',
  'text',
]);

function sanitizeMetadata(meta?: Record<string, unknown>): Record<string, unknown> | null {
  if (!meta) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (BLOCKED_METADATA_KEYS.has(key)) continue;
    if (value !== undefined) clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

export type TrackUsageInput = {
  userId?: string | null;
  role?: string | null;
  event: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
};

@Injectable()
export class UsageService {
  async track(input: TrackUsageInput): Promise<void> {
    try {
      await db.insert(usageEvents).values({
        userId: input.userId ?? null,
        role: input.role ?? null,
        event: input.event,
        entityId: input.entityId ?? null,
        metadata: sanitizeMetadata(input.metadata),
      });
    } catch (err) {
      // Analytics must never break user-facing operations.
      logger.warn({ err, event: input.event }, 'Failed to record usage event');
    }
  }
}
