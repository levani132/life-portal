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
