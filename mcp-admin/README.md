# Emtiaz Admin MCP Server (`mcp-admin`)

Local `stdio` Model Context Protocol (MCP) server for Emtiaz admin onboarding and management workflows.

> **Security model:** This server runs **only locally via `stdio`** (never hosted publicly). It authenticates to the Emtiaz backend `/api/admin/mcp/*` endpoints using `X-Admin-Mcp-Key` and exposes **read/create/update tools only** (strictly no `DELETE` tools). Never place `ADMIN_MCP_API_KEY` in `frontend/` or commit `.env`.

## Setup

1. Install dependencies and build:

```bash
cd mcp-admin
npm install
npm run build
```

2. Generate a shared secret (at least 32 characters) and set the **same** `ADMIN_MCP_API_KEY` in both `backend/.env` and either `mcp-admin/.env` or your client `env` block:

```bash
openssl rand -hex 32
```

3. (Optional, for standalone CLI runs) Create a local `.env` from `.env.example`:

```bash
cp .env.example .env
```

Environment variables:
- `EMTYAZ_API_URL` — Backend base URL (default: `http://localhost:3000`)
- `ADMIN_MCP_API_KEY` — Shared secret header value (required, minimum 32 characters)

## Antigravity (`mcp_config.json`)

Add `emtiaz-admin` under `mcpServers` in your Antigravity `mcp_config.json`:

```json
{
  "mcpServers": {
    "emtiaz-admin": {
      "command": "node",
      "args": ["/absolute/path/to/emtiaz/mcp-admin/dist/index.js"],
      "env": {
        "EMTYAZ_API_URL": "http://localhost:3000",
        "ADMIN_MCP_API_KEY": "replace-with-your-32plus-char-admin-mcp-api-key"
      }
    }
  }
}
```

## OpenClaw (`openclaw.json`)

Add `emtiaz-admin` under `mcp.servers` in `~/.openclaw/openclaw.json`:

```json
{
  "mcp": {
    "servers": {
      "emtiaz-admin": {
        "command": "node",
        "args": ["/absolute/path/to/emtiaz/mcp-admin/dist/index.js"],
        "transport": "stdio",
        "env": {
          "EMTYAZ_API_URL": "http://localhost:3000",
          "ADMIN_MCP_API_KEY": "replace-with-your-32plus-char-admin-mcp-api-key"
        }
      }
    }
  }
}
```

After updating `openclaw.json`, restart the OpenClaw gateway (`openclaw gateway restart`).

## Available Tools (9 tools, no DELETE)

| Tool | Method & Endpoint | Purpose |
| --- | --- | --- |
| `list_teachers` | `GET /api/admin/mcp/teachers` | Search and list teachers (optional `search`, `limit`) |
| `get_teacher_summary` | `GET /api/admin/mcp/teachers/:id/summary` | Get teacher profile, subject, public page status, courses, groups, and student count |
| `create_teacher_and_profile` | `POST /api/admin/mcp/teachers` | Create a teacher account, profile/slug/bio, and issue a 48h `/claim-account?token=...` magic link |
| `generate_teacher_login_link` | `POST /api/admin/mcp/teachers/:id/login-link` | Issue a fresh 48h `/claim-account?token=...` magic link (revokes prior unused tokens) |
| `publish_teacher_page` | `PATCH /api/admin/mcp/teachers/:id/publish` | Publish/unpublish a teacher's public landing page and optionally update `slug` / `bio` |
| `create_course_and_lessons` | `POST /api/admin/mcp/teachers/:id/courses` | Create a course with nested modules (units) and lessons in one call |
| `create_group` | `POST /api/admin/mcp/teachers/:id/groups` | Create a cohort group and return `joinCode`, `joinUrl`, and `whatsappInviteUrl` |
| `create_exam_with_questions` | `POST /api/admin/mcp/teachers/:id/exams` | Create a bulk MCQ / True-False / Written exam attached to a course, module, or lesson |
| `enroll_student_in_group` | `POST /api/admin/mcp/groups/:groupId/enroll` | Enroll an existing student (`studentId`) or create & enroll by `phoneNumber` + `name` |
