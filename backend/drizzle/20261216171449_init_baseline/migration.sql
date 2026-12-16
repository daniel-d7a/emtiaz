CREATE TYPE "attachment_type" AS ENUM('PDF', 'DOC', 'AUDIO', 'IMAGE', 'ARCHIVE', 'LINK', 'VIDEO', 'NONE', 'OTHER');--> statement-breakpoint
CREATE TYPE "country" AS ENUM('OM', 'EG');--> statement-breakpoint
CREATE TYPE "course_type" AS ENUM('ACADEMIC', 'GENERAL');--> statement-breakpoint
CREATE TYPE "question_type" AS ENUM('MCQ', 'TRUE_FALSE', 'WRITTEN');--> statement-breakpoint
CREATE TYPE "role" AS ENUM('ADMIN', 'TEACHER', 'STUDENT', 'PARENT');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"permissions" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"endpoint" text,
	"response_type" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"name_ar" text DEFAULT '' NOT NULL,
	"name_en" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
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
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"title" text NOT NULL,
	"description" text,
	"course_type" "course_type" DEFAULT 'ACADEMIC'::"course_type" NOT NULL,
	"teacher_id" text NOT NULL,
	"grade_id" uuid,
	"semester" text,
	"category_id" uuid,
	"image" text,
	"preview_url" text,
	"is_published" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "grades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"country" "country" DEFAULT 'OM'::"country" NOT NULL,
	"name" text NOT NULL,
	"name_ar" text DEFAULT '' NOT NULL,
	"name_en" text DEFAULT '' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_entry_code_uses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"entry_code_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_entry_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"code" text NOT NULL UNIQUE,
	"max_uses" integer NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entry_code_max_uses_check" CHECK ("max_uses" >= 1),
	CONSTRAINT "entry_code_used_count_check" CHECK ("used_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "group_homework_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"homework_id" uuid NOT NULL,
	"due_date" timestamp with time zone,
	"is_hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_lesson_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"is_unlocked" boolean DEFAULT true NOT NULL,
	"is_hidden" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_quiz_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"quiz_id" uuid NOT NULL,
	"is_hidden" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"course_id" uuid NOT NULL,
	"name" text NOT NULL,
	"join_code" text NOT NULL,
	"days" text,
	"time" text,
	"whatsapp_message" text,
	"requires_entry_code" boolean DEFAULT true NOT NULL,
	"unlock_all_by_default" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "homework" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"lesson_id" uuid NOT NULL,
	"group_id" uuid,
	"title" text NOT NULL,
	"instructions" text,
	"attachment_type" "attachment_type" DEFAULT 'NONE'::"attachment_type" NOT NULL,
	"r2_object_key" text,
	"url" text,
	"file_size_bytes" integer,
	"mime_type" text,
	"max_score" integer DEFAULT 10 NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "homework_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"homework_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"content" text,
	"attachment_type" "attachment_type" DEFAULT 'NONE'::"attachment_type" NOT NULL,
	"r2_object_key" text,
	"url" text,
	"file_size_bytes" integer,
	"mime_type" text,
	"status" text DEFAULT 'SUBMITTED' NOT NULL,
	"is_late" boolean DEFAULT false NOT NULL,
	"revision_count" integer DEFAULT 0 NOT NULL,
	"score" integer,
	"teacher_feedback" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"graded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "inbox_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"type" text DEFAULT 'SYSTEM' NOT NULL,
	"message" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lesson_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"lesson_id" uuid NOT NULL,
	"group_id" uuid,
	"title" text NOT NULL,
	"r2_object_key" text,
	"url" text,
	"file_type" "attachment_type" DEFAULT 'PDF'::"attachment_type" NOT NULL,
	"file_size_bytes" integer,
	"mime_type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lesson_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"lesson_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"is_present" boolean DEFAULT true NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lesson_completions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"lesson_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lessons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"module_id" uuid NOT NULL,
	"title" text NOT NULL,
	"content" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
CREATE TABLE "manual_grade_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"group_id" uuid NOT NULL,
	"title" text NOT NULL,
	"max_score" integer DEFAULT 10 NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "manual_grade_values" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"column_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"score" integer NOT NULL,
	"teacher_note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "modules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"course_id" uuid NOT NULL,
	"title" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_settings" (
	"id" text PRIMARY KEY DEFAULT 'global',
	"whatsapp_enabled" boolean DEFAULT true NOT NULL,
	"email_enabled" boolean DEFAULT true NOT NULL,
	"in_app_enabled" boolean DEFAULT true NOT NULL,
	"admin_enabled" boolean DEFAULT true NOT NULL,
	"parent_enabled" boolean DEFAULT true NOT NULL,
	"teacher_enabled" boolean DEFAULT true NOT NULL,
	"support_email" text,
	"support_phone" text,
	"support_whatsapp" text,
	"primary_color" text DEFAULT '#0F766E' NOT NULL,
	"secondary_color" text DEFAULT '#EA580C' NOT NULL,
	"logo_url" text,
	"yearly_plan_discount_enabled" boolean DEFAULT false NOT NULL,
	"referral_plan_slug" text DEFAULT 'early-bird' NOT NULL,
	"referral_gift_days" integer DEFAULT 7 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"channel" text DEFAULT 'whatsapp' NOT NULL,
	"type" text DEFAULT 'SYSTEM' NOT NULL,
	"recipient" text NOT NULL,
	"message" text NOT NULL,
	"status" text DEFAULT 'SENT_MOCK' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parent_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"parent_id" text NOT NULL,
	"student_id" text NOT NULL,
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parent_students" (
	"parent_id" text NOT NULL,
	"student_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"slug" text NOT NULL UNIQUE,
	"tier_rank" integer DEFAULT 0 NOT NULL,
	"name_ar" text NOT NULL,
	"name_en" text NOT NULL,
	"description_ar" text,
	"description_en" text,
	"monthly_price_omr" integer DEFAULT 0 NOT NULL,
	"yearly_monthly_price_omr" integer DEFAULT 0 NOT NULL,
	"monthly_price_egp" integer DEFAULT 0 NOT NULL,
	"yearly_monthly_price_egp" integer DEFAULT 0 NOT NULL,
	"max_students" integer,
	"max_storage_bytes" bigint,
	"max_groups" integer,
	"trial_days" integer DEFAULT 0 NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "promo_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL UNIQUE,
	"plan_id" uuid NOT NULL,
	"duration_days" integer NOT NULL,
	"max_uses" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_bank_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"subject" text,
	"grade_id" uuid,
	"difficulty" text DEFAULT 'medium' NOT NULL,
	"tags" jsonb DEFAULT '[]' NOT NULL,
	"question_type" "question_type" DEFAULT 'MCQ'::"question_type" NOT NULL,
	"prompt" text DEFAULT '' NOT NULL,
	"options" jsonb,
	"correct_answer" text NOT NULL,
	"explanation" text,
	"points" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qbank_points_positive_chk" CHECK ("points" > 0),
	CONSTRAINT "qbank_difficulty_chk" CHECK ("difficulty" IN ('easy', 'medium', 'hard'))
);
--> statement-breakpoint
CREATE TABLE "quiz_attempt_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"quiz_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"group_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"question_order" jsonb NOT NULL,
	"option_orders" jsonb,
	"submitted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "quiz_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"quiz_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"group_id" uuid NOT NULL,
	"session_id" uuid,
	"score" integer NOT NULL,
	"max_score" integer NOT NULL,
	"answers_json" jsonb NOT NULL,
	"pending" boolean DEFAULT false NOT NULL,
	"written_grades" jsonb,
	"started_at" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attempt_score_sane_chk" CHECK ("score" >= 0 AND "max_score" >= 1 AND "score" <= "max_score")
);
--> statement-breakpoint
CREATE TABLE "quiz_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"quiz_id" uuid NOT NULL,
	"question_type" "question_type" DEFAULT 'MCQ'::"question_type" NOT NULL,
	"prompt" text DEFAULT '' NOT NULL,
	"image_key" text,
	"options" jsonb,
	"correct_answer" text NOT NULL,
	"explanation" text,
	"points" integer DEFAULT 1 NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "quiz_points_positive_chk" CHECK ("points" > 0)
);
--> statement-breakpoint
CREATE TABLE "quizzes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"lesson_id" uuid,
	"module_id" uuid,
	"course_id" uuid,
	"title" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"time_limit_minutes" integer,
	"shuffle_questions" boolean DEFAULT false NOT NULL,
	"shuffle_options" boolean DEFAULT false NOT NULL,
	"max_attempts" integer,
	CONSTRAINT "quiz_target_chk" CHECK (("lesson_id" IS NOT NULL)::int + ("module_id" IS NOT NULL)::int + ("course_id" IS NOT NULL)::int = 1),
	CONSTRAINT "quiz_time_limit_chk" CHECK ("time_limit_minutes" IS NULL OR "time_limit_minutes" >= 1),
	CONSTRAINT "quiz_max_attempts_chk" CHECK ("max_attempts" IS NULL OR "max_attempts" >= 1)
);
--> statement-breakpoint
CREATE TABLE "semesters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_claim_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL UNIQUE,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_by_admin_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"occasion" text NOT NULL,
	"plan_slug" text NOT NULL,
	"reference_id" text,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_followups" (
	"teacher_id" text PRIMARY KEY,
	"status" text DEFAULT 'NONE' NOT NULL,
	"note" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_gifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"plan_id" uuid NOT NULL,
	"plan_slug" text NOT NULL,
	"tier_rank" integer NOT NULL,
	"plan_name_ar" text NOT NULL,
	"plan_name_en" text NOT NULL,
	"duration_days" integer NOT NULL,
	"source" text NOT NULL,
	"source_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_grades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"grade_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"giver_teacher_id" text NOT NULL,
	"taker_teacher_id" text NOT NULL UNIQUE,
	"referral_code" text NOT NULL,
	"status" text DEFAULT 'PENDING_GROUP' NOT NULL,
	"rewarded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"plan_id" uuid,
	"plan_slug" text NOT NULL,
	"tier_rank" integer DEFAULT 0 NOT NULL,
	"plan_name_ar" text NOT NULL,
	"plan_name_en" text NOT NULL,
	"price_paid" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'OMR' NOT NULL,
	"billing_cycle" text DEFAULT 'MONTHLY' NOT NULL,
	"max_students" integer,
	"max_storage_bytes" bigint,
	"max_groups" integer,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone,
	"source" text DEFAULT 'ADMIN_PAID' NOT NULL,
	"gifts_applied_in_cycle" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text,
	"role" text,
	"event" text NOT NULL,
	"entity_id" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"phone_number" text,
	"phone_number_verified" boolean DEFAULT false,
	"image" text,
	"role" "role" DEFAULT 'STUDENT'::"role" NOT NULL,
	"admin_role_id" uuid,
	"landing_slug" text,
	"landing_bio" text,
	"country" "country" DEFAULT 'OM'::"country" NOT NULL,
	"course_focus" "course_type" DEFAULT 'ACADEMIC'::"course_type",
	"onboarding_completed_at" timestamp with time zone,
	"referral_code" text,
	"landing_banner" text,
	"landing_theme" jsonb,
	"landing_published" boolean DEFAULT false NOT NULL,
	"is_top_teacher" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"date_of_birth" date,
	"monitoring_code" varchar(8),
	"subject_category_id" uuid,
	"grade_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" ("user_id");--> statement-breakpoint
