import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { PublicController } from './public.controller';

@Module({
  imports: [StorageModule, ReviewsModule, AnalyticsModule],
  controllers: [PublicController],
})
export class PublicModule {}
