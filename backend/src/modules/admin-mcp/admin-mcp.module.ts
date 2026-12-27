import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { StorageModule } from '../storage/storage.module';
import { TeacherModule } from '../teacher/teacher.module';
import { AdminMcpController } from './admin-mcp.controller';
import { AdminMcpAuthGuard } from './admin-mcp.guard';
import { AdminMcpService } from './admin-mcp.service';

@Module({
  imports: [AdminModule, OnboardingModule, StorageModule, TeacherModule],
  controllers: [AdminMcpController],
  providers: [AdminMcpAuthGuard, AdminMcpService],
  exports: [AdminMcpService],
})
export class AdminMcpModule {}
