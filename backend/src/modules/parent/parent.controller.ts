import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { ParentLinkDto, ZodBodyPipe } from '../../lib/schemas';
import { ParentService } from './parent.service';

const ParentReportQueryDto = z.object({
  period: z.enum(['week', 'month']).default('week'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')
    .refine((value) => {
      const [y, m, d] = value.split('-').map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      return (
        parsed.getUTCFullYear() === y &&
        parsed.getUTCMonth() === m - 1 &&
        parsed.getUTCDate() === d
      );
    }, 'date must be a valid calendar date')
    .optional(),
});

@Controller()
export class ParentController {
  constructor(private readonly parents: ParentService) {}

  @Post('api/parent/link')
  @Roles('PARENT')
  link(@Req() req: Request, @Body(new ZodBodyPipe(ParentLinkDto)) dto: z.infer<typeof ParentLinkDto>) {
    return this.parents.linkByCode(req.user!.id, dto.monitoringCode);
  }

  @Get('api/parent/students')
  @Roles('PARENT')
  students(@Req() req: Request) {
    return this.parents.myStudents(req.user!.id);
  }

  @Delete('api/parent/students/:studentId')
  @Roles('PARENT')
  unlink(@Req() req: Request, @Param('studentId') studentId: string) {
    return this.parents.unlink(req.user!.id, studentId);
  }

  @Get('api/parent/students/:studentId/report')
  @Roles('PARENT')
  report(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Query(new ZodBodyPipe(ParentReportQueryDto)) query: z.infer<typeof ParentReportQueryDto>,
  ) {
    return this.parents.getChildPeriodReport(req.user!.id, studentId, query.period, query.date);
  }

  @Get('api/parent/students/:studentId/groups/:groupId/grades')
  @Roles('PARENT')
  grades(
    @Req() req: Request,
    @Param('studentId') studentId: string,
    @Param('groupId') groupId: string,
  ) {
    return this.parents.grades(req.user!.id, studentId, groupId);
  }

  @Get('api/parent/children/:studentId/homework')
  @Roles('PARENT')
  childHomework(
    @Req() req: Request,
    @Param('studentId') studentId: string,
  ) {
    return this.parents.getChildHomework(req.user!.id, studentId);
  }

  @Get('api/parent/students/:studentId/homework')
  @Roles('PARENT')
  studentHomework(
    @Req() req: Request,
    @Param('studentId') studentId: string,
  ) {
    return this.parents.getChildHomework(req.user!.id, studentId);
  }
}
