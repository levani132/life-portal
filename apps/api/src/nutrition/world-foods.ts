import { Controller, Get, Inject, Injectable, Logger, NotFoundException, Post } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { isValidObjectId, type Model } from 'mongoose';
import type {
  BarcodeLookupResponse,
  FoodLookupResponse,
  FoodLookupResult,
  WorldFoodSource,
  WorldFoodStats,
  WorldImportStatus,
} from '@life-portal/shared-types';
import { AccessService } from '../access/access.module';
import { CurrentUser } from '../auth/current-user.decorator';
import { CONFIG, type AppConfig } from '../config/configuration';
import { MediaService } from '../media/media.service';
import { OpenFoodFactsProvider } from './openfoodfacts.provider';

/**
 * Spec 050: the world food catalogue. One shared collection of products, with no `userId`, that
 * grows every time anyone looks something up: each Open Food Facts product a search or a scan
 * returns is kept here, and the USDA's basic foods are imported once by the developer. A search
 * reads this first and asks Open Food Facts only when the catalogue has too little, within a
 * server-wide budget, because Open Food Facts allows about 10 searches a minute per address and
 * every person shares the server's.
 *
 * The catalogue is a cache of public data, never anyone's record: adding a product to one's foods
 * copies it into a `foods` row of their own, exactly as importing from Open Food Facts always did,
 * so a correction there never moves a past meal (the facts snapshot still applies on logging).
 */
@Schema({ collection: 'world_foods', timestamps: true, versionKey: false })
export class WorldFoodRow {
  @Prop({ type: String, required: true, enum: ['off', 'usda'] }) source!: WorldFoodSource;
  /** Open Food Facts: the product code. USDA: the FDC id. Unique with `source`. */
  @Prop({ required: true }) ref!: string;
  @Prop() barcode?: string;
  @Prop({ required: true, maxlength: 300 }) name!: string;
  @Prop({ maxlength: 200 }) brand?: string;
  @Prop({ type: String, required: true, enum: ['g', 'ml'] }) unit!: 'g' | 'ml';
  @Prop() servingSize?: number;
  @Prop({ required: true }) energyKcalPer100!: number;
  @Prop() proteinMgPer100?: number;
  @Prop() fatMgPer100?: number;
  @Prop() carbMgPer100?: number;
  @Prop() fibreMgPer100?: number;
  @Prop() sugarMgPer100?: number;
  @Prop() satFatMgPer100?: number;
  @Prop() sodiumMgPer100?: number;
  /** Open Food Facts' address for the photo: fetched once by the server, never sent to a phone. */
  @Prop() imageUrl?: string;
  /** Our own copy of the photo (spec 050), signed per read like every stored image. */
  @Prop({ type: Object }) image?: { key: string; width: number; height: number };
  /** When the server last tried to keep the photo, so a broken one is not fetched on every search. */
  @Prop() photoTriedAt?: Date;
  @Prop({ required: true }) attribution!: string;
  /** Lower-cased words of the name and brand: the search matches the start of each. */
  @Prop({ type: [String], default: [] }) words!: string[];
  /** How many times someone has added it to their foods. A count, never who. */
  @Prop({ default: 0 }) uses!: number;
  @Prop() lastUsedAt?: Date;
}
export const WorldFoodSchema = SchemaFactory.createForClass(WorldFoodRow);
WorldFoodSchema.index({ source: 1, ref: 1 }, { unique: true });
WorldFoodSchema.index({ barcode: 1 }, { sparse: true });
WorldFoodSchema.index({ words: 1, uses: -1 });

/** Where an import has got to, so a restart or a rate limit carries on instead of starting over. */
@Schema({ collection: 'world_food_imports', timestamps: true, versionKey: false })
export class WorldFoodImportRow {
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ type: String, required: true, default: 'idle' }) status!: WorldImportStatus;
  @Prop({ default: 0 }) page!: number;
  @Prop({ default: 0 }) imported!: number;
  @Prop() error?: string;
}
export const WorldFoodImportSchema = SchemaFactory.createForClass(WorldFoodImportRow);

export type WorldFoodRecord = WorldFoodRow & { _id: unknown };
type Row = WorldFoodRecord;

