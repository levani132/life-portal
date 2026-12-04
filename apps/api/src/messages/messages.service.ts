import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { MediaService } from '../media/media.service';
import { LiveHub } from '../live/live';
import { MealScansService } from '../nutrition/meal-scans';
import type { AttachedMedia } from '../posts/posts.schemas';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, isValidObjectId } from 'mongoose';
import {
  MESSAGE_PAGE,
  MESSAGE_RATE_PER_MINUTE,
  type CannotSendReason,
  type ChatMessage,
  type ChatPerson,
  type ConversationView,
  type FeatureAccess,
  type InboxEntry,
  type MessagesPage,
  type SharedPostCard,
  type SyncResult,
} from '@life-portal/shared-types';
import {
  canMessage,
  isViewing,
  messagePreview,
  pairKey,
} from '@life-portal/shared-domain';
import { AccessService } from '../access/access.module';
import { NotificationsService } from '../notifications/notifications.service';
import { PostsService } from '../posts/posts.service';
import { FollowsService } from '../follows/follows.module';
import { SocialGraphService } from '../social-graph/social-graph.module';
import { SocialService } from '../social/social.module';
import { Conversation, ConversationMember, Message } from './messages.schemas';

type ConversationRow = Conversation & { _id: Types.ObjectId };
type MessageRow = Message & { _id: Types.ObjectId };

const INBOX_LIMIT = 50;
const UNREAD_CAP = 99;

const CANNOT_SEND: Record<CannotSendReason, string> = {
  'not-friends': 'You can message friends only.',
  'page-first': 'A page can only reply, within 7 days of someone’s last message to it.',
  blocked: 'You can’t message this person.',
  feature: 'Messages aren’t available for this conversation.',
};

/** Thrown when a member sends faster than MESSAGE_RATE_PER_MINUTE. */
class TooFast extends HttpException {
  constructor() {
    super('You’re sending messages too fast. Wait a moment.', HttpStatus.TOO_MANY_REQUESTS);
  }
}

@Injectable()
export class MessagesService implements OnModuleInit {
  /** Injectable for tests. */
  now: () => Date = () => new Date();

  constructor(
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(Message.name) private readonly messages: Model<Message>,
    private readonly graph: SocialGraphService,
    private readonly access: AccessService,
    private readonly social: SocialService,
    private readonly mediaFiles: MediaService,
    private readonly scans: MealScansService,
    private readonly posts: PostsService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly follows?: FollowsService,
    /** Live updates (`live/live.ts`); absent in tests that build the service alone. */
    @Optional() private readonly live?: LiveHub,
  ) {}

  /** The `message` notification type and the unread badge (docs/modules/notifications.md). */
  onModuleInit() {
    // Live presence: people you chat with hear when you come online or go away, and when you type.
    this.live?.onPresence((userId, online) => void this.announce(userId, online).catch(() => undefined));
    this.live?.onMessage((userId, message) => {
      if (message['type'] === 'typing' && typeof message['conversationId'] === 'string') void this.typing(userId, message['conversationId']).catch(() => undefined);
    });
    this.notifications.register({
      type: 'message',
      requires: ['messages'],
      windowMs: 0,
      // One notification per conversation: a newer one replaces the older on the device.
      collapseKey: (event) => event.targetId,
      url: (event) => `/messages/${event.targetId}`,
      suppress: async (event) => {
        const conversation = await this.conversations
          .findOne({ _id: event.targetId, memberIds: event.recipientId })
          .lean();
        const member = conversation?.members.find((m) => m.userId === event.recipientId);
        return !member || member.muted === true || isViewing(member.viewingAt, this.now());
      },
    });
    this.notifications.registerBadgeSource({ unseen: (userId) => this.unreadCount(userId) });
  }

  // ------------------------------------------------------------------ access

  private async accessFor(userId: string): Promise<FeatureAccess | null> {
    try {
      return (await this.access.forUser(userId)).access;
    } catch (error) {
      if (error instanceof UnauthorizedException) return null;
      throw error;
    }
  }

