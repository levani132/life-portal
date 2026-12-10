/**
 * LP-321: the chat keeps its own list (older pages, messages just sent), seeded from the server's
 * newest page. Every fresh copy of that page replaces the messages it holds, so a card used on an
 * earlier visit shows as used: the first copy is the one cached from that visit, from before the
 * tap, and its Log button came back. Messages the page does not hold stay, in place; ones new to
 * this screen (sent from another device) go at the end, in the server's order.
 */
export function withServerMessages<T extends { id: string }>(list: T[] | null, fresh: T[]): T[] {
  if (list === null) return fresh;
  const byId = new Map(fresh.map((message) => [message.id, message]));
  const shown = new Set(list.map((message) => message.id));
  return [...list.map((message) => byId.get(message.id) ?? message), ...fresh.filter((message) => !shown.has(message.id))];
}