/** Fewer catalogue hits than this and a search also asks Open Food Facts. */
const ENOUGH_HITS = 8;
const MAX_HITS = 20;
const USDA_PAGE_SIZE = 200;
/** How long a search waits for photos it is fetching for the first time. */
const PHOTO_WAIT_MS = 1500;
/** A photo that could not be fetched is tried again after this long. */
const PHOTO_RETRY_MS = 7 * 24 * 60 * 60 * 1000;
const USDA_BASE = 'https://api.nal.usda.gov/fdc/v1';
const USDA_ATTRIBUTION = 'Source: USDA FoodData Central (public domain).';

/** Requests allowed in a sliding minute, for the whole server. */
export class Budget {
  private times: number[] = [];
  constructor(private readonly perMinute: number, private readonly now: () => number = Date.now) {}
  take(): boolean {
    const at = this.now();
    this.times = this.times.filter((time) => at - time < 60_000);
    if (this.times.length >= this.perMinute) return false;
    this.times.push(at);
    return true;
  }
}

/** The words a name is found by: lower-cased, accents dropped, punctuation as spaces. */
export function searchWords(...parts: (string | undefined)[]): string[] {
  const text = parts
    .filter(Boolean)
    .join(' ')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
  return [...new Set(text.split(' ').filter((word) => word.length > 0))].slice(0, 40);
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface UsdaNutrient {
  number?: string;
  name?: string;
  amount?: number;
  unitName?: string;
}
export interface UsdaFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  brandOwner?: string;
  foodNutrients?: UsdaNutrient[];
}

/**
 * One USDA food (the API's abridged form, amounts per 100 g) in the catalogue's shape, or
 * nothing when it has no energy figure. A missing nutrient stays absent, as with Open Food Facts.
 */
export function usdaToResult(food: UsdaFood): FoodLookupResult | undefined {
  const name = food.description?.trim();
  if (!food.fdcId || !name) return undefined;
  const byNumber = new Map<string, UsdaNutrient>();
  for (const nutrient of food.foodNutrients ?? []) {
    if (nutrient.number && typeof nutrient.amount === 'number' && Number.isFinite(nutrient.amount) && nutrient.amount >= 0) {
      byNumber.set(nutrient.number, nutrient);
    }
  }
  const mg = (...numbers: string[]): number | undefined => {
    for (const number of numbers) {
      const found = byNumber.get(number);
      if (!found) continue;
      const unit = (found.unitName ?? '').toLowerCase();
      const factor = unit === 'g' ? 1000 : unit === 'mg' ? 1 : unit === 'ug' || unit === 'µg' ? 0.001 : undefined;
      if (factor != null) return Math.round((found.amount as number) * factor);
    }
    return undefined;
  };
  const kcal = (() => {
    for (const number of ['208', '957', '958']) {
      const found = byNumber.get(number);
      if (found && (found.unitName ?? '').toLowerCase() === 'kcal') return Math.round(found.amount as number);
    }
    const kj = byNumber.get('268');
    return kj ? Math.round((kj.amount as number) / 4.184) : undefined;
  })();
  if (kcal == null) return undefined;
  const result: FoodLookupResult = {
    code: String(food.fdcId),
    name,
    unit: 'g',
    servingSize: 100,
    energyKcalPer100: kcal,
    attribution: `${USDA_ATTRIBUTION} https://fdc.nal.usda.gov/food-details/${food.fdcId}/nutrients`,
  };
  const set = (key: keyof FoodLookupResult, value: number | undefined) => {
    if (value != null) (result as unknown as Record<string, number>)[key] = value;
  };
  set('proteinMgPer100', mg('203'));
  set('fatMgPer100', mg('204'));
  set('carbMgPer100', mg('205'));
  set('fibreMgPer100', mg('291'));
  set('sugarMgPer100', mg('269', '2000'));
  set('satFatMgPer100', mg('606'));
  set('sodiumMgPer100', mg('307'));
  return result;
}