  private async cannotSend(a: string, b: string): Promise<CannotSendReason | null> {
    const [connection, accessA, accessB] = await Promise.all([
      this.graph.between(a, b),
      this.accessFor(a),
      this.accessFor(b),
    ]);
    // Spec 040: with a page on either side the rule is about replying, not friendship.
    const pages = await this.social.pagesAmong([a, b]);
    if (!pages.size) return canMessage({ connection, accessA, accessB });
    const aIsPage = pages.has(a);
    const bIsPage = pages.has(b);
    const bLastWroteToA = aIsPage && !bIsPage ? await this.lastWrote(b, a) : null;
    return canMessage({ connection, accessA, accessB, page: { aIsPage, bIsPage, bLastWroteToA, now: this.now() } });
  }

  /** When `from` last wrote to `to` (an unsent message counts: it was written). */
  private async lastWrote(from: string, to: string): Promise<Date | null> {
    const row = await this.conversations.findOne({ kind: 'direct', pair: pairKey(from, to) }).select('_id').lean();
    if (!row) return null;
    const last = await this.messages.findOne({ conversationId: String(row._id), senderId: from }).sort({ createdAt: -1 }).select('createdAt').lean();
    return last?.createdAt ?? null;
  }

  /** Membership is part of every lookup: someone else's conversation looks like none at all. */
  private async mine(userId: string, id: string): Promise<ConversationRow> {
    if (!isValidObjectId(id)) throw new NotFoundException('Conversation not found.');
    const row = await this.conversations.findOne({ _id: id, memberIds: userId }).lean();
    if (!row) throw new NotFoundException('Conversation not found.');
    return row;
  }

  private member(row: ConversationRow, userId: string): ConversationMember | undefined {
    return row.members.find((m) => m.userId === userId);
  }

  private other(row: ConversationRow, userId: string): string {
    return row.memberIds.find((id) => id !== userId) ?? userId;
  }

  private async people(userIds: string[]): Promise<Map<string, ChatPerson>> {
    return this.social.authors(userIds);
  }

  private person(people: Map<string, ChatPerson>, userId: string): ChatPerson {
    return people.get(userId) ?? { userId: '', displayName: 'Former member', username: '' };
  }

  // ------------------------------------------------------------------ conversations

