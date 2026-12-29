CREATE TABLE "platform_google_connections" (
	"id" text PRIMARY KEY DEFAULT 'global',
	"email" text NOT NULL,
	"encrypted_refresh_token" text,
	"encrypted_access_token" text,
	"access_token_expires_at" timestamp with time zone,
	"scopes" jsonb DEFAULT '[]' NOT NULL,
	"account_tier" text DEFAULT 'UNKNOWN' NOT NULL,
	"meet_api_supported" boolean,
	"status" text DEFAULT 'CONNECTED' NOT NULL,
	"last_error" text,
	"connected_by_admin_id" text,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lesson_attachments" ADD COLUMN "provider" text DEFAULT 'R2' NOT NULL;--> statement-breakpoint
ALTER TABLE "lesson_attachments" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "lesson_attachments" ADD COLUMN "live_session_id" uuid;--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "google_event_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "google_space_name" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "google_meet_code" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "cohost_status" text DEFAULT 'NOT_APPLICABLE' NOT NULL;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_sync_status" text DEFAULT 'NOT_APPLICABLE' NOT NULL;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_sync_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_sync_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_last_error" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "recording_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "google_meet_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "max_monthly_live_sessions" integer;--> statement-breakpoint
ALTER TABLE "teacher_subscriptions" ADD COLUMN "google_meet_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "teacher_subscriptions" ADD COLUMN "max_monthly_live_sessions" integer;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "google_calendar_email" text;--> statement-breakpoint
CREATE INDEX "attachment_live_session_idx" ON "lesson_attachments" ("live_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attachment_session_external_unique_idx" ON "lesson_attachments" ("live_session_id","external_id") WHERE "live_session_id" IS NOT NULL AND "external_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "lesson_group_idx" ON "lessons" ("group_id");--> statement-breakpoint
CREATE INDEX "live_sessions_recording_sync_idx" ON "live_sessions" ("recording_sync_status","recording_sync_next_at");--> statement-breakpoint
ALTER TABLE "lesson_attachments" ADD CONSTRAINT "lesson_attachments_live_session_id_live_sessions_id_fkey" FOREIGN KEY ("live_session_id") REFERENCES "live_sessions"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "platform_google_connections" ADD CONSTRAINT "platform_google_connections_connected_by_admin_id_user_id_fkey" FOREIGN KEY ("connected_by_admin_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
UPDATE "plans" SET "google_meet_enabled" = true WHERE "slug" IN ('early-bird', 'pro', 'ultimate');--> statement-breakpoint
UPDATE "plans" SET "max_monthly_live_sessions" = 40 WHERE "slug" = 'pro' AND "max_monthly_live_sessions" IS NULL;--> statement-breakpoint
UPDATE "teacher_subscriptions" ts SET "google_meet_enabled" = p."google_meet_enabled", "max_monthly_live_sessions" = p."max_monthly_live_sessions" FROM "plans" p WHERE (ts."plan_id" = p."id" OR (ts."plan_id" IS NULL AND ts."plan_slug" = p."slug"));