function toResult(row: Row, imageUrl?: string): FoodLookupResult {
  const result: FoodLookupResult = {
    code: row.ref,
    name: row.name,
    unit: row.unit,
    attribution: row.attribution,
    worldId: String(row._id),
    worldSource: row.source,
    energyKcalPer100: row.energyKcalPer100,
  };
  for (const key of ['brand', 'servingSize', 'proteinMgPer100', 'fatMgPer100', 'carbMgPer100', 'fibreMgPer100', 'sugarMgPer100', 'satFatMgPer100', 'sodiumMgPer100'] as const) {
    const value = row[key];
    if (value != null) (result as unknown as Record<string, unknown>)[key] = value;
  }
  if (imageUrl) result.imageUrl = imageUrl;
  return result;
}

@Injectable()
export class WorldFoodsService {
  private readonly logger = new Logger(WorldFoodsService.name);
  /** Below Open Food Facts' own limits (10 searches, 15 product reads a minute), shared by all. */
  private readonly searchBudget = new Budget(8);
  private readonly productBudget = new Budget(12);
  private importing?: Promise<void>;

  constructor(
    @InjectModel(WorldFoodRow.name) private readonly rows: Model<WorldFoodRow>,
    @InjectModel(WorldFoodImportRow.name) private readonly imports: Model<WorldFoodImportRow>,
    private readonly off: OpenFoodFactsProvider,
    private readonly access: AccessService,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly media: MediaService,
  ) {}

  /**
   * The rows as results, each with its photo when we keep one. Photos not kept yet are fetched
   * now; whatever arrives within `waitMs` is shown, the rest is kept for the next search.
   */
  private async show(rows: Row[], waitMs = PHOTO_WAIT_MS): Promise<FoodLookupResult[]> {
    const keeping = this.keepPhotos(rows).catch(() => undefined);
    await Promise.race([keeping, new Promise((resolve) => setTimeout(resolve, waitMs))]);
    return Promise.all(rows.map(async (row) => toResult(row, row.image ? await this.media.signKey(row.image.key) : undefined)));
  }

  private async keepPhotos(rows: Row[]): Promise<void> {
    const retryBefore = Date.now() - PHOTO_RETRY_MS;
    const due = rows.filter((row) => row.imageUrl && !row.image && (!row.photoTriedAt || new Date(row.photoTriedAt).getTime() < retryBefore));
    if (due.length === 0) return;
    await this.rows.updateMany({ _id: { $in: due.map((row) => row._id) } }, { $set: { photoTriedAt: new Date() } });
    await Promise.all(
      due.map(async (row) => {
        const image = await this.media.storeWorldFoodPhoto(String(row._id), row.imageUrl as string);
        if (!image) return;
        row.image = image;
        await this.rows.updateOne({ _id: row._id }, { $set: { image } });
      }),
    ).catch(() => undefined);
  }

  get status() {
    return this.off.status;
  }

  /** The catalogue first; Open Food Facts too when it has too little and the budget allows. */
  async search(query: string, options: { live?: boolean } = {}): Promise<FoodLookupResponse> {
    const words = searchWords(query);
    if (query.trim().length < 3 || words.length === 0) return { available: true, results: [] };
    const found = (await this.rows
      .find({ words: { $all: words.map((word) => new RegExp(`^${escape(word)}`)) } })
      .sort({ uses: -1, name: 1 })
      .limit(MAX_HITS * 3)
      .lean()) as Row[];
    // Shorter names first among equals: "Banana, raw" before "Banana bread with walnuts".
    found.sort((a, b) => b.uses - a.uses || a.name.length - b.name.length);
    const top = found.slice(0, MAX_HITS);
    if (top.length >= ENOUGH_HITS) return { available: true, results: await this.show(top) };
    // The meal guess reads the catalogue alone: it must not spend the people's Open Food Facts budget.
    if (options.live === false) return { available: true, results: await this.show(top, 0) };

    if (!this.searchBudget.take()) {
      return {
        available: true,
        results: await this.show(top),
        ...(top.length === 0 ? { reason: 'Many people are searching right now. Try again in a minute, or add the food by hand.' } : {}),
      };
    }
    const live = await this.off.search(query);
    const kept = await this.keep('off', live.results);
    const seen = new Set(top.map((row) => String(row._id)));
    const merged = [...top, ...kept.filter((row) => !seen.has(String(row._id)))].slice(0, MAX_HITS);
    if (!live.available && merged.length === 0) return { available: false, reason: live.reason, results: [] };
    return { available: true, results: await this.show(merged) };
  }

