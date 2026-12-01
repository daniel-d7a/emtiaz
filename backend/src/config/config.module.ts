import { Global, Module } from '@nestjs/common';
import { AppConfig, config } from './env';

@Global()
@Module({
  providers: [
    {
      provide: AppConfig,
      useValue: config,
    },
  ],
  exports: [AppConfig],
})
export class ConfigModule {}
