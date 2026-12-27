import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AdminMcpConfig {
  apiUrl: string;
  apiKey: string;
}

const MIN_API_KEY_LENGTH = 32;

function loadLocalEnvFile(): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const envPath = resolve(currentDir, '../.env');
  if (!existsSync(envPath)) return;

  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = trimmed.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;

    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function loadConfig(): AdminMcpConfig {
  loadLocalEnvFile();

  const rawUrl = (process.env.EMTYAZ_API_URL || 'http://localhost:3000').trim();
  const apiUrl = rawUrl.replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(apiUrl);
  } catch {
    throw new Error(`Invalid EMTYAZ_API_URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`EMTYAZ_API_URL must use http or https, got "${parsed.protocol}"`);
  }

  const apiKey = (process.env.ADMIN_MCP_API_KEY ?? '').trim();
  if (!apiKey || apiKey.length < MIN_API_KEY_LENGTH) {
    throw new Error(
      `ADMIN_MCP_API_KEY is required and must be at least ${MIN_API_KEY_LENGTH} characters.`,
    );
  }

  return { apiUrl, apiKey };
}

export class AdminMcpApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AdminMcpApiError';
  }
}

export class AdminMcpClient {
  constructor(private readonly config: AdminMcpConfig) {}

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.config.apiUrl}${path}`;
    const headers: Record<string, string> = {
      'X-Admin-Mcp-Key': this.config.apiKey,
      Accept: 'application/json',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let data: unknown = undefined;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    if (!res.ok) {
      const msg =
        typeof data === 'object' &&
        data !== null &&
        'message' in data &&
        typeof (data as { message?: unknown }).message === 'string'
          ? (data as { message: string }).message
          : res.statusText || `HTTP ${res.status}`;
      throw new AdminMcpApiError(res.status, msg, data);
    }

    return data as T;
  }

  listTeachers(params: { search?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (params.search !== undefined && params.search.trim() !== '') {
      qs.set('search', params.search.trim());
    }
    if (params.limit !== undefined) {
      qs.set('limit', String(params.limit));
    }
    const query = qs.toString();
    return this.request<unknown>(
      'GET',
      `/api/admin/mcp/teachers${query ? `?${query}` : ''}`,
    );
  }

  getTeacherSummary(teacherId: string) {
    return this.request<unknown>(
      'GET',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/summary`,
    );
  }

  createTeacherAndProfile(body: Record<string, unknown>) {
    return this.request<unknown>('POST', '/api/admin/mcp/teachers', body);
  }

  generateTeacherLoginLink(teacherId: string) {
    return this.request<unknown>(
      'POST',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/login-link`,
    );
  }

  publishTeacherPage(teacherId: string, body: Record<string, unknown>) {
    return this.request<unknown>(
      'PATCH',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/publish`,
      body,
    );
  }

  createCourseAndLessons(teacherId: string, body: Record<string, unknown>) {
    return this.request<unknown>(
      'POST',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/courses`,
      body,
    );
  }

  createGroup(teacherId: string, body: Record<string, unknown>) {
    return this.request<unknown>(
      'POST',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/groups`,
      body,
    );
  }

  createQuizImageUpload(teacherId: string, body: Record<string, unknown>) {
    return this.request<unknown>(
      'POST',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/quiz-image`,
      body,
    );
  }

  createExamWithQuestions(teacherId: string, body: Record<string, unknown>) {
    return this.request<unknown>(
      'POST',
      `/api/admin/mcp/teachers/${encodeURIComponent(teacherId)}/exams`,
      body,
    );
  }

  enrollStudentInGroup(groupId: string, body: Record<string, unknown>) {
    return this.request<unknown>(
      'POST',
      `/api/admin/mcp/groups/${encodeURIComponent(groupId)}/enroll`,
      body,
    );
  }
}
