import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NutritionModule } from '../nutrition/nutrition.module';
import { TrainingModule } from '../training/training.module';
import { CoachTrainingTools } from './coach-training';
import { CoachCardTools } from './coach-cards';
import { ProgrammesModule } from '../programmes/programmes.module';
import { AiCoreModule } from './ai-core.module';
import { AI_CHAT_MODELS, AiChatController, AiChatService } from './ai-chat';
import { AnthropicChat, OpenAiChat } from './chat-providers';

/** LP-54: the AI chat, on the person's diary, through the AI tiers (spec 053). */
@Module({
  imports: [MongooseModule.forFeature(AI_CHAT_MODELS), AiCoreModule, NutritionModule, TrainingModule, ProgrammesModule],
  controllers: [AiChatController],
  providers: [AiChatService, CoachTrainingTools, CoachCardTools, AnthropicChat, OpenAiChat],
  exports: [AiChatService],
})
export class AiChatModule {}
