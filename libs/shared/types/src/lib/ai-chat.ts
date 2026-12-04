import type { Id, IsoDate } from './common';
import type { MealGuessProvider } from './meal-guess';
import type { MealSlot, PlanRuleInput } from './nutrition';
import type { PlanTarget } from './training';

/**
 * LP-54 (spec 054): the AI chat. One conversation per person, on their own diary, with facts it
 * remembers that the person can see and delete. It never logs anything itself: it proposes a
 * card and the person taps Log.
 */
export const AI_CHAT_MAX_LENGTH = 2000;
export const AI_MEMORY_MAX = 40;
export const AI_MEMORY_MAX_LENGTH = 200;

/** One food in a proposed log: the person's own food, or one from the world database. */
export interface AiLogItem {
  /** `estimate` (LP-81): an item of a scan the AI estimated; Log makes it a food first. */
  ref:
    | { kind: 'own'; foodId: Id }
    | { kind: 'world'; worldId: string }
    | { kind: 'estimate'; per100: { energyKcal: number; proteinMg: number; carbMg: number; fatMg: number }; fromLabel?: true; brand?: string };
  /** LP-81: the scan item it came from, marked logged when the card is. */
  scan?: { id: Id; index: number };
  name: string;
  amount: number;
  unit: 'g' | 'ml';
  energyKcal: number;
  proteinMg: number;
}

export interface AiLogCard {
  id: string;
  kind: 'log';
  day: IsoDate;
  slot: MealSlot;
  items: AiLogItem[];
  status: 'proposed' | 'logged' | 'dismissed';
}

/**
 * LP-100: a new food the coach proposes (from a label in a photo, or its own estimate), and
 * optionally an amount to log of it. Nothing is saved until the person taps Add.
 */
export interface AiFoodCard {
  id: string;
  kind: 'food';
  food: {
    name: string;
    brand?: string;
    unit: 'g' | 'ml';
    /** Whole kcal and whole milligrams per 100 of the unit. */
    per100: { energyKcal: number; proteinMg: number; carbMg: number; fatMg: number; sugarMg?: number; satFatMg?: number; fibreMg?: number; sodiumMg?: number };
    servingSize: number;
    /** Where the numbers come from: copied from a label, or the AI's own estimate. */
    source: 'label' | 'estimate';
  };
  log?: { day: IsoDate; slot: MealSlot; amount: number; energyKcal: number; proteinMg: number };
  /** `logged` here means added (and logged, when the card had an amount). */
  status: 'proposed' | 'logged' | 'dismissed';
  /** The food made when the person tapped Add. */
  foodId?: Id;
}

/**
 * LP-120: a training plan the coach proposes, from exercises the person can use. Nothing is saved
 * until they tap Save; then it is one of their own plans like any other (`planId`).
 */
export interface AiTrainingPlanCard {
  id: string;
  kind: 'trainingPlan';
  plan: {
    name: string;
    description?: string;
    workouts: {
      /** An existing workout of the plan being changed, kept (its history and "next up" stay). */
      id?: Id;
      name: string;
      exercises: { exerciseId: Id; name: string; restSeconds?: number; note?: string; targets: PlanTarget[] }[];
    }[];
  };
  /** LP-197: changes to one of their own plans instead of a new one; what changed, in words. */
  replaces?: { id: Id; name: string };
  changes?: string;
  status: 'proposed' | 'logged' | 'dismissed';
  planId?: Id;
}

/**
 * LP-121: a meal plan the coach proposes, from the person's foods and the food database (a
 * database food becomes one of theirs when they save). Nothing is saved until they tap Save.
 */
export interface AiMealPlanCard {
  id: string;
  kind: 'mealPlan';
  plan: {
    name: string;
    description?: string;
    /** An entry is a food (`ref`) or, LP-197, one of their recipes already in the plan (`savedMealId`). */
    /** LP-199: rules for every day. Absent on a change: the plan keeps its own. */
    rules?: PlanRuleInput[];
    days: { id?: Id; name: string; entries: (Omit<AiLogItem, 'ref'> & { ref?: AiLogItem['ref']; savedMealId?: Id; slot: MealSlot })[]; rules?: PlanRuleInput[] }[];
  };
  /** LP-197: changes to one of their own meal plans instead of a new one. */
  replaces?: { id: Id; name: string };
  changes?: string;
  status: 'proposed' | 'logged' | 'dismissed';
  mealPlanId?: Id;
}

export type AiCard = AiLogCard | AiFoodCard | AiTrainingPlanCard | AiMealPlanCard;

export interface AiChatMessage {
  id: Id;
  role: 'user' | 'assistant';
  text: string;
  cards?: AiCard[];
  /** The answer came from the fallback model (the month's budget was spent). */
  onStandard?: true;
  /** LP-83: a photo the person sent; links are signed and absent once its 90 days are over. */
  photo?: { thumbUrl?: string; photoUrl?: string };
  /** LP-102: the meal scan this message brought into the chat. */
  scanId?: Id;
  createdAt: string;
}

export interface AiMemory {
  id: Id;
  text: string;
  createdAt: string;
}

export interface AiChatView {
  /** Whether this person may chat now, and why not. */
  enabled: boolean;
  limitMessage?: string;
  /** LP-124: the person is on Free and ran out: the coach shows the Plus offer under the message. */
  offerPlus?: boolean;
  provider?: MealGuessProvider;
  /** Agreed to the diary going to this provider with each message. */
  consented: boolean;
  messages: AiChatMessage[];
  hasMore: boolean;
  memories: AiMemory[];
}

/** LP-198: `GET /ai/chat/progress`: what the coach has done so far in the turn in flight, oldest first. */
export interface AiChatProgress {
  steps: string[];
}

export interface AiChatSendResult {
  messages: AiChatMessage[];
}
