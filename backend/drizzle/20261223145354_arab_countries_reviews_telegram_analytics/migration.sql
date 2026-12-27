CREATE TABLE "teacher_notification_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"event_type" text NOT NULL,
	"channel" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"student_id" text,
	"author_name" text NOT NULL,
	"author_role" text DEFAULT 'STUDENT' NOT NULL,
	"rating" integer NOT NULL,
	"comment" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_reviews_rating_chk" CHECK ("rating" >= 1 AND "rating" <= 5)
);
--> statement-breakpoint
CREATE TABLE "telegram_link_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"purpose" text DEFAULT 'USER_DM' NOT NULL,
	"group_id" uuid,
	"code" text NOT NULL UNIQUE,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"teacher_id" text NOT NULL,
	"group_id" uuid,
	"chat_id" text NOT NULL,
	"chat_type" text DEFAULT 'group' NOT NULL,
	"title" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_settings" ADD COLUMN "telegram_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "monthly_price_usd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "yearly_monthly_price_usd" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "landing_video_url" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_seen_changelog_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "telegram_chat_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "telegram_username" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "telegram_linked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "signup_source" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "signup_medium" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "signup_campaign" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "signup_landing_page" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "signup_referrer" text;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "country" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "country" SET DATA TYPE text USING "country"::text;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "country" SET DEFAULT 'OM';--> statement-breakpoint
ALTER TABLE "grades" ALTER COLUMN "country" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "grades" ALTER COLUMN "country" SET DATA TYPE text USING "country"::text;--> statement-breakpoint
ALTER TABLE "grades" ALTER COLUMN "country" SET DEFAULT 'OM';--> statement-breakpoint
CREATE UNIQUE INDEX "teacher_notif_rule_unique_idx" ON "teacher_notification_rules" ("teacher_id","event_type","channel");--> statement-breakpoint
CREATE INDEX "teacher_notif_rule_teacher_idx" ON "teacher_notification_rules" ("teacher_id");--> statement-breakpoint
CREATE INDEX "teacher_reviews_teacher_status_idx" ON "teacher_reviews" ("teacher_id","status");--> statement-breakpoint
CREATE INDEX "teacher_reviews_student_idx" ON "teacher_reviews" ("student_id");--> statement-breakpoint
CREATE INDEX "telegram_link_tokens_user_idx" ON "telegram_link_tokens" ("user_id");--> statement-breakpoint
CREATE INDEX "telegram_link_tokens_expires_idx" ON "telegram_link_tokens" ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_targets_teacher_chat_idx" ON "telegram_targets" ("teacher_id","chat_id");--> statement-breakpoint
CREATE INDEX "telegram_targets_group_idx" ON "telegram_targets" ("group_id");--> statement-breakpoint
ALTER TABLE "teacher_notification_rules" ADD CONSTRAINT "teacher_notification_rules_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_reviews" ADD CONSTRAINT "teacher_reviews_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_reviews" ADD CONSTRAINT "teacher_reviews_student_id_user_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "telegram_link_tokens" ADD CONSTRAINT "telegram_link_tokens_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "telegram_link_tokens" ADD CONSTRAINT "telegram_link_tokens_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "telegram_targets" ADD CONSTRAINT "telegram_targets_teacher_id_user_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "telegram_targets" ADD CONSTRAINT "telegram_targets_group_id_groups_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE;--> statement-breakpoint
DROP TYPE "country";--> statement-breakpoint
UPDATE "plans" SET "monthly_price_usd" = 12, "yearly_monthly_price_usd" = 10 WHERE "slug" = 'early-bird' AND "monthly_price_usd" = 0;--> statement-breakpoint
UPDATE "plans" SET "monthly_price_usd" = 25, "yearly_monthly_price_usd" = 19 WHERE "slug" = 'pro' AND "monthly_price_usd" = 0;--> statement-breakpoint
UPDATE "plans" SET "monthly_price_usd" = 65, "yearly_monthly_price_usd" = 49 WHERE "slug" = 'ultimate' AND "monthly_price_usd" = 0;
