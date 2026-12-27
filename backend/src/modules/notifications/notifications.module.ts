import { Global, Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { MockWhatsAppSender } from './mock-whatsapp.sender';
import { WhatsAppCloudSender, whatsappCloudConfigured } from './whatsapp-cloud.sender';
import { WHATSAPP_SENDER } from './whatsapp-sender';
import { EMAIL_SENDER } from './email-sender';
import { MockEmailSender } from './mock-email.sender';
import { WebhookEmailSender, emailWebhookConfigured } from './webhook-email.sender';
import { ResendEmailSender, resendConfigured } from './resend-email.sender';
import { NotificationSettingsService } from './notification-settings.service';
import { InboxController } from './inbox.controller';
import { MonthlySummaryService } from './monthly-summary.service';
import { TelegramSender } from './telegram.sender';
import { TelegramService } from './telegram.service';
import { NotificationDispatcherService } from './notification-dispatcher.service';
import { TelegramController } from './telegram.controller';
import { StudentModule } from '../student/student.module';

@Global()
@Module({
  imports: [StudentModule],
  controllers: [InboxController, TelegramController],
  providers: [
    {
      provide: WHATSAPP_SENDER,
      useClass: whatsappCloudConfigured() ? WhatsAppCloudSender : MockWhatsAppSender,
    },
    {
      provide: EMAIL_SENDER,
      useClass: resendConfigured()
        ? ResendEmailSender
        : emailWebhookConfigured()
          ? WebhookEmailSender
          : MockEmailSender,
    },
    NotificationSettingsService,
    NotificationsService,
    TelegramSender,
    TelegramService,
    NotificationDispatcherService,
    MonthlySummaryService,
  ],
  exports: [
    NotificationsService,
    NotificationSettingsService,
    TelegramSender,
    TelegramService,
    NotificationDispatcherService,
    MonthlySummaryService,
  ],
})
export class NotificationsModule {}