  /** Get or create the one conversation with a friend (spec FR-002). */
  async open(userId: string, otherId: string): Promise<{ id: string }> {
    if (userId === otherId) throw new BadRequestException('Choose a friend to message.');
    const reason = await this.cannotSend(userId, otherId);
    if (reason) throw new ForbiddenException(CANNOT_SEND[reason]);
    const pair = pairKey(userId, otherId);
    const memberIds = [userId, otherId].sort();
    const filter = { kind: 'direct' as const, pair };
    try {
      await this.conversations.updateOne(
        filter,
        {
          $setOnInsert: {
            ...filter,
            memberIds,
            members: memberIds.map((id) => ({ userId: id })),
          },
        },
        { upsert: true },
      );
    } catch (error) {
      // Both friends tapped Message at once; the other insert won.
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    const row = await this.conversations.findOne(filter).select('_id').lean();
    if (!row) throw new NotFoundException('Conversation not found.');
    return { id: String(row._id) };
  }

  async view(userId: string, id: string): Promise<ConversationView> {
    const row = await this.mine(userId, id);
    const otherId = this.other(row, userId);
    const [people, reason] = await Promise.all([
      this.people([otherId]),
      this.cannotSend(userId, otherId),
    ]);
    const otherLastReadAt = this.member(row, otherId)?.lastReadAt;
    return {
      id: String(row._id),
      other: this.person(people, otherId),
      canSend: !reason,
      ...(reason ? { cannotSendReason: reason } : {}),
      muted: this.member(row, userId)?.muted === true,
      ...(otherLastReadAt ? { otherLastReadAt: otherLastReadAt.toISOString() } : {}),
    };
  }

  async mute(userId: string, id: string, muted: boolean) {
    await this.mine(userId, id);
    await this.conversations.updateOne(
      { _id: id, 'members.userId': userId },
      { $set: { 'members.$.muted': muted } },
    );
    return { muted };
  }

  // ------------------------------------------------------------------ messages

  private async card(viewerId: string, postId: string): Promise<SharedPostCard> {
    try {
      // The same authorization as opening the post: audience, friendship, blocks, deletion.
      const post = await this.posts.detail(viewerId, postId);
      return {
        id: post.id,
        title: post.title || post.contentLabel || clipCaption(post.caption) || 'Post',
        authorName: post.author.displayName,
        ...(post.kind && post.totalKcal !== undefined && post.totalKcal !== null
          ? { totalKcal: post.totalKcal }
          : {}),
        ...(post.media[0]
          ? { thumbnailUrl: post.media[0].posterUrl ?? post.media[0].url }
          : {}),
      };
    } catch {
      return { unavailable: true };
    }
  }

  private async dto(row: MessageRow, viewerId: string): Promise<ChatMessage> {
    const mine = row.senderId === viewerId;
    const base = {
      id: String(row._id),
      ...(mine ? { requestId: row.requestId } : {}),
      mine,
      ...(row.byPerson ? { byPerson: true } : {}),
      createdAt: row.createdAt.toISOString(),
    };
    if (row.unsentAt) return { ...base, kind: 'unsent' };
    if (row.kind === 'post' && row.postId)
      return { ...base, kind: 'post', post: await this.card(viewerId, row.postId) };
    // LP-84: only the two members ever reach this (`mine()`); links are signed per read.
    if (row.kind === 'media')
      return { ...base, kind: 'media', media: await this.mediaFiles.sign(row.media), ...(row.text ? { text: row.text } : {}) };
    return { ...base, kind: 'text', text: row.text ?? '' };
  }

  async page(userId: string, id: string, before?: string): Promise<MessagesPage> {
    await this.mine(userId, id);
    const rows = await this.messages
      .find({ conversationId: id, ...(before ? { _id: { $lt: before } } : {}) })
      .sort({ _id: -1 })
      .limit(MESSAGE_PAGE + 1)
      .lean();
    const page = rows.slice(0, MESSAGE_PAGE);
    const messages = await Promise.all(page.reverse().map((row) => this.dto(row, userId)));
    return {
      messages,
      ...(rows.length > MESSAGE_PAGE ? { nextBefore: messages[0].id } : {}),
    };
  }

  /**
   * The open conversation's poll (research R1): new messages, recent unsends and the other
   * member's read time. Calling it records that the caller has read and is viewing it.
   */
  async sync(
    userId: string,
    id: string,
    after?: string,
    since?: string,
  ): Promise<SyncResult> {
    const row = await this.mine(userId, id);
    const now = this.now();
    const otherId = this.other(row, userId);
    const readBefore = this.member(row, userId)?.lastReadAt;
    await this.conversations.updateOne(
      { _id: id, 'members.userId': userId },
      { $set: { 'members.$.lastReadAt': now, 'members.$.viewingAt': now } },
    );
    // Live: the other member sees "read" at once, only when something of theirs was unread.
    if (this.live && (await this.messages.exists(this.unreadFilter(id, userId, readBefore)))) this.live.publish([otherId], { type: 'chat', conversationId: id });
    const [fresh, unsent, reason] = await Promise.all([
      after
        ? this.messages
            .find({ conversationId: id, _id: { $gt: after } })
            .sort({ _id: 1 })
            .limit(100)
            .lean()
        : Promise.resolve([] as MessageRow[]),
      since
        ? this.messages
            .find({ conversationId: id, unsentAt: { $gte: new Date(since) } })
            .select('_id')
            .lean()
        : Promise.resolve([] as { _id: Types.ObjectId }[]),
      this.cannotSend(userId, otherId),
    ]);
    const otherLastReadAt = this.member(row, otherId)?.lastReadAt;
    return {
      messages: await Promise.all(fresh.map((m) => this.dto(m, userId))),
      unsentIds: unsent.map((m) => String(m._id)),
      ...(otherLastReadAt ? { otherLastReadAt: otherLastReadAt.toISOString() } : {}),
      canSend: !reason,
      serverTime: now.toISOString(),
    };
  }

  async send(
    userId: string,
    id: string,
    dto: { requestId: string; text?: string; postId?: string; mediaIds?: string[] },
    /** `preparedMedia` (LP-85): copies already made for a forward or a shared scan. */
    options: { byHand?: boolean; preparedMedia?: AttachedMedia[] } = {},
  ): Promise<ChatMessage> {
    const row = await this.mine(userId, id);
    const filter = { conversationId: id, senderId: userId, requestId: dto.requestId };
    // A retry of something already stored returns it, even if the friendship changed since.
    const existing = await this.messages.findOne(filter).lean();
    if (existing) return this.dto(existing, userId);

    const withMedia = !!dto.mediaIds?.length || !!options.preparedMedia?.length;
    if (!withMedia && (dto.text === undefined) === (dto.postId === undefined))
      throw new BadRequestException('Send either a message or a post.');
    if (withMedia && dto.postId) throw new BadRequestException('Send photos or a post, not both.');
    const otherId = this.other(row, userId);
    const reason = await this.cannotSend(userId, otherId);
    if (reason) throw new ForbiddenException(CANNOT_SEND[reason]);
    const now = this.now();
    const recent = await this.messages.countDocuments({
      senderId: userId,
      createdAt: { $gte: new Date(now.getTime() - 60_000) },
    });
    if (recent >= MESSAGE_RATE_PER_MINUTE) throw new TooFast();
    if (dto.postId) {
      const card = await this.card(userId, dto.postId);
      if ('unavailable' in card)
        throw new BadRequestException('You can only send posts you can see.');
      // A link-only post opens for the person it is sent to.
      await this.posts.shareWith(userId, dto.postId, otherId);
    }
    // LP-84: each upload checked (finished, its size and type) and reserved for this request.
    const media = options.preparedMedia?.length
      ? options.preparedMedia
      : dto.mediaIds?.length
        ? await this.mediaFiles.reserve(userId, dto.requestId, dto.mediaIds)
        : undefined;
    const text = dto.text?.trim() || undefined;
    const byPerson = !!options.byHand && (await this.social.postAuthor(userId))?.aiManaged === true;
    const result = await this.messages
      .updateOne(
        filter,
        {
          $setOnInsert: {
            ...filter,
            kind: media ? 'media' : dto.postId ? 'post' : 'text',
            ...(media ? { media, ...(text ? { text } : {}) } : dto.postId ? { postId: dto.postId } : { text }),
            ...(byPerson ? { byPerson: true } : {}),
            createdAt: now,
          },
        },
        { upsert: true },
      )
      .catch((error: { code?: number }) => {
        if (error.code === 11000) return { upsertedCount: 0 };
        throw error;
      });
    const stored = await this.messages.findOne(filter).lean();
    if (!stored) throw new NotFoundException('Message not found.');
    if (media) await this.mediaFiles.claim(userId, dto.requestId, `msg:${String(stored._id)}`);
    if (result.upsertedCount) {
      // Sending means the sender has read everything before it.
      await this.conversations.updateOne(
        { _id: id, 'members.userId': userId },
        { $set: { 'members.$.lastReadAt': now, 'members.$.viewingAt': now } },
      );
      // Live: the other member, and the sender's other devices, read it now.
      this.live?.publish([otherId, userId], { type: 'chat', conversationId: id });
      const actor = await this.social.own(userId);
      // Not awaited: a failing push service never fails the send.
      void this.notifications.notify({
        type: 'message',
        recipientId: otherId,
        actorId: userId,
        actorName: actor.displayName,
        targetId: id,
        messageKind: stored.kind,
        ...(stored.text ? { messageText: stored.text } : {}),
      });
    }
    return this.dto(stored, userId);
  }

  /**
   * LP-85: a message forwarded into another conversation. Text and posts are sent again (a post's
   * card is re-checked for the new reader); photos and videos are copied, so either message can
   * be unsent without touching the other. Only from a conversation the person is in, never an
   * unsent message, and only where they may write.
   */
  async forward(userId: string, fromId: string, messageId: string, toId: string, requestId: string): Promise<ChatMessage> {
    await this.mine(userId, fromId);
    const retried = await this.messages.findOne({ conversationId: toId, senderId: userId, requestId }).lean();
    if (retried) return this.dto(retried, userId);
    const source = isValidObjectId(messageId) ? await this.messages.findOne({ _id: messageId, conversationId: fromId }).lean() : null;
    if (!source || source.unsentAt) throw new NotFoundException('Message not found.');
    if (source.kind === 'post' && source.postId) return this.send(userId, toId, { requestId, postId: source.postId });
    if (source.kind === 'media' && source.media?.length) {
      await this.mayWrite(userId, toId);
      const copies = await this.mediaFiles.copyForMessage(userId, requestId, source.media);
      return this.send(userId, toId, { requestId, ...(source.text ? { text: source.text } : {}) }, { preparedMedia: copies });
    }
    return this.send(userId, toId, { requestId, text: source.text ?? '' });
  }

  /**
   * LP-85: one of the person's meal scans sent into a chat: a copy of its photo (while kept) with
   * what the AI saw as the caption. The scan itself stays the person's own.
   */
  async shareScan(userId: string, toId: string, scanId: string, requestId: string): Promise<ChatMessage> {
    const retried = await this.messages.findOne({ conversationId: toId, senderId: userId, requestId }).lean();
    if (retried) return this.dto(retried, userId);
    await this.mayWrite(userId, toId);
    const scan = await this.scans.forSharing(userId, scanId);
    const copies = scan.photo
      ? await this.mediaFiles.copyForMessage(userId, requestId, [{ kind: 'image', key: scan.photo.key, contentType: 'image/jpeg', width: scan.photo.width, height: scan.photo.height }])
      : undefined;
    return this.send(userId, toId, { requestId, text: scan.caption }, copies ? { preparedMedia: copies } : {});
  }

  /** Copies are made only where the message could be sent anyway. */
  private async mayWrite(userId: string, conversationId: string) {
    const row = await this.mine(userId, conversationId);
    const reason = await this.cannotSend(userId, this.other(row, userId));
    if (reason) throw new ForbiddenException(CANNOT_SEND[reason]);
  }

  /** Erases the content for both members; only the sender can (spec FR-006). */
  async unsend(userId: string, id: string, messageId: string) {
    await this.mine(userId, id);
    if (!isValidObjectId(messageId)) throw new NotFoundException('Message not found.');
    const result = await this.messages.updateOne(
      { _id: messageId, conversationId: id, senderId: userId },
      { $set: { unsentAt: this.now() }, $unset: { text: '', postId: '', media: '' } },
    );
    if (!result.matchedCount) throw new NotFoundException('Message not found.');
    // LP-84: an unsent photo is gone for both: its files too.
    await this.mediaFiles.removeForPost(`msg:${messageId}`);
    const row = await this.mine(userId, id);
    // LP-196: the newest message unsent: its notification goes from the other phone too. (An older
    // one was replaced on the phone by a newer message's notification already.)
    const newest = await this.messages.findOne({ conversationId: id }).sort({ createdAt: -1, _id: -1 }).select('_id').lean();
    if (newest && String(newest._id) === messageId) void this.notifications.retract({ type: 'message', recipientId: this.other(row, userId), actorId: userId, targetId: id });
    this.live?.publish(row.memberIds ?? [userId, this.other(row, userId)], { type: 'chat', conversationId: id });
    return { success: true };
  }

  // ------------------------------------------------------------------ presence

  /** The people this account has a conversation with (two-member conversations). */
  private async partners(userId: string): Promise<string[]> {
    const rows = await this.conversations.find({ memberIds: userId }).select('memberIds').limit(500).lean<{ memberIds: string[] }[]>();
    return [...new Set(rows.flatMap((row) => row.memberIds).filter((id) => id !== userId))];
  }

  /**
   * Who of the people this person chats with is online now. Only between two people who both show
   * it: someone who hides it is never shown and sees no one (owner, 2026-12-03). Never pages.
   */
  async presence(userId: string): Promise<{ show: boolean; showTyping: boolean; online: string[] }> {
    const [show, showTyping] = await Promise.all([
      this.social.showingOnline([userId]).then((set) => set.has(userId)),
      this.social.showingTyping([userId]).then((set) => set.has(userId)),
    ]);
    if (!show || !this.live) return { show, showTyping, online: [] };
    const live = this.live;
    const candidates = (await this.partners(userId)).filter((id) => live.isOnline(id));
    const visible = await this.social.showingOnline(candidates);
    return { show, showTyping, online: candidates.filter((id) => visible.has(id)) };
  }

  /** "Show when I'm typing", separate from online (owner, 2026-12-03); off shows and sees none. */
  async setShowTyping(userId: string, show: boolean) {
    await this.social.setHideTyping(userId, !show);
    return this.presence(userId);
  }

  async setShowOnline(userId: string, show: boolean) {
    const before = (await this.social.showingOnline([userId])).has(userId);
    await this.social.setHideOnline(userId, !show);
    // Hiding is at once: they stop showing as online for everyone; showing again, the reverse.
    if (before !== show && this.live?.isOnline(userId)) await this.announce(userId, show, true);
    return this.presence(userId);
  }

  private async announce(userId: string, online: boolean, force = false) {
    const live = this.live;
    if (!live) return;
    if (!force && !(await this.social.showingOnline([userId])).has(userId)) return;
    const listening = (await this.partners(userId)).filter((id) => live.isOnline(id));
    const visible = await this.social.showingOnline(listening);
    const to = listening.filter((id) => visible.has(id));
    if (to.length) live.publish(to, { type: 'presence', userId, online });
  }

  /** When each person last said they were typing in each conversation, to pass on one in 2 s. */
  private readonly typingAt = new Map<string, number>();

  private async typing(userId: string, conversationId: string) {
    if (!this.live || !isValidObjectId(conversationId)) return;
    const key = `${userId}:${conversationId}`;
    const now = Date.now();
    if (now - (this.typingAt.get(key) ?? 0) < 2000) return;
    if (this.typingAt.size > 10_000) this.typingAt.clear();
    this.typingAt.set(key, now);
    const row = await this.conversations.findOne({ _id: conversationId, memberIds: userId }).select('memberIds').lean<{ memberIds: string[] }>();
    const other = row?.memberIds.find((id) => id !== userId);
    if (!other) return;
    // Typing is its own setting, and both must show it.
    const visible = await this.social.showingTyping([userId, other]);
    if (visible.has(userId) && visible.has(other)) this.live.publish([other], { type: 'typing', conversationId });
  }

  // ------------------------------------------------------------------ inbox

  private unreadFilter(conversationId: string, userId: string, since?: Date) {
    return {
      conversationId,
      senderId: { $ne: userId },
      unsentAt: { $exists: false },
      ...(since ? { createdAt: { $gt: since } } : {}),
    };
  }

  /** Newest conversations first, derived from their latest messages (research R3). */
  async inbox(userId: string): Promise<InboxEntry[]> {
    const rows = await this.conversations.find({ memberIds: userId }).limit(500).lean();
    if (!rows.length) return [];
    const ids = rows.map((r) => String(r._id));
    const lasts = await this.messages.aggregate<{ _id: string; last: MessageRow }>([
      { $match: { conversationId: { $in: ids } } },
      { $sort: { conversationId: 1, _id: -1 } },
      { $group: { _id: '$conversationId', last: { $first: '$$ROOT' } } },
    ]);
    const lastBy = new Map(lasts.map((l) => [l._id, l.last]));
    const entries = rows
      .flatMap((row) => {
        const last = lastBy.get(String(row._id));
        return last ? [{ row, last }] : [];
      })
      .sort((a, b) => b.last.createdAt.getTime() - a.last.createdAt.getTime())
      .slice(0, INBOX_LIMIT);
    const people = await this.people(entries.map(({ row }) => this.other(row, userId)));
    return Promise.all(
      entries.map(async ({ row, last }) => {
        const id = String(row._id);
        const unread = await this.messages.countDocuments(
          this.unreadFilter(id, userId, this.member(row, userId)?.lastReadAt),
          { limit: UNREAD_CAP },
        );
        return {
          id,
          other: this.person(people, this.other(row, userId)),
          preview: messagePreview({
            kind: last.kind,
            text: last.text,
            unsent: !!last.unsentAt,
            fromMe: last.senderId === userId,
          }),
          lastMessageAt: last.createdAt.toISOString(),
          unread,
        };
      }),
    );
  }

  /** Conversations with at least one unread message: the header icon and badge. */
  async unreadCount(userId: string): Promise<number> {
    const rows = await this.conversations.find({ memberIds: userId }).limit(500).lean();
    const flags = await Promise.all(
      rows.map((row) =>
        this.messages.exists(
          this.unreadFilter(String(row._id), userId, this.member(row, userId)?.lastReadAt),
        ),
      ),
    );
    return flags.filter(Boolean).length;
  }
}

/** A text-only post's card title: its first line, cut short. */
function clipCaption(caption: string): string {
  const line = caption.trim().split('\n')[0] ?? '';
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}
