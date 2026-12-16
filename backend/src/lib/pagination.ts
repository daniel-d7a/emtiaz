import type { Response } from 'express';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

export interface PaginationParams {
  page?: string | number;
  limit?: string | number;
}

export interface ParsedPagination {
  page: number;
  limit: number;
  offset: number;
}

export function parsePagination(
  q: PaginationParams = {},
  defaultLimit = DEFAULT_PAGE_LIMIT,
  maxLimit = MAX_PAGE_LIMIT,
): ParsedPagination {
  const rawPage = Number(q.page);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawLimit = Number(q.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(Math.floor(rawLimit), maxLimit)
      : defaultLimit;
  return { page, limit, offset: (page - 1) * limit };
}

export function setPaginationHeaders(
  res: Response | undefined,
  meta: { total: number; page: number; limit: number },
): void {
  if (!res) return;
  res.setHeader('X-Total-Count', String(meta.total));
  res.setHeader('X-Page', String(meta.page));
  res.setHeader('X-Limit', String(meta.limit));
}
