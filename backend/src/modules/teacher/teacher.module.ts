import { forwardRef, Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { AdminModule } from '../admin/admin.module';
import { TeacherController } from './teacher.controller';
import { TeacherAssessmentsController } from './teacher-assessments.controller';
import { TeacherGroupsController } from './teacher-groups.controller';
import { TeacherGradebookController } from './teacher-gradebook.controller';
import { TeacherService } from './teacher.service';
import { TeacherCoursesService } from './teacher-courses.service';
import { TeacherAssessmentsService } from './teacher-assessments.service';
import { TeacherGroupsService } from './teacher-groups.service';
import { TeacherGradebookService } from './teacher-gradebook.service';
import { TeacherEntitlementsService } from './teacher-entitlements.service';
import { TeacherUsageService } from './teacher-usage.service';
import { TeacherPlansService } from './teacher-plans.service';
import { TeacherRewardsService } from './teacher-rewards.service';

@Module({
  imports: [forwardRef(() => StorageModule), forwardRef(() => AdminModule)],
  controllers: [
    TeacherController,
    TeacherAssessmentsController,
    TeacherGroupsController,
    TeacherGradebookController,
  ],
  providers: [
    TeacherService,
    TeacherCoursesService,
    TeacherAssessmentsService,
    TeacherGroupsService,
    TeacherGradebookService,
    TeacherEntitlementsService,
    TeacherUsageService,
    TeacherPlansService,
    TeacherRewardsService,
  ],
  exports: [TeacherService, TeacherEntitlementsService],
})
export class TeacherModule {}
