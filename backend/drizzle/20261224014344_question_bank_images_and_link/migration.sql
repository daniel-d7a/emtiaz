ALTER TABLE "question_bank_items" ADD COLUMN "image_key" text;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "bank_item_id" uuid;--> statement-breakpoint
CREATE INDEX "question_bank_item_idx" ON "quiz_questions" ("bank_item_id");--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_bank_item_id_question_bank_items_id_fkey" FOREIGN KEY ("bank_item_id") REFERENCES "question_bank_items"("id") ON DELETE SET NULL;