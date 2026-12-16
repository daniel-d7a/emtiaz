import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import {
  CreateQuestionBankItemDto,
  ImportFromQuestionBankDto,
  UpdateQuestionBankItemDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { QuestionBankService } from './question-bank.service';

@Controller()
export class QuestionBankController {
  constructor(private readonly questionBank: QuestionBankService) {}

  @Get('api/teacher/question-bank')
  @Roles('TEACHER')
  list(
    @Req() req: Request,
    @Query('search') search?: string,
    @Query('subject') subject?: string,
    @Query('gradeId') gradeId?: string,
    @Query('difficulty') difficulty?: string,
    @Query('tag') tag?: string,
  ) {
    return this.questionBank.list(req.user!.id, {
      search,
      subject,
      gradeId,
      difficulty,
      tag,
    });
  }

  @Post('api/teacher/question-bank')
  @Roles('TEACHER')
  create(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateQuestionBankItemDto))
    dto: z.infer<typeof CreateQuestionBankItemDto>,
  ) {
    return this.questionBank.create(req.user!.id, dto);
  }

  @Patch('api/teacher/question-bank/:id')
  @Roles('TEACHER')
  update(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBodyPipe(UpdateQuestionBankItemDto))
    dto: z.infer<typeof UpdateQuestionBankItemDto>,
  ) {
    return this.questionBank.update(req.user!.id, id, dto);
  }

  @Delete('api/teacher/question-bank/:id')
  @Roles('TEACHER')
  remove(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.questionBank.remove(req.user!.id, id);
  }

  @Post('api/teacher/quizzes/:quizId/import-from-bank')
  @Roles('TEACHER')
  importFromBank(
    @Req() req: Request,
    @Param('quizId', ParseUUIDPipe) quizId: string,
    @Body(new ZodBodyPipe(ImportFromQuestionBankDto))
    dto: z.infer<typeof ImportFromQuestionBankDto>,
  ) {
    return this.questionBank.importFromBank(req.user!.id, quizId, dto);
  }
}
