import { forwardRef, Module } from '@nestjs/common';
import { StudentController } from './student.controller';
import { StudentService } from './student.service';
import { StudentDashboardService } from './student-dashboard.service';
import { StudentCurriculumService } from './student-curriculum.service';
import { StudentAssessmentsService } from './student-assessments.service';
import { StorageModule } from '../storage/storage.module';
import { AdminModule } from '../admin/admin.module';

@Module({
  imports: [StorageModule, forwardRef(() => AdminModule)],
  controllers: [StudentController],
  providers: [
    StudentService,
    StudentDashboardService,
    StudentCurriculumService,
    StudentAssessmentsService,
  ],
  exports: [StudentService],
})
export class StudentModule {}
