import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import {
  COMMENTS_MORE,
  COMMENTS_PAGE_MAX,
  REPLIES_FIRST,
  REPLIES_MORE,
  type FoodPost,
  type PostComment,
  type PostCommentsPage,
  type PostEngagement,
  type PostLikers,
  type PostPage,
} from '@life-portal/shared-types';
import type { ActivityRow } from '@life-portal/shared-domain';
import { NotificationsService } from '../notifications/notifications.service';
import { PostsService } from './posts.service';
import { assertFreeId, withId } from '../common/client-id';
import { SocialService } from '../social/social.module';
import { SocialGraphService } from '../social-graph/social-graph.module';

/** LP-40: likers per page of the list. */
const LIKERS_PAGE = 50;

@Schema({ collection: 'post_likes', timestamps: true })
export class PostLikeRecord {
  @Prop({ required: true }) postId!: string;
  @Prop({ required: true }) userId!: string;
  createdAt!: Date;
}
export const PostLikeSchema = SchemaFactory.createForClass(PostLikeRecord);
PostLikeSchema.index({ postId: 1, userId: 1 }, { unique: true });
// A viewer's own recent likes, for For You affinity (#9).
PostLikeSchema.index({ userId: 1, createdAt: -1 });

@Schema({ collection: 'post_comments', timestamps: true })
export class PostCommentRecord {
  @Prop({ required: true }) postId!: string;
  @Prop({ required: true }) userId!: string;
  @Prop({ required: true }) requestId!: string;
  @Prop({ required: true, maxlength: 1000 }) text!: string;
  @Prop({ default: false }) deleted!: boolean;
  /**
   * A reply: the top-level comment it answers, and the author of the comment that was answered
   * (so "replies to me" is one query). Replies are one level deep: a reply to a reply is stored
   * under the same top-level comment.
   */
  @Prop() parentId?: string;
  @Prop() parentUserId?: string;
  /** Spec 045: written by a person on a page run with AI, not by its assistant. */
  @Prop() byPerson?: boolean;
  createdAt!: Date;
}
export const PostCommentSchema =
  SchemaFactory.createForClass(PostCommentRecord);
PostCommentSchema.index(
  { postId: 1, userId: 1, requestId: 1 },
  { unique: true },
);
PostCommentSchema.index({ postId: 1, deleted: 1, _id: -1 });
// A viewer's own recent comments, for For You affinity (#9).
PostCommentSchema.index({ userId: 1, createdAt: -1 });
// Replies to someone's comments, for their Activity.
PostCommentSchema.index({ parentUserId: 1, createdAt: -1 }, { sparse: true });

/**
 * A like on a comment or reply. Counted on read like a post's likes; the comment's author is told
 * (grouped per comment). Never listed: nobody sees who liked a comment, only how many.
 */
@Schema({ collection: 'post_comment_likes', timestamps: true })
export class PostCommentLikeRecord {
  @Prop({ required: true }) commentId!: string;
  @Prop({ required: true }) postId!: string;
  @Prop({ required: true }) userId!: string;
  createdAt!: Date;
}
export const PostCommentLikeSchema = SchemaFactory.createForClass(PostCommentLikeRecord);
PostCommentLikeSchema.index({ commentId: 1, userId: 1 }, { unique: true });
PostCommentLikeSchema.index({ postId: 1 });
PostCommentLikeSchema.index({ userId: 1 });

const LIKE_WINDOW_MS = 15 * 60_000;
const COMMENT_WINDOW_MS = 2 * 60_000;

