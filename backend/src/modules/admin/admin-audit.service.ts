import { Injectable, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, count, desc, eq, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { open } from 'fs/promises';
import { db } from '../../db';
import { AppConfig, config as defaultConfig } from '../../config/env';
import { logger } from '../../lib/logger';
import { parsePagination, setPaginationHeaders } from '../../lib/pagination';
import type { AdminPermission } from '../../lib/admin-permissions';
import { serializeAdminAuditEntry, serializeAdminRole, serializeAdminUser } from '../../lib/serializers';
import { adminRoles, auditLogs, users } from '../../db/schema';
import { type AuditCategory, getActionsForCategory } from '../../../shared/audit-events';
import { getImpersonationContext } from '../../auth/impersonation-context';

/** Handles audit logging, retention pruning, error log tailing, and admin RBAC roles. */
@Injectable()
export class AdminAuditService {
  constructor(private readonly config: AppConfig = defaultConfig) {}

  async pruneOldAuditLogs(): Promise<void> {
    await db
      .delete(auditLogs)
      .where(lt(auditLogs.createdAt, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)))
      .catch((error) => logger.error({ err: error }, 'audit retention cleanup failed'));
  }

  async audit(
    actorId: string,
    action: string,
    targetType: string,
    targetId: string | null,
    metadata?: Record<string, unknown>,
    opts: { endpoint?: string; responseType?: string } = {},
  ) {
    try {
      const impCtx = getImpersonationContext();
      const isImpersonationLifecycle =
        action === 'admin.impersonate.start' || action === 'admin.impersonate.stop';
      const effectiveActorId =
        !isImpersonationLifecycle && impCtx?.impersonator && impCtx.impersonatedUser
          ? impCtx.impersonator.id
          : actorId;
      const effectiveMetadata =
        !isImpersonationLifecycle && impCtx?.impersonator && impCtx.impersonatedUser
          ? {
              ...(metadata ?? {}),
              impersonatedUserId: impCtx.impersonatedUser.id,
              impersonatedUserRole: impCtx.impersonatedUser.role,
            }
          : metadata;

      await db.insert(auditLogs).values({
        actorId: effectiveActorId,
        action,
        targetType,
        targetId,
        endpoint: opts.endpoint,
        responseType: opts.responseType,
        metadata: effectiveMetadata,
      });
    } catch (error) {
      logger.error({ err: error }, 'audit write failed');
    }
  }

  async listAudit(
    rawLimit = 100,
    filters: {
      action?: string;
      actorId?: string;
      userId?: string;
      category?: string;
      actor?: string;
      target?: string;
      actorRole?: string;
      endpoint?: string;
      responseType?: string;
      page?: string | number;
    } = {},
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(
      { page: filters.page, limit: rawLimit },
      100,
      100,
    );
    const conditions = [];
    if (filters.action) conditions.push(eq(auditLogs.action, filters.action));
    if (filters.actorId) conditions.push(eq(auditLogs.actorId, filters.actorId));
    if (filters.userId) {
      conditions.push(
        or(eq(auditLogs.actorId, filters.userId), eq(auditLogs.targetId, filters.userId))!,
      );
    }
    if (filters.category) {
      const actions = getActionsForCategory(filters.category as AuditCategory);
      if (actions.length > 0) {
        conditions.push(inArray(auditLogs.action, actions));
      } else {
        conditions.push(sql`1 = 0`);
      }
    }
    if (filters.actorRole) conditions.push(eq(users.role, filters.actorRole as any));
    if (filters.actor) {
      conditions.push(
        or(
          ilike(users.name, `%${filters.actor}%`),
          ilike(users.email, `%${filters.actor}%`),
          ilike(users.phoneNumber, `%${filters.actor}%`),
        )!,
      );
    }
    if (filters.target) {
      conditions.push(
        or(
          eq(auditLogs.targetType, filters.target),
          ilike(auditLogs.endpoint, `%${filters.target}%`),
        )!,
      );
    }
    if (filters.endpoint) {
      conditions.push(ilike(auditLogs.endpoint, `%${filters.endpoint}%`));
    }
    if (filters.responseType) {
      conditions.push(eq(auditLogs.responseType, filters.responseType));
    }
    const whereClause = conditions.length ? and(...conditions) : undefined;
    const [[totalRow], rows] = await Promise.all([
      db
        .select({ total: count() })
        .from(auditLogs)
        .innerJoin(users, eq(auditLogs.actorId, users.id))
        .where(whereClause),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          targetType: auditLogs.targetType,
          targetId: auditLogs.targetId,
          endpoint: auditLogs.endpoint,
          responseType: auditLogs.responseType,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
          actorName: users.name,
          actorPhone: users.phoneNumber,
          actorRole: users.role,
        })
        .from(auditLogs)
        .innerJoin(users, eq(auditLogs.actorId, users.id))
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    return rows.map(serializeAdminAuditEntry);
  }

  async errorTail() {
    const file = this.config.env.ERROR_LOG_FILE;
    try {
      const handle = await open(file, 'r');
      try {
        const { size } = await handle.stat();
        const length = Math.min(size, 256 * 1024);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, Math.max(0, size - length));
        const lines = buffer.toString('utf8').split(/\r?\n/).filter(Boolean);
        return { file, lines: lines.slice(-500) };
      } finally {
        await handle.close();
      }
    } catch (error: any) {
      if (error?.code === 'ENOENT') return { file, lines: [] };
      throw error;
    }
  }

  async listAdminRoles(filters: { page?: string; limit?: string } = {}, res?: Response) {
    const { page, limit, offset } = parsePagination(filters);
    const [[totalRow], rows] = await Promise.all([
      db.select({ total: count() }).from(adminRoles),
      db.select().from(adminRoles).orderBy(asc(adminRoles.name)).limit(limit).offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    return rows.map(serializeAdminRole);
  }

  async createAdminRole(name: string, permissions: AdminPermission[]) {
    const [row] = await db.insert(adminRoles).values({ name, permissions }).returning();
    return serializeAdminRole(row);
  }

  async updateAdminRole(id: string, dto: { name?: string; permissions?: AdminPermission[] }) {
    const [row] = await db
      .update(adminRoles)
      .set({ ...dto, updatedAt: new Date() })
      .where(eq(adminRoles.id, id))
      .returning();
    if (!row) throw new NotFoundException('Admin role not found');
    return serializeAdminRole(row);
  }

  async listAdmins(filters: { page?: string; limit?: string } = {}, res?: Response) {
    const { page, limit, offset } = parsePagination(filters);
    const whereClause = and(eq(users.role, 'ADMIN'), isNull(users.deletedAt));
    const [[totalRow], rows] = await Promise.all([
      db.select({ total: count() }).from(users).where(whereClause),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          isActive: users.isActive,
          adminRoleId: users.adminRoleId,
          adminRoleName: adminRoles.name,
          createdAt: users.createdAt,
        })
        .from(users)
        .leftJoin(adminRoles, eq(users.adminRoleId, adminRoles.id))
        .where(whereClause)
        .orderBy(asc(users.name))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    return rows.map(serializeAdminUser);
  }

  async setAdminRole(userId: string, roleId: string | null) {
    if (roleId) {
      const [role] = await db
        .select({ id: adminRoles.id })
        .from(adminRoles)
        .where(eq(adminRoles.id, roleId));
      if (!role) throw new NotFoundException('Admin role not found');
    }
    const [row] = await db
      .update(users)
      .set({ adminRoleId: roleId, updatedAt: new Date() })
      .where(and(eq(users.id, userId), eq(users.role, 'ADMIN')))
      .returning({ id: users.id, adminRoleId: users.adminRoleId });
    if (!row) throw new NotFoundException('Admin not found');
    return row;
  }
}
