/**
 * LP-54: which earlier messages go with a new one. The newest first, until about `budgetChars`
 * of text (≈ 4 characters a token) or `maxCount` messages; never a cut message, and the window
 * always starts with the person's message so the provider sees a well-formed conversation.
 * Messages arrive oldest first and leave oldest first.
 */
export function chatWindow<T extends { role: 'user' | 'assistant'; text: string }>(messages: T[], budgetChars: number, maxCount: number): T[] {
  const kept: T[] = [];
  let used = 0;
  for (let index = messages.length - 1; index >= 0 && kept.length < maxCount; index -= 1) {
    const length = messages[index].text.length;
    if (kept.length > 0 && used + length > budgetChars) break;
    kept.unshift(messages[index]);
    used += length;
  }
  while (kept.length > 0 && kept[0].role !== 'user') kept.shift();
  return kept;
}

/** A fact to remember, tidied: one line, at most `max` characters, or nothing. */
export function cleanMemory(text: unknown, max: number): string | undefined {
  if (typeof text !== 'string') return undefined;
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, max);
  return clean.length >= 3 ? clean : undefined;
}

/** Spec 058: the two coaches. The head coach is the tier's chat model, the assistant its fallback. */
export type CoachRole = 'head' | 'assistant';

/**
 * `@head` / `@assistant` (or `@head coach`, `@assistant coach`) at the start of a message picks
 * the coach for that message only. Returns the coach and the message without the mention.
 */
export function coachMention(text: string): { coach?: CoachRole; text: string } {
  const match = /^\s*@(head|assistant)(?:[\s_-]*coach)?(?=$|[\s,:.!?])[\s,:]*/i.exec(text);
  if (!match) return { text };
  return { coach: match[1].toLowerCase() as CoachRole, text: text.slice(match[0].length) };
}

/**
 * The line that tells a coach who it is (spec 058, FR-005). Never a model, a token or a cost.
 * `restingUntil` is the day the head coach is back (YYYY-MM-DD), when it is resting.
 */
export function coachRoleLine(coach: CoachRole, resting?: { until?: string }, asked?: CoachRole): string {
  if (coach === 'head') {
    return 'You are the Head coach, the senior of the two coaches in this chat. The Assistant coach, a lighter coach, answers when you are resting or when the person picks it. Say who you are only when it matters.';
  }
  const lines = ['You are the Assistant coach, the lighter of the two coaches in this chat; the Head coach is the senior one. Say who you are only when it matters, and be honest that the Head coach handles deeper analysis and longer plans better.'];
  if (resting) lines.push(`The Head coach is resting${resting.until ? ` until ${resting.until}` : ' for now'}, so you are answering.`);
  else lines.push('The person picked you; they can switch to the Head coach in the chat header or write @head.');
  if (resting && asked === 'head') lines.push('They asked for the Head coach: start with one short sentence saying it is resting and when it is back, then answer.');
  return lines.join(' ');
}
