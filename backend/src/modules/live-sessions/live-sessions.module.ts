import { forwardRef, Module } from '@nestjs/common';
import { TeacherModule } from '../teacher/teacher.module';
import { AdminGoogleIntegrationController } from './admin-google-integration.controller';
import { GoogleMeetApiClient } from './google-meet-api.client';
import { GoogleOAuthService } from './google-oauth.service';
import { GoogleRecordingDiscoveryService } from './google-recording-discovery.service';
import { LiveSessionsController } from './live-sessions.controller';
import { LiveSessionsService } from './live-sessions.service';
import { RecordingSyncService } from './recording-sync.service';
import { GoogleDriveVideoProvider, VIDEO_PROVIDER } from './video-provider';

@Module({
  imports: [forwardRef(() => TeacherModule)],
  controllers: [LiveSessionsController, AdminGoogleIntegrationController],
  providers: [
    LiveSessionsService,
    GoogleOAuthService,
    GoogleMeetApiClient,
    GoogleDriveVideoProvider,
    { provide: VIDEO_PROVIDER, useExisting: GoogleDriveVideoProvider },
    GoogleRecordingDiscoveryService,
    RecordingSyncService,
  ],
  exports: [
    LiveSessionsService,
    GoogleOAuthService,
    GoogleMeetApiClient,
    RecordingSyncService,
  ],
})
export class LiveSessionsModule {}