  /** A barcode: the catalogue, then Open Food Facts, whose answer is kept for the next person. */
  async byBarcode(code: string): Promise<BarcodeLookupResponse> {
    const clean = code.replace(/\D/g, '');
    if (!clean) return { available: true };
    const row = (await this.rows.findOne({ barcode: clean }).lean()) as Row | null;
    if (row) return { available: true, result: (await this.show([row]))[0] };
    if (!this.productBudget.take()) {
      return { available: false, reason: 'Many people are scanning right now. Try again in a minute, or add the food by hand.' };
    }
    const live = await this.off.byBarcode(clean);
    if (!live.result) return live;
    const [kept] = await this.keep('off', [live.result]);
    // A product without a calorie figure is not kept, but the form can still start from it (no photo).
    if (!kept) return { available: true, result: { ...live.result, imageUrl: undefined } };
    return { available: true, result: (await this.show([kept]))[0] };
  }

  async get(id: string): Promise<Row> {
    const row = isValidObjectId(id) ? ((await this.rows.findById(id).lean()) as Row | null) : null;
    if (!row) throw new NotFoundException('That food is no longer in the catalogue. Search again.');
    return row;
  }

  /** Counted when someone adds it to their foods; popular products rise in everyone's search. */
  async used(id: string): Promise<void> {
    await this.rows.updateOne({ _id: id }, { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } });
  }

  /** Keeps what a source returned (refreshing rows it already had) and answers with the rows. */
  async keep(source: WorldFoodSource, results: FoodLookupResult[]): Promise<Row[]> {
    const usable = results.filter((result) => result.energyKcalPer100 != null && result.name.trim());
    if (usable.length === 0) return [];
    await this.rows.bulkWrite(
      usable.map((result) => {
        const set: Record<string, unknown> = {
          name: result.name.slice(0, 300),
          unit: result.unit,
          energyKcalPer100: result.energyKcalPer100,
          attribution: result.attribution,
          words: searchWords(result.name, result.brand),
        };
        const unset: Record<string, ''> = {};
        const barcode = source === 'off' && /^\d{6,20}$/.test(result.code) ? result.code : undefined;
        const optional = {
          brand: result.brand?.slice(0, 200),
          barcode,
          servingSize: result.servingSize,
          proteinMgPer100: result.proteinMgPer100,
          fatMgPer100: result.fatMgPer100,
          carbMgPer100: result.carbMgPer100,
          fibreMgPer100: result.fibreMgPer100,
          sugarMgPer100: result.sugarMgPer100,
          satFatMgPer100: result.satFatMgPer100,
          sodiumMgPer100: result.sodiumMgPer100,
          imageUrl: result.imageUrl,
        };
        for (const [key, value] of Object.entries(optional)) {
          if (value == null) unset[key] = '';
          else set[key] = value;
        }
        return {
          updateOne: {
            filter: { source, ref: result.code },
            update: { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), $setOnInsert: { uses: 0 } },
            upsert: true,
          },
        };
      }),
      { ordered: false },
    );
    const rows = (await this.rows.find({ source, ref: { $in: usable.map((result) => result.code) } }).lean()) as Row[];
    const byRef = new Map(rows.map((row) => [row.ref, row]));
    return usable.flatMap((result) => {
      const row = byRef.get(result.code);
      return row ? [row] : [];
    });
  }

  // ---------------------------------------------------------------- the developer's side

  async stats(userId: string): Promise<WorldFoodStats> {
    this.access.requireDeveloper(userId);
    const [off, usda, used, state] = await Promise.all([
      this.rows.countDocuments({ source: 'off' }),
      this.rows.countDocuments({ source: 'usda' }),
      this.rows.countDocuments({ uses: { $gt: 0 } }),
      this.imports.findOne({ key: 'usda' }).lean(),
    ]);
    const updatedAt = (state as unknown as { updatedAt?: Date } | null)?.updatedAt;
    return {
      total: off + usda,
      bySource: { off, usda },
      used,
      usda: {
        status: state?.status ?? 'idle',
        page: state?.page ?? 0,
        imported: state?.imported ?? 0,
        keySet: this.config.usdaApiKey !== 'DEMO_KEY',
        ...(state?.error ? { error: state.error } : {}),
        ...(updatedAt ? { updatedAt: updatedAt.toISOString() } : {}),
      },
    };
  }

  /** Starts the USDA import, or carries on where it stopped. Answers at once; it runs in the background. */
  async startUsda(userId: string, restart = false): Promise<WorldFoodStats> {
    this.access.requireDeveloper(userId);
    const state = await this.imports.findOne({ key: 'usda' }).lean();
    if (restart || state?.status === 'done') {
      await this.imports.updateOne({ key: 'usda' }, { $set: { status: 'idle', page: 0, imported: 0 }, $unset: { error: '' } }, { upsert: true });
    }
    this.runUsda();
    return this.stats(userId);
  }

  /** A paused import (the demo key's hourly limit, or a restart mid-run) carries on by itself. */
  @Cron(CronExpression.EVERY_HOUR, { name: 'world-foods-usda' })
  async resumeUsda(): Promise<void> {
    if (this.config.disableSchedules) return;
    const state = await this.imports.findOne({ key: 'usda' }).lean();
    if (state && (state.status === 'paused' || state.status === 'running')) this.runUsda();
  }

  private runUsda(): void {
    if (this.importing) return;
    this.importing = this.importUsda()
      .catch((error: unknown) => {
        this.logger.warn(`USDA import stopped: ${error instanceof Error ? error.message : String(error)}`);
      })
      .finally(() => {
        this.importing = undefined;
      });
  }

  private async importUsda(): Promise<void> {
    const set = (fields: Partial<WorldFoodImportRow>, unsetError = true) =>
      this.imports.updateOne({ key: 'usda' }, { $set: fields, ...(unsetError ? { $unset: { error: '' } } : {}) }, { upsert: true });
    await set({ status: 'running' });
    for (;;) {
      const state = await this.imports.findOne({ key: 'usda' }).lean();
      const page = state?.page ?? 0;
      let response: Response;
      try {
        // The key goes in the query, as the API asks; the address is never logged.
        response = await fetch(`${USDA_BASE}/foods/list?api_key=${encodeURIComponent(this.config.usdaApiKey)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ dataType: ['Foundation', 'SR Legacy'], pageSize: USDA_PAGE_SIZE, pageNumber: page, sortBy: 'fdcId', sortOrder: 'asc' }),
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        await set({ status: 'paused', error: 'USDA did not answer. It carries on within the hour.' }, false);
        return;
      }
      if (response.status === 429) {
        await set({ status: 'paused', error: 'Paused at USDA’s hourly limit. It carries on by itself within the hour.' }, false);
        return;
      }
      if (response.status === 401 || response.status === 403) {
        await set({ status: 'failed', error: 'USDA refused the key. Check USDA_API_KEY on Render.' }, false);
        return;
      }
      if (!response.ok) {
        await set({ status: 'paused', error: `USDA answered ${response.status}. It tries again within the hour.` }, false);
        return;
      }
      const foods = (await response.json()) as UsdaFood[];
      const results = (Array.isArray(foods) ? foods : []).map(usdaToResult).filter((result): result is FoodLookupResult => !!result);
      await this.keep('usda', results);
      const done = !Array.isArray(foods) || foods.length < USDA_PAGE_SIZE;
      await this.imports.updateOne(
        { key: 'usda' },
        { $set: { page: page + 1, status: done ? 'done' : 'running' }, $inc: { imported: results.length }, $unset: { error: '' } },
      );
      if (done) return;
      const remaining = Number(response.headers.get('x-ratelimit-remaining'));
      if (Number.isFinite(remaining) && remaining <= 1) {
        await set({ status: 'paused', error: 'Paused at USDA’s hourly limit. It carries on by itself within the hour.' }, false);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

/** Developer only: the catalogue's size and the USDA import. */
@Controller('nutrition/world')
export class WorldFoodsController {
  constructor(private readonly world: WorldFoodsService) {}

  @Get('stats')
  stats(@CurrentUser('userId') userId: string) {
    return this.world.stats(userId);
  }

  @Post('usda')
  usda(@CurrentUser('userId') userId: string) {
    return this.world.startUsda(userId);
  }

  @Post('usda/restart')
  restart(@CurrentUser('userId') userId: string) {
    return this.world.startUsda(userId, true);
  }
}
