import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NutritionModule } from '../nutrition/nutrition.module';
import { AiCoreModule } from './ai-core.module';
import { AI_CHAT_MODELS, AiChatController, AiChatService } from './ai-chat';
import { AnthropicChat, OpenAiChat } from './chat-providers';

/** LP-54: the AI chat, on the person's diary, through the AI tiers (spec 053). */
@Module({
  imports: [MongooseModule.forFeature(AI_CHAT_MODELS), AiCoreModule, NutritionModule],
  controllers: [AiChatController],
  providers: [AiChatService, AnthropicChat, OpenAiChat],
  exports: [AiChatService],
})
export class AiChatModule {}
