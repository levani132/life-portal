import { NutritionModule } from '../nutrition/nutrition.module';
import { MediaModule } from '../media/media.module';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RequireModule } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { PostsModule } from '../posts/posts.module';
import { SocialModule, SocialNoStore } from '../social/social.module';
import {
  MuteDto,
  OpenConversationDto,
  PageQueryDto,
  SendMessageDto,
  ForwardMessageDto,
  ShareScanDto,
  SyncDto, OnlineSettingDto, CreateGroupDto, UpdateGroupDto, AddMembersDto, ReactionDto } from './messages.dto';
import {
  Conversation,
  ConversationSchema,
  Message,
  MessageSchema,
} from './messages.schemas';
import { MessagesService } from './messages.service';
import { AsPerson, ForPages } from '../auth/acting';
import type { AuthenticatedUser } from '../auth/jwt.strategy';

/** Every route needs `messages`; every response is private and uncached (spec FR-025). */
@RequireModule('messages')
@UseInterceptors(SocialNoStore)
// Spec 040: a page has its own conversations; who it may write to is `canMessage()`'s rule.
@ForPages()
@Controller('messages')
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('conversations') inbox(@CurrentUser('userId') userId: string) {
    return this.messages.inbox(userId);
  }
  /**
   * Live presence: whether the caller shows when they are online, and which of the people they
   * chat with are online now (both showing it). Always as the person, never as a page.
   */
  @AsPerson()
  @Get('presence') presence(@CurrentUser('actorId') actorId: string, @CurrentUser('userId') userId: string) {
    return this.messages.presence(actorId ?? userId);
  }
  @AsPerson()
  @Put('online') online(@CurrentUser('actorId') actorId: string, @CurrentUser('userId') userId: string, @Body() dto: OnlineSettingDto) {
    return this.messages.setShowOnline(actorId ?? userId, dto.show);
  }
  @AsPerson()
  @Put('typing') typing(@CurrentUser('actorId') actorId: string, @CurrentUser('userId') userId: string, @Body() dto: OnlineSettingDto) {
    return this.messages.setShowTyping(actorId ?? userId, dto.show);
  }
  @Get('unread') async unread(@CurrentUser('userId') userId: string) {
    return { count: await this.messages.unreadCount(userId) };
  }
  /** Spec 057: a group of the caller and some of their friends. */
  @Post('groups') createGroup(@CurrentUser('userId') userId: string, @Body() dto: CreateGroupDto) {
    return this.messages.createGroup(userId, dto);
  }
  /** The admin renames it or changes its emoji. */
  @Patch('groups/:id') updateGroup(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: UpdateGroupDto) {
    return this.messages.updateGroup(userId, id, dto);
  }
  /** Any member adds their own friends. */
  @Post('groups/:id/members') addMembers(@CurrentUser('userId') userId: string, @Param('id') id: string, @Body() dto: AddMembersDto) {
    return this.messages.addMembers(userId, id, dto.userIds);
  }
  /** The admin removes someone; anyone removes themselves (leaves). */
  @Delete('groups/:id/members/:userId') removeMember(@CurrentUser('userId') userId: string, @Param('id') id: string, @Param('userId') memberId: string) {
    return this.messages.removeMember(userId, id, memberId);
  }
  @Post('conversations') open(
    @CurrentUser('userId') userId: string,
    @Body() dto: OpenConversationDto,
  ) {
    return this.messages.open(userId, dto.userId);
  }
  @Get('conversations/:id') view(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
  ) {
    return this.messages.view(userId, id);
  }
  @Get('conversations/:id/messages') page(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Query() query: PageQueryDto,
  ) {
    return this.messages.page(userId, id, query.before);
  }
  @Post('conversations/:id/sync')
  @HttpCode(200)
  sync(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: SyncDto,
  ) {
    return this.messages.sync(userId, id, dto.after, dto.since);
  }
  @Post('conversations/:id/messages') send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SendMessageDto,
  ) {
    // Through the app as a page: a person's hand (spec 045). The assistant calls the service.
    return this.messages.send(user.userId, id, dto, { byHand: !!user.actorId && user.actorId !== user.userId });
  }
  /** LP-85: a message of this conversation into another one (`to`). */
  @Post('conversations/:id/messages/:messageId/forward') forward(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body() dto: ForwardMessageDto,
  ) {
    return this.messages.forward(userId, id, messageId, dto.to, dto.requestId);
  }
  /** LP-85: one of the person's meal scans into this conversation. */
  @Post('conversations/:id/scans') shareScan(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: ShareScanDto,
  ) {
    return this.messages.shareScan(userId, id, dto.scanId, dto.requestId);
  }
  @Delete('conversations/:id/messages/:messageId') unsend(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
  ) {
    return this.messages.unsend(userId, id, messageId);
  }
  /** LP-266: what a double tap sends in this chat, for both members. */
  @Put('conversations/:id/quick-reaction') quickReaction(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: ReactionDto,
  ) {
    return this.messages.setQuickReaction(userId, id, dto.emoji);
  }
  /** LP-266: the photos, videos and posts shared in a chat, newest first. */
  @Get('conversations/:id/shared') shared(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Query('before') before?: string,
  ) {
    return this.messages.shared(userId, id, before);
  }
  /** LP-264: your reaction to a message (one per person; a new one replaces it). */
  @Put('conversations/:id/messages/:messageId/reaction') react(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body() dto: ReactionDto,
  ) {
    return this.messages.react(userId, id, messageId, dto.emoji);
  }
  @Delete('conversations/:id/messages/:messageId/reaction') unreact(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
  ) {
    return this.messages.unreact(userId, id, messageId);
  }
  @Put('conversations/:id/mute') mute(
    @CurrentUser('userId') userId: string,
    @Param('id') id: string,
    @Body() dto: MuteDto,
  ) {
    return this.messages.mute(userId, id, dto.muted);
  }
}

@Module({
  imports: [
    SocialModule,
    PostsModule,
    MediaModule,
    NutritionModule,
    MongooseModule.forFeature([
      { name: Conversation.name, schema: ConversationSchema },
      { name: Message.name, schema: MessageSchema },
    ]),
  ],
  controllers: [MessagesController],
  providers: [MessagesService],
  exports: [MessagesService],
})
export class MessagesModule {}
