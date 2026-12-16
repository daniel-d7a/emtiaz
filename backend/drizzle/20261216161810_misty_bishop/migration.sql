CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"verification_code" text NOT NULL,
	"teacher_id" text NOT NULL,
	"student_id" text NOT NULL,
	"group_id" uuid,
	"course_id" uuid,
	"student_name" text NOT NULL,
	"teacher_name" text NOT NULL,
	"course_title" text NOT NULL,
	"group_name" text NOT NULL,
	"score_summary" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_verification_code_idx" ON "certificates" ("verification_code");--> statement-breakpoint
CREATE INDEX "certificates_teacher_idx" ON "certificates" ("teacher_id");--> statement-breakpoint
CREATE INDEX "certificates_student_idx" ON "certificates" ("student_id");--> statement-breakpoint
CREATE INDEX "certificates_group_idx" ON "certificates" ("group_id");--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_course_id_courses_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL;