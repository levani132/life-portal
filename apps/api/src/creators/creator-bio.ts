import { Body, ConflictException, Controller, Get, Header, Injectable, NotFoundException, Param, Put } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsString, MaxLength } from 'class-validator';
import type { Model } from 'mongoose';
import { CREATOR_BIO_BASE, CREATOR_BIO_NAME_PATTERN, CREATOR_BIO_OLD_NAME_DAYS, type CreatorBioNameInput, type CreatorBioTarget } from '@life-portal/shared-types';
import { AsPerson } from '../auth/acting';
import { CurrentUser, Public } from '../auth/current-user.decorator';
import { SocialService } from '../social/social.module';
import { TrybeBrandClient, trybeFailed, type TrybeSubmissionInfo } from './trybe-brand';

/**
 * LP-355: a creator's bio link, `https://lifeportal.one/c/<name>`. Trybe's codes are per video, so
 * this is the one link a creator puts in their bio: the web's `/c/[name]` route asks
 * `GET /public/creators/bio/:name` for the code of the creator's newest approved video and sends
 * the visitor to `/join?trybe=<code>&via=bio` (or plain `/join`).
 *
 * The name is the creator's LifePortal username by default (`defaultBioName`), changed at most
 * once; unique among current names and names changed away from in the last 90 days, which keep
 * redirecting; never a reserved word.
 */

/** Words that are pages, roles or ours. */
export const BIO_RESERVED = new Set([
  'about', 'account', 'admin', 'api', 'app', 'apps', 'auth', 'billing', 'blog', 'c', 'contact', 'creator', 'creators', 'developer', 'download', 'help',
  'join', 'lifeportal', 'life_portal', 'login', 'logout', 'me', 'mod', 'moderator', 'new', 'null', 'official', 'plus', 'pricing', 'privacy', 'register',
  'root', 'rules', 'security', 'settings', 'signin', 'signup', 'staff', 'support', 'system', 'team', 'terms', 'trybe', 'undefined', 'www',
]);

/** Why a name cannot be a bio name, or undefined. */
export function bioNameProblem(name: string): 'format' | 'reserved' | undefined {
  if (!CREATOR_BIO_NAME_PATTERN.test(name)) return 'format';
  return BIO_RESERVED.has(name) ? 'reserved' : undefined;
}

/** A name from a username (or another name): lower case, `[a-z0-9_]` only, at most 30; undefined below 3. */
export function defaultBioName(value: string | undefined): string | undefined {
  const name = (value ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 30);
  return name.length >= 3 ? name : undefined;
}

/** Names to try for a default, in order: the base, then `base2`…`base9`, then four random digits. */
export function bioNameCandidates(base: string, random = () => String(Math.floor(1000 + Math.random() * 9000))): string[] {
  const out = [base];
  for (let n = 2; n <= 9; n++) out.push(`${base.slice(0, 29)}${n}`);
  out.push(`${base.slice(0, 25)}_${random()}`);
  return out.filter((name) => !bioNameProblem(name));
}

/**
 * The code of the creator's most recently approved submission: Trybe lists only what the brand
 * can see, so a submission with a `status` must be `approved`; newest `submittedAt` first.
 */
export function latestApprovedCode(items: TrybeSubmissionInfo[], creatorId: string): string | undefined {
  return items
    .filter((item) => item.creator.id === creatorId && (!item.status || item.status === 'approved'))
    .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '') || a.code.localeCompare(b.code))[0]?.code;
}

export interface BioRow {
  userId: string;
  status: string;
  trybeCreatorId?: string;
  name?: string;
  bioName?: string;
  bioNameChangedAt?: Date;
  bioOldNames?: { name: string; until: Date }[];
}

class BioNameDto implements CreatorBioNameInput {
  @IsString() @MaxLength(40) name!: string;
}

@Injectable()
export class CreatorBioService {
  constructor(
    /** `CreatorApplicationRow` (creators.module.ts), by name so this file does not import that one back. */
    @InjectModel('CreatorApplicationRow') private readonly rows: Model<BioRow>,
    private readonly social: SocialService,
    private readonly trybe: TrybeBrandClient,
  ) {}

  /** Whether `name` is free for `userId`: no other application has it now or changed away from it under 90 days ago. */
  private async free(name: string, userId: string, now: Date): Promise<boolean> {
    return !(await this.rows.exists({ userId: { $ne: userId }, $or: [{ bioName: name }, { bioOldNames: { $elemMatch: { name, until: { $gt: now } } } }] }));
  }

