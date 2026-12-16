import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import { AppConfig, config as defaultConfig } from '../../config/env';
import { db } from '../../db';
import { users } from '../../db/schema';

@Injectable()
export class AdminMcpAuthGuard implements CanActivate {
  constructor(private readonly config: AppConfig = defaultConfig) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const expectedKey = this.config.env.ADMIN_MCP_API_KEY;

    // Fail closed if ADMIN_MCP_API_KEY is unset or weaker than 32 chars.
    if (!expectedKey || expectedKey.length < 32) {
      throw new UnauthorizedException('Admin MCP API key is not configured');
    }

    const headerVal = request.headers['x-admin-mcp-key'];
    const providedKey =
      typeof headerVal === 'string'
        ? headerVal.trim()
        : Array.isArray(headerVal)
          ? headerVal[0]?.trim()
          : undefined;

    if (!providedKey) {
      throw new UnauthorizedException('Missing X-Admin-Mcp-Key header');
    }

    const providedDigest = createHash('sha256').update(providedKey, 'utf8').digest();
    const expectedDigest = createHash('sha256').update(expectedKey, 'utf8').digest();
    if (!timingSafeEqual(providedDigest, expectedDigest)) {
      throw new UnauthorizedException('Invalid Admin MCP API key');
    }

    const actorEmail = this.config.env.ADMIN_MCP_ACTOR_EMAIL?.toLowerCase();
    const [actor] = actorEmail
      ? await db
          .select()
          .from(users)
          .where(
            and(
              eq(users.email, actorEmail),
              eq(users.role, 'ADMIN'),
              eq(users.isActive, true),
              isNull(users.deletedAt),
            ),
          )
          .limit(1)
      : await db
          .select()
          .from(users)
          .where(
            and(
              eq(users.role, 'ADMIN'),
              eq(users.isActive, true),
              isNull(users.deletedAt),
            ),
          )
          .orderBy(asc(users.createdAt))
          .limit(1);

    if (!actor) {
      throw new UnauthorizedException('No active ADMIN actor available for Admin MCP');
    }

    request.user = actor;
    return true;
  }
}