CREATE INDEX "audit_created_idx" ON "audit_logs" ("created_at");--> statement-breakpoint
CREATE INDEX "audit_target_idx" ON "audit_logs" ("target_type");--> statement-breakpoint
CREATE INDEX "audit_actor_idx" ON "audit_logs" ("actor_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_verification_code_idx" ON "certificates" ("verification_code");--> statement-breakpoint
CREATE INDEX "certificates_teacher_idx" ON "certificates" ("teacher_id");--> statement-breakpoint
CREATE INDEX "certificates_student_idx" ON "certificates" ("student_id");--> statement-breakpoint
CREATE INDEX "certificates_group_idx" ON "certificates" ("group_id");--> statement-breakpoint
CREATE INDEX "course_teacher_idx" ON "courses" ("teacher_id");--> statement-breakpoint
CREATE INDEX "course_deleted_published_idx" ON "courses" ("deleted_at","is_published");--> statement-breakpoint
CREATE INDEX "course_grade_idx" ON "courses" ("grade_id");--> statement-breakpoint
CREATE INDEX "course_category_idx" ON "courses" ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_entry_code_student_idx" ON "group_entry_code_uses" ("entry_code_id","student_id");--> statement-breakpoint
CREATE INDEX "entry_code_use_student_idx" ON "group_entry_code_uses" ("student_id");--> statement-breakpoint
CREATE INDEX "entry_code_group_idx" ON "group_entry_codes" ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_group_homework_access_idx" ON "group_homework_access" ("group_id","homework_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_group_lesson_idx" ON "group_lesson_access" ("group_id","lesson_id");--> statement-breakpoint
CREATE INDEX "group_lesson_lesson_idx" ON "group_lesson_access" ("lesson_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_group_quiz_idx" ON "group_quiz_access" ("group_id","quiz_id");--> statement-breakpoint
CREATE INDEX "group_quiz_quiz_idx" ON "group_quiz_access" ("quiz_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_group_student_idx" ON "group_students" ("group_id","student_id");--> statement-breakpoint
CREATE INDEX "group_student_student_idx" ON "group_students" ("student_id");--> statement-breakpoint
CREATE INDEX "group_student_joined_at_idx" ON "group_students" ("joined_at");--> statement-breakpoint
CREATE UNIQUE INDEX "groups_join_code_active_idx" ON "groups" ("join_code") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "group_course_idx" ON "groups" ("course_id");--> statement-breakpoint
CREATE INDEX "homework_lesson_idx" ON "homework" ("lesson_id");--> statement-breakpoint
CREATE INDEX "homework_group_idx" ON "homework" ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_homework_submission_idx" ON "homework_submissions" ("homework_id","group_id","student_id");--> statement-breakpoint
CREATE INDEX "homework_sub_group_idx" ON "homework_submissions" ("group_id");--> statement-breakpoint
CREATE INDEX "homework_sub_student_idx" ON "homework_submissions" ("student_id");--> statement-breakpoint
CREATE INDEX "inbox_user_created_idx" ON "inbox_notifications" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "inbox_user_read_idx" ON "inbox_notifications" ("user_id","read_at");--> statement-breakpoint
CREATE INDEX "attachment_lesson_idx" ON "lesson_attachments" ("lesson_id");--> statement-breakpoint
CREATE INDEX "attachment_group_idx" ON "lesson_attachments" ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_lesson_attendance_idx" ON "lesson_attendance" ("lesson_id","student_id");--> statement-breakpoint
CREATE INDEX "attendance_student_idx" ON "lesson_attendance" ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_lesson_completion_idx" ON "lesson_completions" ("lesson_id","student_id");--> statement-breakpoint
CREATE INDEX "completion_student_idx" ON "lesson_completions" ("student_id");--> statement-breakpoint
CREATE INDEX "lesson_module_idx" ON "lessons" ("module_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_live_session_join_idx" ON "live_session_joins" ("session_id","student_id");--> statement-breakpoint
CREATE INDEX "live_session_joins_student_idx" ON "live_session_joins" ("student_id");--> statement-breakpoint
CREATE INDEX "live_sessions_group_idx" ON "live_sessions" ("group_id");--> statement-breakpoint
CREATE INDEX "live_sessions_teacher_idx" ON "live_sessions" ("teacher_id");--> statement-breakpoint
CREATE INDEX "live_sessions_starts_at_idx" ON "live_sessions" ("starts_at");--> statement-breakpoint
CREATE INDEX "manual_grade_col_group_idx" ON "manual_grade_columns" ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_manual_grade_cell_idx" ON "manual_grade_values" ("column_id","student_id");--> statement-breakpoint
CREATE INDEX "manual_grade_student_idx" ON "manual_grade_values" ("student_id");--> statement-breakpoint
CREATE INDEX "module_course_idx" ON "modules" ("course_id");--> statement-breakpoint
CREATE INDEX "notification_created_idx" ON "notifications" ("created_at");--> statement-breakpoint
CREATE INDEX "parent_reports_child_idx" ON "parent_reports" ("parent_id","student_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "parent_students_pair" ON "parent_students" ("parent_id","student_id");--> statement-breakpoint
CREATE INDEX "parent_students_student_idx" ON "parent_students" ("student_id");--> statement-breakpoint
CREATE INDEX "plans_public_order_idx" ON "plans" ("is_public","display_order");--> statement-breakpoint
CREATE INDEX "qbank_teacher_idx" ON "question_bank_items" ("teacher_id");--> statement-breakpoint
CREATE INDEX "qbank_teacher_grade_idx" ON "question_bank_items" ("teacher_id","grade_id");--> statement-breakpoint
CREATE INDEX "qbank_teacher_difficulty_idx" ON "question_bank_items" ("teacher_id","difficulty");--> statement-breakpoint
CREATE INDEX "quiz_attempt_session_lookup_idx" ON "quiz_attempt_sessions" ("student_id","group_id","quiz_id");--> statement-breakpoint
CREATE INDEX "quiz_attempt_session_quiz_idx" ON "quiz_attempt_sessions" ("quiz_id");--> statement-breakpoint
CREATE INDEX "attempt_student_group_idx" ON "quiz_attempts" ("student_id","group_id");--> statement-breakpoint
CREATE INDEX "attempt_quiz_idx" ON "quiz_attempts" ("quiz_id");--> statement-breakpoint
CREATE INDEX "question_quiz_idx" ON "quiz_questions" ("quiz_id");--> statement-breakpoint
CREATE INDEX "quiz_lesson_idx" ON "quizzes" ("lesson_id");--> statement-breakpoint
CREATE INDEX "quiz_module_idx" ON "quizzes" ("module_id");--> statement-breakpoint
CREATE INDEX "quiz_course_idx" ON "quizzes" ("course_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" ("user_id");--> statement-breakpoint
CREATE INDEX "session_expires_idx" ON "session" ("expires_at");--> statement-breakpoint
CREATE INDEX "teacher_claim_tokens_user_idx" ON "teacher_claim_tokens" ("user_id");--> statement-breakpoint
CREATE INDEX "teacher_claim_tokens_expires_idx" ON "teacher_claim_tokens" ("expires_at");--> statement-breakpoint
CREATE INDEX "teacher_discounts_teacher_occasion_idx" ON "teacher_discounts" ("teacher_id","occasion");--> statement-breakpoint
CREATE INDEX "teacher_gifts_teacher_idx" ON "teacher_gifts" ("teacher_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_teacher_grade_idx" ON "teacher_grades" ("teacher_id","grade_id");--> statement-breakpoint
CREATE INDEX "teacher_referrals_giver_idx" ON "teacher_referrals" ("giver_teacher_id");--> statement-breakpoint
CREATE INDEX "teacher_subs_teacher_ends_idx" ON "teacher_subscriptions" ("teacher_id","ends_at");--> statement-breakpoint
CREATE INDEX "usage_events_created_idx" ON "usage_events" ("created_at");--> statement-breakpoint
CREATE INDEX "usage_events_user_created_idx" ON "usage_events" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "usage_events_event_created_idx" ON "usage_events" ("event","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_email_active_idx" ON "user" ("email") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_phone_number_active_idx" ON "user" ("phone_number") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_landing_slug_active_idx" ON "user" ("landing_slug") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_referral_code_active_idx" ON "user" ("referral_code") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "user_monitoring_code_active_idx" ON "user" ("monitoring_code") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "user_role_idx" ON "user" ("role");--> statement-breakpoint
CREATE INDEX "user_deleted_idx" ON "user" ("deleted_at");--> statement-breakpoint
CREATE INDEX "user_grade_idx" ON "user" ("grade_id");--> statement-breakpoint
CREATE INDEX "user_subject_category_idx" ON "user" ("subject_category_id");--> statement-breakpoint
CREATE INDEX "user_landing_published_idx" ON "user" ("landing_published");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");--> statement-breakpoint
CREATE INDEX "verification_expires_idx" ON "verification" ("expires_at");--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_user_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_course_id_courses_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_grade_id_grades_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_category_id_categories_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "group_entry_code_uses" ADD CONSTRAINT "group_entry_code_uses_entry_code_id_group_entry_codes_id_fkey" FOREIGN KEY ("entry_code_id") REFERENCES "group_entry_codes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_entry_code_uses" ADD CONSTRAINT "group_entry_code_uses_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_entry_codes" ADD CONSTRAINT "group_entry_codes_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_homework_access" ADD CONSTRAINT "group_homework_access_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_homework_access" ADD CONSTRAINT "group_homework_access_homework_id_homework_id_fkey" FOREIGN KEY ("homework_id") REFERENCES "homework"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_lesson_access" ADD CONSTRAINT "group_lesson_access_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_lesson_access" ADD CONSTRAINT "group_lesson_access_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_quiz_access" ADD CONSTRAINT "group_quiz_access_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_quiz_access" ADD CONSTRAINT "group_quiz_access_quiz_id_quizzes_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_students" ADD CONSTRAINT "group_students_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_students" ADD CONSTRAINT "group_students_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_course_id_courses_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "homework" ADD CONSTRAINT "homework_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "homework" ADD CONSTRAINT "homework_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "homework_submissions" ADD CONSTRAINT "homework_submissions_homework_id_homework_id_fkey" FOREIGN KEY ("homework_id") REFERENCES "homework"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "homework_submissions" ADD CONSTRAINT "homework_submissions_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "homework_submissions" ADD CONSTRAINT "homework_submissions_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "inbox_notifications" ADD CONSTRAINT "inbox_notifications_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_attachments" ADD CONSTRAINT "lesson_attachments_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_attachments" ADD CONSTRAINT "lesson_attachments_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_attendance" ADD CONSTRAINT "lesson_attendance_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_attendance" ADD CONSTRAINT "lesson_attendance_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_completions" ADD CONSTRAINT "lesson_completions_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_completions" ADD CONSTRAINT "lesson_completions_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_module_id_modules_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_session_joins" ADD CONSTRAINT "live_session_joins_session_id_live_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "live_sessions"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_session_joins" ADD CONSTRAINT "live_session_joins_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "manual_grade_columns" ADD CONSTRAINT "manual_grade_columns_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "manual_grade_values" ADD CONSTRAINT "manual_grade_values_column_id_manual_grade_columns_id_fkey" FOREIGN KEY ("column_id") REFERENCES "manual_grade_columns"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "manual_grade_values" ADD CONSTRAINT "manual_grade_values_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "modules" ADD CONSTRAINT "modules_course_id_courses_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "parent_reports" ADD CONSTRAINT "parent_reports_parent_id_user_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "parent_reports" ADD CONSTRAINT "parent_reports_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "parent_students" ADD CONSTRAINT "parent_students_parent_id_user_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "parent_students" ADD CONSTRAINT "parent_students_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_plan_id_plans_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_grade_id_grades_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempt_sessions" ADD CONSTRAINT "quiz_attempt_sessions_quiz_id_quizzes_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempt_sessions" ADD CONSTRAINT "quiz_attempt_sessions_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempt_sessions" ADD CONSTRAINT "quiz_attempt_sessions_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_quiz_id_quizzes_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_session_id_quiz_attempt_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quiz_attempt_sessions"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_quiz_id_quizzes_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_lesson_id_lessons_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_module_id_modules_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_course_id_courses_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_claim_tokens" ADD CONSTRAINT "teacher_claim_tokens_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_claim_tokens" ADD CONSTRAINT "teacher_claim_tokens_created_by_admin_id_user_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "teacher_discounts" ADD CONSTRAINT "teacher_discounts_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_followups" ADD CONSTRAINT "teacher_followups_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_followups" ADD CONSTRAINT "teacher_followups_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "teacher_gifts" ADD CONSTRAINT "teacher_gifts_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_gifts" ADD CONSTRAINT "teacher_gifts_plan_id_plans_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_grades" ADD CONSTRAINT "teacher_grades_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_grades" ADD CONSTRAINT "teacher_grades_grade_id_grades_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_referrals" ADD CONSTRAINT "teacher_referrals_giver_teacher_id_user_id_fkey" FOREIGN KEY ("giver_teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_referrals" ADD CONSTRAINT "teacher_referrals_taker_teacher_id_user_id_fkey" FOREIGN KEY ("taker_teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_subscriptions" ADD CONSTRAINT "teacher_subscriptions_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_subscriptions" ADD CONSTRAINT "teacher_subscriptions_plan_id_plans_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_admin_role_id_admin_roles_id_fkey" FOREIGN KEY ("admin_role_id") REFERENCES "admin_roles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_subject_category_id_categories_id_fkey" FOREIGN KEY ("subject_category_id") REFERENCES "categories"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_grade_id_grades_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE SET NULL;