  /**
   * An approved, linked creator's bio name, given the default the first time it is asked for: their
   * username (or the name they applied with), else the first free variant. Undefined otherwise.
   */
  async nameOf(row: BioRow, now = new Date()): Promise<string | undefined> {
    if (row.status !== 'approved' || !row.trybeCreatorId) return undefined;
    if (row.bioName) return row.bioName;
    const username = (await this.social.authors([row.userId])).get(row.userId)?.username;
    const base = defaultBioName(username) ?? defaultBioName(row.name) ?? 'creator';
    for (const name of bioNameCandidates(base)) {
      if (!(await this.free(name, row.userId, now))) continue;
      try {
        const set = await this.rows.updateOne({ userId: row.userId, bioName: { $exists: false } }, { $set: { bioName: name } });
        if (set.modifiedCount) return name;
        return (await this.rows.findOne({ userId: row.userId }).select('bioName').lean())?.bioName;
      } catch (error) {
        // Taken a moment ago by someone else (the unique index): try the next.
        if ((error as { code?: number })?.code !== 11000) throw error;
      }
    }
    return undefined;
  }

  /** The creator changes their bio name, once. The old one keeps redirecting for 90 days. */
  async change(userId: string, wanted: string, now = new Date()): Promise<{ name: string; url: string }> {
    const row = await this.rows.findOne({ userId, status: 'approved' }).lean();
    if (!row?.trybeCreatorId) throw new NotFoundException({ code: 'NOT_A_CREATOR', message: 'This is for approved creators.' });
    const current = await this.nameOf(row, now);
    const name = wanted.trim().toLowerCase();
    if (name === current) return { name, url: `${CREATOR_BIO_BASE}${name}` };
    if (row.bioNameChangedAt) throw new ConflictException({ code: 'ALREADY_CHANGED', message: 'Your link’s name can be changed once, and it has been.' });
    const problem = bioNameProblem(name);
    if (problem === 'format') throw new ConflictException({ code: 'BAD_NAME', message: 'Use 3 to 30 lowercase letters, digits or _.' });
    if (problem === 'reserved' || !(await this.free(name, userId, now))) throw new ConflictException({ code: 'NAME_TAKEN', message: 'That name is taken. Try another.' });
    const until = new Date(now.getTime() + CREATOR_BIO_OLD_NAME_DAYS * 86_400_000);
    try {
      const done = await this.rows.updateOne(
        { userId, bioNameChangedAt: { $exists: false }, ...(current ? { bioName: current } : {}) },
        { $set: { bioName: name, bioNameChangedAt: now }, ...(current ? { $push: { bioOldNames: { name: current, until } } } : {}) },
      );
      if (!done.modifiedCount) throw new ConflictException({ code: 'ALREADY_CHANGED', message: 'Your link’s name can be changed once, and it has been.' });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) throw new ConflictException({ code: 'NAME_TAKEN', message: 'That name is taken. Try another.' });
      throw error;
    }
    return { name, url: `${CREATOR_BIO_BASE}${name}` };
  }

  /**
   * Where `/c/<name>` sends a visitor: the code of the newest approved video of the approved,
   * linked creator who has this name now (or had it under 90 days ago), from the cached List
   * submissions; `{}` for anything else, never an error. The code is public: it is in every link
   * of that video.
   */
  async resolve(raw: string, now = new Date()): Promise<CreatorBioTarget> {
    const name = raw.trim().toLowerCase();
    if (!CREATOR_BIO_NAME_PATTERN.test(name)) return {};
    const row = await this.rows
      .findOne({ status: 'approved', trybeCreatorId: { $exists: true }, $or: [{ bioName: name }, { bioOldNames: { $elemMatch: { name, until: { $gt: now } } } }] })
      .select('trybeCreatorId')
      .lean();
    if (!row?.trybeCreatorId) return {};
    const listed = await this.trybe.submissions();
    if (trybeFailed(listed)) return {};
    const code = latestApprovedCode((listed as { body: { items: TrybeSubmissionInfo[] } }).body.items, row.trybeCreatorId);
    return code ? { code } : {};
  }
}

/** The creator's own bio name. Closed to pages. */
@AsPerson()
@Controller('creators/me/bio-name')
export class MyCreatorBioController {
  constructor(private readonly bio: CreatorBioService) {}

  @Put() change(@CurrentUser('userId') userId: string, @Body() dto: BioNameDto) {
    return this.bio.change(userId, dto.name);
  }
}

/**
 * LP-355: the one open read the bio link needs, for the web's `/c/[name]` route: a public video
 * code or nothing. No account, name or creator id leaves it.
 */
@Public()
@AsPerson()
@Controller('public/creators/bio')
export class PublicCreatorBioController {
  constructor(private readonly bio: CreatorBioService) {}

  @Get(':name') @Header('Cache-Control', 'no-store') resolve(@Param('name') name: string) {
    return this.bio.resolve(name.slice(0, 40));
  }
}
