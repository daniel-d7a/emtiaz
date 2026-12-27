#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AdminMcpApiError, AdminMcpClient, loadConfig } from './client.js';

const uuidSchema = z.string().uuid();
const teacherIdSchema = z.string().trim().min(1).describe('Teacher user ID (from list_teachers)');
const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, {
    message: 'slug must be 3-40 lowercase letters, numbers, or hyphens',
  });
const countrySchema = z.enum(['OM', 'EG']);
const courseTypeSchema = z.enum(['ACADEMIC', 'GENERAL']);

function formatError(err: unknown): string {
  if (err instanceof AdminMcpApiError) {
    const detail =
      err.details && typeof err.details === 'object'
        ? ` — ${JSON.stringify(err.details)}`
        : '';
    return `API error (${err.status}): ${err.message}${detail}`;
  }
  return err instanceof Error ? err.message : String(err);
}

async function runTool(fn: () => Promise<unknown>) {
  try {
    const result = await fn();
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: formatError(err) }],
    };
  }
}

function createServer(client: AdminMcpClient): McpServer {
  const server = new McpServer({
    name: 'emtiaz-admin',
    version: '0.1.0',
  });

  server.registerTool(
    'list_teachers',
    {
      description: 'Search and list teacher accounts in Emtiaz.',
      inputSchema: {
        search: z.string().trim().optional().describe('Optional name, email, phone, or slug search filter'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum number of teachers to return (1-200, default 50)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    (args) => runTool(() => client.listTeachers(args)),
  );

  server.registerTool(
    'get_teacher_summary',
    {
      description: 'Get full onboarding summary for a teacher (profile, subject, public page status, courses, groups, student count).',
      inputSchema: {
        teacherId: teacherIdSchema,
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    ({ teacherId }) => runTool(() => client.getTeacherSummary(teacherId)),
  );

  server.registerTool(
    'create_teacher_and_profile',
    {
      description: 'Create a teacher account with profile, subject, grades, optional public landing slug/bio, and issue a 48h one-time claim link.',
      inputSchema: {
        name: z.string().trim().min(1).max(120),
        phoneNumber: z.string().trim().min(1).describe('Teacher phone number (Oman +968 or Egypt +20)'),
        email: z.string().email().optional(),
        country: countrySchema.optional().default('OM'),
        courseFocus: courseTypeSchema.optional().default('ACADEMIC'),
        subject: z.string().trim().max(80).optional().describe('Subject name (Arabic or English) or category ID'),
        gradeIds: z.array(uuidSchema).max(24).optional(),
        customGrades: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
        slug: slugSchema.optional(),
        bio: z.string().trim().max(500).optional(),
        landingPublished: z.boolean().optional(),
        password: z.string().min(8).max(200).optional().describe('Optional initial password; random if omitted'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    (args) => runTool(() => client.createTeacherAndProfile(args)),
  );

  server.registerTool(
    'generate_teacher_login_link',
    {
      description: 'Generate a fresh 48h one-time /claim-account magic login link for an existing teacher (revokes prior unused links).',
      inputSchema: {
        teacherId: teacherIdSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ teacherId }) => runTool(() => client.generateTeacherLoginLink(teacherId)),
  );

  server.registerTool(
    'publish_teacher_page',
    {
      description: 'Publish or unpublish a teacher public landing page and optionally update slug or bio.',
      inputSchema: {
        teacherId: teacherIdSchema,
        published: z.boolean(),
        slug: slugSchema.optional(),
        bio: z.string().trim().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ teacherId, ...body }) => runTool(() => client.publishTeacherPage(teacherId, body)),
  );

  server.registerTool(
    'create_course_and_lessons',
    {
      description: 'Create a course with nested modules (units) and lessons for a teacher in a single call.',
      inputSchema: {
        teacherId: teacherIdSchema,
        title: z.string().trim().min(1).max(160),
        description: z.string().trim().max(2000).optional(),
        courseType: courseTypeSchema.optional().default('ACADEMIC'),
        gradeId: uuidSchema.optional(),
        gradeName: z.string().trim().max(80).optional(),
        semester: z.string().trim().max(40).optional(),
        categoryId: uuidSchema.optional(),
        categoryName: z.string().trim().max(80).optional(),
        previewUrl: z.string().trim().max(500).nullable().optional(),
        isPublished: z.boolean().optional().default(true),
        modules: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(160),
              lessons: z
                .array(
                  z.object({
                    title: z.string().trim().min(1).max(160),
                    content: z.string().trim().max(20000).optional(),
                  }),
                )
                .max(100)
                .default([]),
            }),
          )
          .max(50)
          .default([]),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ teacherId, ...body }) => runTool(() => client.createCourseAndLessons(teacherId, body)),
  );

  server.registerTool(
    'create_group',
    {
      description: 'Create a cohort group for a teacher course and return joinCode, joinUrl, and WhatsApp invite URL.',
      inputSchema: {
        teacherId: teacherIdSchema,
        courseId: uuidSchema.describe('Course UUID'),
        name: z.string().trim().min(1).max(120),
        days: z.string().trim().max(200).nullable().optional(),
        time: z.string().trim().max(120).nullable().optional(),
        requiresEntryCode: z.boolean().optional().default(true),
        unlockAllByDefault: z.boolean().optional().default(true),
        whatsappMessage: z.string().trim().max(500).nullable().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ teacherId, ...body }) => runTool(() => client.createGroup(teacherId, body)),
  );

  server.registerTool(
    'create_quiz_image_upload',
    {
      description: 'Request a presigned PUT upload URL for a quiz question image scoped to a teacher course.',
      inputSchema: {
        teacherId: teacherIdSchema,
        courseId: uuidSchema.describe('Course UUID'),
        fileName: z.string().trim().min(1).max(200),
        mimeType: z.string().regex(/^image\//, 'must be an image'),
        fileSizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ teacherId, ...body }) => runTool(() => client.createQuizImageUpload(teacherId, body)),
  );

  server.registerTool(
    'create_exam_with_questions',
    {
      description: 'Create an exam/quiz with MCQ, TRUE_FALSE, or WRITTEN questions attached to a course, module, or lesson.',
      inputSchema: {
        teacherId: teacherIdSchema,
        title: z.string().trim().min(1).max(160),
        targetType: z.enum(['course', 'module', 'lesson']),
        targetId: uuidSchema.describe('Target course, module, or lesson UUID'),
        saveToBank: z.boolean().optional().describe('Also save questions into the teacher question bank'),
        questions: z
          .array(
            z.object({
              questionType: z.enum(['MCQ', 'TRUE_FALSE', 'WRITTEN']),
              prompt: z.string().trim().max(1000).default(''),
              imageKey: z.string().trim().max(512).nullable().optional(),
              options: z.array(z.string().trim().min(1).max(100)).min(2).max(4).nullable().optional(),
              correctAnswer: z.string().min(1).max(200),
              explanation: z.string().trim().max(1000).nullable().optional(),
              points: z.number().int().positive().optional(),
              displayOrder: z.number().int().optional(),
            }),
          )
          .min(1)
          .max(60),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ teacherId, ...body }) => runTool(() => client.createExamWithQuestions(teacherId, body)),
  );

  server.registerTool(
    'enroll_student_in_group',
    {
      description: 'Enroll an existing student (by studentId or phoneNumber) or create & enroll a new student in a cohort group.',
      inputSchema: {
        groupId: uuidSchema.describe('Group UUID'),
        studentId: z.string().trim().min(1).optional(),
        name: z.string().trim().min(1).max(120).optional(),
        phoneNumber: z.string().trim().min(1).optional(),
        country: countrySchema.optional().default('OM'),
        email: z.string().email().optional(),
        gradeId: uuidSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ groupId, ...body }) =>
      runTool(async () => {
        if (!body.studentId && !body.phoneNumber) {
          throw new Error('Either studentId or phoneNumber is required.');
        }
        return client.enrollStudentInGroup(groupId, body);
      }),
  );

  return server;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new AdminMcpClient(config);
  const server = createServer(client);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[emtiaz-mcp-admin] Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
