import type { Id, IsoDate } from './common';
import type { MealGuessProvider } from './meal-guess';
import type { MealSlot } from './nutrition';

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
    | { kind: 'estimate'; per100: { energyKcal: number; proteinMg: number; carbMg: number; fatMg: number } };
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

export interface AiChatMessage {
  id: Id;
  role: 'user' | 'assistant';
  text: string;
  cards?: AiLogCard[];
  /** The answer came from the fallback model (the month's budget was spent). */
  onStandard?: true;
  /** LP-83: a photo the person sent; links are signed and absent once its 90 days are over. */
  photo?: { thumbUrl?: string; photoUrl?: string };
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
  provider?: MealGuessProvider;
  /** Agreed to the diary going to this provider with each message. */
  consented: boolean;
  messages: AiChatMessage[];
  hasMore: boolean;
  memories: AiMemory[];
}

export interface AiChatSendResult {
  messages: AiChatMessage[];
}
