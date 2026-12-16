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
ALTER TABLE "quiz_attempts" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "time_limit_minutes" integer;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "shuffle_questions" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "shuffle_options" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "max_attempts" integer;--> statement-breakpoint
CREATE INDEX "qbank_teacher_idx" ON "question_bank_items" ("teacher_id");--> statement-breakpoint
CREATE INDEX "qbank_teacher_grade_idx" ON "question_bank_items" ("teacher_id","grade_id");--> statement-breakpoint
CREATE INDEX "qbank_teacher_difficulty_idx" ON "question_bank_items" ("teacher_id","difficulty");--> statement-breakpoint
CREATE INDEX "quiz_attempt_session_lookup_idx" ON "quiz_attempt_sessions" ("student_id","group_id","quiz_id");--> statement-breakpoint
CREATE INDEX "quiz_attempt_session_quiz_idx" ON "quiz_attempt_sessions" ("quiz_id");--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_grade_id_grades_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempt_sessions" ADD CONSTRAINT "quiz_attempt_sessions_quiz_id_quizzes_id_fkey" FOREIGN KEY ("quiz_id") REFERENCES "quizzes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempt_sessions" ADD CONSTRAINT "quiz_attempt_sessions_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempt_sessions" ADD CONSTRAINT "quiz_attempt_sessions_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_session_id_quiz_attempt_sessions_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quiz_attempt_sessions"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quiz_time_limit_chk" CHECK ("time_limit_minutes" IS NULL OR "time_limit_minutes" >= 1);--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quiz_max_attempts_chk" CHECK ("max_attempts" IS NULL OR "max_attempts" >= 1);