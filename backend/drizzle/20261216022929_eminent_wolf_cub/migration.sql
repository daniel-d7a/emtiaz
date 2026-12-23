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
CREATE INDEX "teacher_claim_tokens_user_idx" ON "teacher_claim_tokens" ("user_id");--> statement-breakpoint
CREATE INDEX "teacher_claim_tokens_expires_idx" ON "teacher_claim_tokens" ("expires_at");--> statement-breakpoint
ALTER TABLE "teacher_claim_tokens" ADD CONSTRAINT "teacher_claim_tokens_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "teacher_claim_tokens" ADD CONSTRAINT "teacher_claim_tokens_created_by_admin_id_user_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "user"("id") ON DELETE SET NULL;