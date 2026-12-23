CREATE TABLE "live_session_joins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"session_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"teacher_id" text NOT NULL,
	"lesson_id" uuid,
	"title" text NOT NULL,
	"meeting_url" text NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"teacher_timezone" text DEFAULT 'Asia/Muscat' NOT NULL,
	"auto_mark_attendance" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "unique_live_session_join_idx" ON "live_session_joins" ("session_id","student_id");--> statement-breakpoint
CREATE INDEX "live_session_joins_student_idx" ON "live_session_joins" ("student_id");--> statement-breakpoint
CREATE INDEX "live_sessions_group_idx" ON "live_sessions" ("group_id");--> statement-breakpoint
CREATE INDEX "live_sessions_teacher_idx" ON "live_sessions" ("teacher_id");--> statement-breakpoint
CREATE INDEX "live_sessions_starts_at_idx" ON "live_sessions" ("starts_at");--> statement-breakpoint
ALTER TABLE "live_session_joins" ADD CONSTRAINT "live_session_joins_session_id_live_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "live_sessions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_session_joins" ADD CONSTRAINT "live_session_joins_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL;