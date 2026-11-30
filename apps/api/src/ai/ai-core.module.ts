import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../auth/schemas/user.schema';
import { AI_CORE_MODELS, AiCoreController, AiCoreService } from './ai-core';

/** Spec 053: tiers, AI settings and usage, read by every AI feature (the meal guess, the chat). */
@Module({
  imports: [MongooseModule.forFeature([...AI_CORE_MODELS, { name: User.name, schema: UserSchema }])],
  controllers: [AiCoreController],
  providers: [AiCoreService],
  exports: [AiCoreService],
})
export class AiCoreModule {}
