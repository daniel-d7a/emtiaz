DROP INDEX "plans_slug_idx";--> statement-breakpoint
DROP INDEX "promo_codes_code_idx";--> statement-breakpoint
DROP INDEX "teacher_discounts_teacher_idx";--> statement-breakpoint
DROP INDEX "teacher_referrals_taker_idx";--> statement-breakpoint
DROP INDEX "teacher_grades_teacher_idx";--> statement-breakpoint
DROP INDEX "group_homework_group_idx";--> statement-breakpoint
CREATE INDEX "course_deleted_published_idx" ON "courses" ("deleted_at","is_published");--> statement-breakpoint
CREATE INDEX "course_grade_idx" ON "courses" ("grade_id");--> statement-breakpoint
CREATE INDEX "course_category_idx" ON "courses" ("category_id");--> statement-breakpoint
CREATE INDEX "group_student_joined_at_idx" ON "group_students" ("joined_at");--> statement-breakpoint
CREATE INDEX "attachment_group_idx" ON "lesson_attachments" ("group_id");--> statement-breakpoint
CREATE INDEX "manual_grade_col_group_idx" ON "manual_grade_columns" ("group_id");--> statement-breakpoint
CREATE INDEX "quiz_lesson_idx" ON "quizzes" ("lesson_id");--> statement-breakpoint
CREATE INDEX "quiz_module_idx" ON "quizzes" ("module_id");--> statement-breakpoint
CREATE INDEX "quiz_course_idx" ON "quizzes" ("course_id");--> statement-breakpoint
CREATE INDEX "session_expires_idx" ON "session" ("expires_at");--> statement-breakpoint
CREATE INDEX "user_deleted_idx" ON "user" ("deleted_at");--> statement-breakpoint
CREATE INDEX "user_grade_idx" ON "user" ("grade_id");--> statement-breakpoint
CREATE INDEX "user_subject_category_idx" ON "user" ("subject_category_id");--> statement-breakpoint
CREATE INDEX "user_landing_published_idx" ON "user" ("landing_published");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");--> statement-breakpoint
CREATE INDEX "verification_expires_idx" ON "verification" ("expires_at");