@Injectable()
export class PostEngagementService implements OnModuleInit {
  constructor(
    @InjectModel(PostLikeRecord.name)
    private readonly likes: Model<PostLikeRecord>,
    @InjectModel(PostCommentRecord.name)
    private readonly comments: Model<PostCommentRecord>,
    @InjectModel(PostCommentLikeRecord.name)
    private readonly commentLikes: Model<PostCommentLikeRecord>,
    private readonly posts: PostsService,
    private readonly social: SocialService,
    private readonly graph: SocialGraphService,
    private readonly notifications: NotificationsService,
  ) {}
  /** Like and comment notifications, and their Activity rows (docs/modules/notifications.md). */
  onModuleInit() {
    const common = {
      requires: ['social' as const, 'foodPosts' as const],
      collapseKey: (event: { targetId: string }) => event.targetId,
      // A comment or reply opens the post on that comment.
      url: (event: { targetId: string; commentId?: string }) => `/posts/${event.targetId}${event.commentId ? `?comment=${event.commentId}` : ''}`,
    };
    this.notifications.register({ type: 'postLike', windowMs: LIKE_WINDOW_MS, ...common });
    this.notifications.register({
      type: 'postComment',
      windowMs: COMMENT_WINDOW_MS,
      ...common,
    });
    this.notifications.register({ type: 'commentReply', windowMs: COMMENT_WINDOW_MS, ...common });
    this.notifications.register({ type: 'postRepost', windowMs: LIKE_WINDOW_MS, ...common });
    // Grouped per comment: a burst of likes on one comment is one notification.
    this.notifications.register({ type: 'commentLike', windowMs: LIKE_WINDOW_MS, ...common, collapseKey: (event: { targetId: string; commentId?: string }) => event.commentId ?? event.targetId });
    this.notifications.registerActivitySource({
      rows: (userId, since, before, limit) => this.activity(userId, since, before, limit),
    });
  }
  /** Likes, live comments and reposts by others on the owner's posts. Blocks are filtered by the caller. */
  async activity(
    userId: string,
    since: Date,
    before: Date | undefined,
    limit: number,
  ): Promise<ActivityRow[]> {
    const titles = await this.posts.ownTitles(userId);
    const commentLikes = await this.commentLikeRows(userId, since, before, limit);
    if (!titles.size) return commentLikes;
    const filter = {
      postId: { $in: [...titles.keys()] },
      userId: { $ne: userId },
      createdAt: { $gte: since, ...(before ? { $lt: before } : {}) },
    };
    const [likes, comments, reposts] = await Promise.all([
      this.likes.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      this.comments
        .find({ ...filter, deleted: false })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
      this.posts.repostRows([...titles.keys()], userId, since, before, limit),
    ]);
    const replies = await this.comments
      .find({ parentUserId: userId, userId: { $ne: userId }, deleted: false, createdAt: filter.createdAt })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    const names = await this.social.displayNames([
      ...likes.map((row) => row.userId),
      ...comments.map((row) => row.userId),
      ...replies.map((row) => row.userId),
      ...reposts.map((row) => row.userId),
    ]);
    const row = (
      type: 'postLike' | 'postComment' | 'postRepost' | 'commentReply',
      r: { postId: string; userId: string; createdAt: Date; _id?: unknown },
    ): ActivityRow => ({
      type,
      actorId: r.userId,
      actorName: names.get(r.userId) ?? 'Former member',
      targetId: r.postId,
      url: type === 'postComment' || type === 'commentReply' ? `/posts/${r.postId}?comment=${String(r._id)}` : `/posts/${r.postId}`,
      postTitle: titles.get(r.postId),
      createdAt: r.createdAt,
    });
    return [
      ...commentLikes,
      ...likes.map((r) => row('postLike', r)),
      ...comments.map((r) => row('postComment', r)),
      // A reply under my own post is already there as a comment; these are replies elsewhere.
      ...replies.filter((r) => !titles.has(r.postId)).map((r) => row('commentReply', r)),
      ...reposts.map((r) =>
        row('postRepost', { postId: r.repostOf!, userId: r.userId, createdAt: r.createdAt }),
      ),
    ];
  }
  /**
   * Likes by others on the person's own recent comments, one Activity item per comment. The row's
   * target is the comment, so likes group per comment; it carries no post title (the post may be
   * someone else's).
   */
  private async commentLikeRows(userId: string, since: Date, before: Date | undefined, limit: number): Promise<ActivityRow[]> {
    const own = await this.comments.find({ userId, deleted: false }).sort({ _id: -1 }).limit(1000).select('_id postId').lean();
    if (!own.length) return [];
    const postOf = new Map(own.map((row) => [String(row._id), row.postId]));
    const rows = await this.commentLikes
      .find({ commentId: { $in: [...postOf.keys()] }, userId: { $ne: userId }, createdAt: { $gte: since, ...(before ? { $lt: before } : {}) } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    const names = await this.social.displayNames(rows.map((row) => row.userId));
    return rows.map((row) => ({
      type: 'commentLike' as const,
      actorId: row.userId,
      actorName: names.get(row.userId) ?? 'Former member',
      targetId: row.commentId,
      url: `/posts/${postOf.get(row.commentId) ?? row.postId}?comment=${row.commentId}`,
      createdAt: row.createdAt,
    }));
  }

  /** Tells the post's owner. Not awaited by callers, and never throws. */
  private notifyOwner(
    post: FoodPost,
    userId: string,
    actorName: string,
    extra:
      | { type: 'postLike' }
      | { type: 'postRepost' }
      | { type: 'postComment'; commentText: string; commentId?: string },
  ) {
    void this.notifications.notify({
      ...extra,
      recipientId: post.author.userId,
      actorId: userId,
      actorName,
      targetId: post.id,
      postTitle: post.title || post.contentLabel,
    });
  }
  private async counts(
    userId: string,
    postId: string,
  ): Promise<PostEngagement> {
    const [likeCount, commentCount, liked, reposts] = await Promise.all([
      this.likes.countDocuments({ postId }),
      this.comments.countDocuments({ postId, deleted: false }),
      this.likes.exists({ postId, userId }),
      this.posts.repostState(userId, postId),
    ]);
    return { likeCount, commentCount, liked: !!liked, ...reposts };
  }
  /**
   * LP-156: every card on a feed page asked for its own counts (about 20 queries each, a dozen at
   * once at app start). The page now carries them, counted together in five queries. Only for posts
   * the page already let this viewer read.
   */
  async attach(userId: string, page: PostPage): Promise<PostPage> {
    const ids = [...new Set(page.posts.map((post) => post.id))];
    if (!ids.length) return page;
    const [likes, comments, mine, reposts] = await Promise.all([
      this.likes.aggregate<{ _id: string; n: number }>([{ $match: { postId: { $in: ids } } }, { $group: { _id: '$postId', n: { $sum: 1 } } }]),
      this.comments.aggregate<{ _id: string; n: number }>([{ $match: { postId: { $in: ids }, deleted: false } }, { $group: { _id: '$postId', n: { $sum: 1 } } }]),
      this.likes.find({ postId: { $in: ids }, userId }).select('postId').lean(),
      this.posts.repostStates(userId, ids),
    ]);
    const likeCount = new Map(likes.map((row) => [row._id, row.n]));
    const commentCount = new Map(comments.map((row) => [row._id, row.n]));
    const liked = new Set(mine.map((row) => row.postId));
    return {
      ...page,
      posts: page.posts.map((post) => ({
        ...post,
        engagement: {
          likeCount: likeCount.get(post.id) ?? 0,
          commentCount: commentCount.get(post.id) ?? 0,
          liked: liked.has(post.id),
          ...(reposts.get(post.id) ?? { repostCount: 0, reposted: false }),
        },
      })),
    };
  }
  async stats(userId: string, postId: string) {
    // LP-156: only whether the viewer may read it (the same check as opening it), not the whole
    // post with its signed photos; then the counts, together.
    await this.posts.assertReadable(userId, postId);
    return this.counts(userId, postId);
  }
  /** LP-40: who liked a post, as this viewer may see them (`PostLikers`). */
  async likers(viewerId: string, postId: string, before?: string): Promise<PostLikers> {
    const post = await this.posts.detail(viewerId, postId);
    if (before && !isValidObjectId(before)) throw new BadRequestException('Invalid cursor.');
    const [rows, total] = await Promise.all([
      this.likes
        .find({ postId, ...(before ? { _id: { $lt: before } } : {}) })
        .sort({ _id: -1 })
        .limit(LIKERS_PAGE + 1)
        .lean<(PostLikeRecord & { _id: unknown })[]>(),
      this.likes.countDocuments({ postId }),
    ]);
    const page = rows.slice(0, LIKERS_PAGE);
    const ids = page.map((row) => row.userId);
    const [connections, discoverable, pages, cards] = await Promise.all([
      Promise.all(ids.map((id) => (id === viewerId ? null : this.graph.between(viewerId, id)))),
      this.social.discoverableIds(ids),
      this.social.pagesAmong(ids),
      this.social.authors(ids),
    ]);
    const people: PostLikers['people'] = [];
    let hidden = 0;
    page.forEach((row, index) => {
      const connection = connections[index];
      const card = cards.get(row.userId);
      const friend = connection?.state === 'accepted';
      // Blocked either way, or gone: never named, whoever asks.
      const shown =
        card &&
        !connection?.blockedBy.length &&
        (post.isOwner || row.userId === viewerId || friend || discoverable.has(row.userId) || pages.has(row.userId));
      if (shown) people.push({ ...card, ...(friend ? { friend: true as const } : {}) });
      else hidden += 1;
    });
    return { total, people, hidden, ...(rows.length > LIKERS_PAGE ? { nextCursor: String(page[page.length - 1]._id) } : {}) };
  }

  async setLike(userId: string, postId: string, liked: boolean) {
    const post = await this.posts.detail(userId, postId);
    if (liked) {
      try {
        const result = await this.likes.updateOne(
          { postId, userId },
          { $setOnInsert: { postId, userId } },
          { upsert: true },
        );
        // Only a new like notifies; repeating a like is a no-op.
        if (result.upsertedCount) {
          const actor = await this.social.postAuthor(userId);
          if (actor) this.notifyOwner(post, userId, actor.displayName, { type: 'postLike' });
        }
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    } else {
      const removed = await this.likes.deleteOne({ postId, userId });
      // LP-196: the like's notification goes from the owner's phone too.
      if (removed?.deletedCount) void this.notifications.retract({ type: 'postLike', recipientId: post.author.userId, actorId: userId, targetId: post.id });
    }
    return this.counts(userId, postId);
  }
  async setRepost(userId: string, postId: string, reposted: boolean) {
    if (reposted) {
      const { post, created } = await this.posts.repost(userId, postId);
      if (created) {
        const actor = await this.social.postAuthor(userId);
        if (actor) this.notifyOwner(post, userId, actor.displayName, { type: 'postRepost' });
      }
    } else {
      await this.posts.unrepost(userId, postId);
      const post = await this.posts.detail(userId, postId).catch(() => null);
      if (post) void this.notifications.retract({ type: 'postRepost', recipientId: post.author.userId, actorId: userId, targetId: post.id });
    }
    return this.counts(userId, postId);
  }
  private async commentDto(
    row: PostCommentRecord & { _id: unknown },
    viewerId: string,
    owner: boolean,
  ): Promise<PostComment> {
    const author = await this.social.postAuthor(row.userId);
    return {
      id: String(row._id),
      text: row.text,
      createdAt: row.createdAt.toISOString(),
      author: author ?? {
        userId: '',
        displayName: 'Former member',
        username: '',
      },
      canDelete: owner || row.userId === viewerId,
      ...(row.parentId ? { parentId: row.parentId } : {}),
      ...(row.byPerson ? { byPerson: true } : {}),
    };
  }
  /** Comments the viewer may see: not from someone blocked either way. */
  private async visibleTo(rows: (PostCommentRecord & { _id: unknown })[], viewerId: string, owner: boolean): Promise<PostComment[]> {
    const ids = rows.map((row) => String(row._id));
    const [counts, mine] = ids.length
      ? await Promise.all([
          this.commentLikes.aggregate<{ _id: string; n: number }>([{ $match: { commentId: { $in: ids } } }, { $group: { _id: '$commentId', n: { $sum: 1 } } }]),
          this.commentLikes.find({ commentId: { $in: ids }, userId: viewerId }).select('commentId').lean(),
        ])
      : [[], []];
    const countOf = new Map(counts.map((row) => [row._id, row.n]));
    const liked = new Set(mine.map((row) => row.commentId));
    const shown = await Promise.all(
      rows.map(async (row) => {
        if (row.userId !== viewerId && (await this.graph.between(viewerId, row.userId))?.blockedBy.length) return null;
        const dto = await this.commentDto(row, viewerId, owner);
        const id = String(row._id);
        const shown: PostComment = { ...dto, likeCount: countOf.get(id) ?? 0, liked: liked.has(id) };
        return shown;
      }),
    );
    return shown.filter((row): row is PostComment => row !== null);
  }

  /**
   * A post's top-level comments, newest first, `limit` at a time. Each carries how many replies
   * it has and its newest ones, so a thread can be shown without asking for every reply.
   */
  async list(userId: string, postId: string, before?: string, limit = COMMENTS_MORE): Promise<PostCommentsPage> {
    const post = await this.posts.detail(userId, postId);
    if (before && !isValidObjectId(before)) throw new BadRequestException('Invalid comment cursor.');
    const size = Math.min(Math.max(1, Math.floor(limit) || COMMENTS_MORE), COMMENTS_PAGE_MAX);
    const rows = await this.comments
      .find({ postId, deleted: false, parentId: { $exists: false }, ...(before ? { _id: { $lt: before } } : {}) })
      .sort({ _id: -1 })
      .limit(size + 1)
      .lean();
    const page = rows.slice(0, size);
    const ids = page.map((row) => String(row._id));
    // LP-235: a reply from someone blocked either way is hidden, so it is not counted either.
    const blocked = ids.length ? await this.graph.blockedUserIds(userId) : [];
    const [counts, newest] = await Promise.all([
      this.comments.aggregate<{ _id: string; n: number }>([
        { $match: { postId, deleted: false, parentId: { $in: ids }, ...(blocked.length ? { userId: { $nin: blocked } } : {}) } },
        { $group: { _id: '$parentId', n: { $sum: 1 } } },
      ]),
      Promise.all(ids.map((id) => this.comments.find({ postId, deleted: false, parentId: id }).sort({ _id: -1 }).limit(REPLIES_FIRST).lean())),
    ]);
    const countOf = new Map(counts.map((row) => [row._id, row.n]));
    const comments = await this.visibleTo(page, userId, post.isOwner);
    for (const comment of comments) {
      const index = ids.indexOf(comment.id);
      comment.replyCount = countOf.get(comment.id) ?? 0;
      comment.replies = (await this.visibleTo(newest[index] ?? [], userId, post.isOwner)).reverse();
    }
    return { comments, ...(rows.length > size ? { nextCursor: String(page[page.length - 1]._id) } : {}) };
  }

  /** The replies under one comment, newest first, `limit` at a time. */
  async replies(userId: string, postId: string, commentId: string, before?: string, limit = REPLIES_MORE): Promise<PostCommentsPage> {
    const post = await this.posts.detail(userId, postId);
    if (!isValidObjectId(commentId) || (before && !isValidObjectId(before))) throw new BadRequestException('Invalid comment cursor.');
    const size = Math.min(Math.max(1, Math.floor(limit) || REPLIES_MORE), COMMENTS_PAGE_MAX);
    const rows = await this.comments
      .find({ postId, deleted: false, parentId: commentId, ...(before ? { _id: { $lt: before } } : {}) })
      .sort({ _id: -1 })
      .limit(size + 1)
      .lean();
    const page = rows.slice(0, size);
    return {
      comments: await this.visibleTo(page, userId, post.isOwner),
      ...(rows.length > size ? { nextCursor: String(page[page.length - 1]._id) } : {}),
    };
  }
  async add(userId: string, postId: string, text: string, requestId: string, id?: string, parentId?: string, options: { byHand?: boolean } = {}) {
    const post = await this.posts.detail(userId, postId);
    // A reply answers a comment on this post that is still there. Answering a reply lands under
    // the same top-level comment: one level, never a tree.
    let parent: { id: string; userId: string } | undefined;
    if (parentId) {
      const gone = () => new NotFoundException({ code: 'COMMENT_GONE', message: 'That comment is no longer there.' });
      const target = isValidObjectId(parentId) ? await this.comments.findOne({ _id: parentId, postId, deleted: false }).lean() : null;
      if (!target) throw gone();
      const top = target.parentId ? await this.comments.findOne({ _id: target.parentId, postId, deleted: false }).lean() : target;
      if (!top) throw gone();
      if (target.userId !== userId && (await this.graph.between(userId, target.userId))?.blockedBy.length) throw gone();
      // The person answered is the one whose comment was tapped, even under someone else's thread.
      parent = { id: String(top._id), userId: target.userId };
    }
    const value = text.trim();
    if (!value || value.length > 1000)
      throw new BadRequestException('Write a comment of 1–1,000 characters.');
    const actor = await this.social.own(userId);
    // Spec 045: a person writing as a page run with AI is marked as such.
    const byPerson = !!options.byHand && (await this.social.postAuthor(userId))?.aiManaged === true;
    const filter = { postId, userId, requestId };
    let created = false;
    // Spec 031: a comment written offline carries the id the device gave it. A retry finds its
    // own row by `requestId`; a new one must not take an id anyone already has.
    if (id && !(await this.comments.exists(filter))) await assertFreeId(this.comments, id);
    try {
      const result = await this.comments.updateOne(
        filter,
        { $setOnInsert: { ...filter, ...withId(id), text: value, deleted: false, ...(byPerson ? { byPerson: true } : {}), ...(parent ? { parentId: parent.id, parentUserId: parent.userId } : {}) } },
        { upsert: true },
      );
      // A retried requestId returns the original comment and must not notify again.
      // A retried requestId returns the original comment and must not notify again.
      created = !!result.upsertedCount;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    const row = await this.comments.findOne(filter).lean();
    if (!row || row.deleted)
      throw new NotFoundException('Comment no longer available.');
    if (created) {
      const commentId = String(row._id);
      this.notifyOwner(post, userId, actor.displayName, { type: 'postComment', commentText: value, commentId });
      // The person answered hears about it too, unless they are the post's owner (told above).
      if (parent && parent.userId !== userId && parent.userId !== post.author.userId)
        void this.notifications.notify({
          type: 'commentReply',
          recipientId: parent.userId,
          actorId: userId,
          actorName: actor.displayName,
          targetId: post.id,
          commentText: value,
          commentId,
        });
    }
    return this.commentDto(row, userId, post.isOwner);
  }

  /**
   * The thread one comment sits in, for a link that points at it: its top-level comment with the
   * reply count, and the reply itself when the link is to a reply. 404 when it is gone or hidden.
   */
  async thread(userId: string, postId: string, commentId: string): Promise<PostComment> {
    const post = await this.posts.detail(userId, postId);
    const gone = () => new NotFoundException({ code: 'COMMENT_GONE', message: 'That comment is no longer there.' });
    const target = isValidObjectId(commentId) ? await this.comments.findOne({ _id: commentId, postId, deleted: false }).lean() : null;
    if (!target) throw gone();
    const top = target.parentId ? await this.comments.findOne({ _id: target.parentId, postId, deleted: false }).lean() : target;
    if (!top) throw gone();
    const [thread] = await this.visibleTo([top], userId, post.isOwner);
    if (!thread) throw gone();
    const replies = target.parentId
      ? [target]
      : await this.comments.find({ postId, deleted: false, parentId: String(top._id) }).sort({ _id: -1 }).limit(REPLIES_FIRST).lean();
    const blocked = await this.graph.blockedUserIds(userId);
    thread.replyCount = await this.comments.countDocuments({
      postId,
      deleted: false,
      parentId: String(top._id),
      ...(blocked.length ? { userId: { $nin: blocked } } : {}),
    });
    thread.replies = (await this.visibleTo(replies, userId, post.isOwner)).reverse();
    if (target.parentId && !thread.replies.length) throw gone();
    return thread;
  }
  /**
   * Likes or unlikes a comment or reply the viewer can see. Repeating either is a no-op; only a
   * new like tells the comment's author, never their own like. 404 COMMENT_GONE when the comment
   * is removed or either side blocked the other.
   */
  async setCommentLike(userId: string, postId: string, commentId: string, liked: boolean): Promise<{ likeCount: number; liked: boolean }> {
    const post = await this.posts.detail(userId, postId);
    const gone = () => new NotFoundException({ code: 'COMMENT_GONE', message: 'That comment is no longer there.' });
    const comment = isValidObjectId(commentId) ? await this.comments.findOne({ _id: commentId, postId, deleted: false }).lean() : null;
    if (!comment) {
      // Unliking what is gone is done (a retry from the device, or the comment was removed).
      if (!liked) return { likeCount: 0, liked: false };
      throw gone();
    }
    if (comment.userId !== userId && (await this.graph.between(userId, comment.userId))?.blockedBy.length) throw gone();
    if (liked) {
      try {
        const result = await this.commentLikes.updateOne({ commentId, userId }, { $setOnInsert: { commentId, postId, userId } }, { upsert: true });
        if (result.upsertedCount && comment.userId !== userId) {
          const actor = await this.social.postAuthor(userId);
          if (actor)
            void this.notifications.notify({
              type: 'commentLike',
              recipientId: comment.userId,
              actorId: userId,
              actorName: actor.displayName,
              targetId: post.id,
              commentText: comment.text,
              commentId,
            });
        }
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    } else {
      const removed = await this.commentLikes.deleteOne({ commentId, userId });
      if (removed?.deletedCount) void this.notifications.retract({ type: 'commentLike', recipientId: comment.userId, actorId: userId, targetId: post.id, commentId });
    }
    const [likeCount, mine] = await Promise.all([this.commentLikes.countDocuments({ commentId }), this.commentLikes.exists({ commentId, userId })]);
    return { likeCount, liked: !!mine };
  }

  async remove(userId: string, postId: string, commentId: string) {
    const post = await this.posts.detail(userId, postId);
    if (!isValidObjectId(commentId))
      throw new NotFoundException('Comment not found.');
    const removing = await this.comments.findOne({ _id: commentId, postId, deleted: false, ...(!post.isOwner ? { userId } : {}) }).lean();
    const result = await this.comments.updateOne(
      {
        _id: commentId,
        postId,
        deleted: false,
        ...(!post.isOwner ? { userId } : {}),
      },
      { $set: { deleted: true, text: '' } },
    );
    if (result.matchedCount && removing && post.author) void this.retractComment(post.author.userId, post.id, removing);
    // A removed comment takes its replies with it.
    if (result.matchedCount) await this.comments.updateMany({ postId, parentId: commentId, deleted: false }, { $set: { deleted: true, text: '' } });
    if (!result.matchedCount) {
      // Spec 031: removing a comment already removed (a retry, or another device) is done.
      const gone = await this.comments.exists({
        _id: commentId,
        postId,
        deleted: true,
        ...(!post.isOwner ? { userId } : {}),
      });
      if (!gone) throw new NotFoundException('Comment not found.');
    }
    return { success: true };
  }

  /** LP-196: a removed comment's notification, and a reply's to the comment it answered. */
  private async retractComment(ownerId: string, postId: string, row: PostCommentRecord & { _id: unknown }) {
    const commentId = String(row._id);
    void this.notifications.retract({ type: 'postComment', recipientId: ownerId, actorId: row.userId, targetId: postId, commentId });
    if (row.parentId) {
      const parent = await this.comments.findOne({ _id: row.parentId }).select('userId').lean();
      if (parent) void this.notifications.retract({ type: 'commentReply', recipientId: parent.userId, actorId: row.userId, targetId: postId, commentId });
    }
  }
}
