/**
 * LP-54: the AI chat through the real API and Mongo. The provider is stubbed, but its tools run
 * for real: it searches the person's foods, proposes a card, remembers a fact, and reads the day.
 * Nothing is logged until the person taps Log, and a card logs once.
 */
import type { AiChatMessage, AiChatSendResult, AiChatView } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { AiChatService } from '../apps/api/src/ai/ai-chat';
import type { ChatProvider, ChatTurn } from '../apps/api/src/ai/chat-providers';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const turns: ChatTurn[] = [];
let script: (execute: (name: string, input: unknown) => Promise<string>) => Promise<string>;

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key', openaiApiKey: 'test-key' });
  for (const name of ['anthropic', 'openai'] as const) {
    const provider = api.app.get(AiChatService).provider(name) as ChatProvider & { available: boolean };
    Object.defineProperty(provider, 'available', { value: true, configurable: true });
    provider.turn = async (_model, turn, execute) => {
      turns.push(turn);
      return { text: await script(execute), usage: { inputTokens: 2500, outputTokens: 120, costMicros: 310 } };
    };
  }
});
afterAll(() => api?.close());

const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const TODAY = '2026-12-07';

describe('the AI chat', () => {
  it('needs consent, proposes a card from the person’s own foods, remembers, and logs only on a tap', async () => {
    const ana = await api.account('ana');
    const oats = (await api.call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name: 'Chat oats', unit: 'g', servingSize: 40, entryMode: 'per_100', energyKcal: 380, proteinMg: 13000, fatMg: 7000, carbMg: 60000 })).body.id;

    const first = (await api.call<AiChatView>(ana, 'GET', `/ai/chat?today=${TODAY}`)).body;
    expect(first).toMatchObject({ enabled: true, consented: false, messages: [], memories: [] });
    script = async () => 'hello';
    const refused = await api.call<{ code: string }>(ana, 'POST', `/ai/chat/messages?today=${TODAY}`, { text: 'Hi' });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('CONSENT_REQUIRED');

    expect((await api.call(ana, 'POST', '/ai/chat/consent', { provider: first.provider })).status).toBe(204);
    const seen: string[] = [];
    script = async (execute) => {
      const found = await execute('search_foods', { query: 'chat oats' });
      seen.push(found);
      const ref = /own:[0-9a-f]{24}/.exec(found)![0];
      seen.push(await execute('propose_log', { day: TODAY, slot: 'breakfast', items: [{ ref, amount: 60 }, { ref: 'own:000000000000000000000000', amount: 10 }] }));
      seen.push(await execute('remember', { fact: '  Has oats most mornings ' }));
      seen.push(await execute('get_day', { day: '2027-01-01' }));
      return 'A card is ready for your oats.';
    };
    const sent = (await api.call<AiChatSendResult>(ana, 'POST', `/ai/chat/messages?today=${TODAY}`, { text: 'Log 60 g of my oats for breakfast' })).body;
    expect(seen[0]).toContain('Chat oats');
    expect(seen[1]).toContain('Nothing is logged until the person taps Log');
    expect(seen[1]).toContain('not one of the person');
    expect(seen[3]).toContain('Only days');
    const [mine, reply] = sent.messages;
    expect(mine).toMatchObject({ role: 'user', text: 'Log 60 g of my oats for breakfast' });
    expect(reply.cards).toHaveLength(1);
    expect(reply.cards![0]).toMatchObject({ day: TODAY, slot: 'breakfast', status: 'proposed', items: [{ name: 'Chat oats', amount: 60, energyKcal: 228, proteinMg: 7800, ref: { kind: 'own', foodId: oats } }] });
    // The context carried the person's day and nothing of anyone else's.
    expect(turns.at(-1)!.context).toContain(`Today is ${TODAY}`);
    expect(turns.at(-1)!.history.at(-1)).toEqual({ role: 'user', text: 'Log 60 g of my oats for breakfast' });

    // Nothing logged yet.
    const entries = async () => (await api.call<unknown[]>(ana, 'GET', `/nutrition/entries?day=${TODAY}`)).body;
    expect(await entries()).toHaveLength(0);

    // Someone else cannot log Ana's card.
    const bo = await api.account('bo');
    expect((await api.call(bo, 'POST', `/ai/chat/messages/${reply.id}/cards/${reply.cards![0].id}/log`)).status).toBe(404);
    const logged = (await api.call<AiChatMessage>(ana, 'POST', `/ai/chat/messages/${reply.id}/cards/${reply.cards![0].id}/log`)).body;
    expect(logged.cards![0].status).toBe('logged');
    await api.call(ana, 'POST', `/ai/chat/messages/${reply.id}/cards/${reply.cards![0].id}/log`);
    expect(await entries()).toHaveLength(1);

    // The next turn sees the card's outcome and the remembered fact.
    script = async (execute) => execute('get_day', { day: TODAY });
    const second = (await api.call<AiChatSendResult>(ana, 'POST', `/ai/chat/messages?today=${TODAY}`, { text: 'How am I doing?' })).body;
    expect(second.messages[1].text).toContain('Chat oats 60 g');
    expect(turns.at(-1)!.history.some((entry) => entry.text.includes('[card for breakfast') && entry.text.includes('logged'))).toBe(true);
    expect(turns.at(-1)!.context).toContain('Has oats most mornings');

    await settle();
    const usage = await api.db.collection('ai_usage').findOne({ userId: ana.id, month: '2026-12' });
    expect(usage).toMatchObject({ chatMessages: 2, chatTokens: 5240, chatCostMicros: 620 });

    const view = (await api.call<AiChatView>(ana, 'GET', `/ai/chat?today=${TODAY}`)).body;
    expect(view.messages).toHaveLength(4);
    expect(view.memories).toEqual([expect.objectContaining({ text: 'Has oats most mornings' })]);
    expect((await api.call(ana, 'DELETE', `/ai/chat/memories/${view.memories[0].id}`)).status).toBe(204);
    expect((await api.call(ana, 'DELETE', '/ai/chat')).status).toBe(204);
    expect((await api.call<AiChatView>(ana, 'GET', `/ai/chat?today=${TODAY}`)).body).toMatchObject({ messages: [], memories: [], consented: true });
  });

  it('stops at the tier’s daily messages and says so', async () => {
    const cy = await api.account('cy');
    const view = (await api.call<AiChatView>(cy, 'GET', `/ai/chat?today=${TODAY}`)).body;
    await api.call(cy, 'POST', '/ai/chat/consent', { provider: view.provider });
    script = async () => 'ok';
    for (let index = 0; index < 5; index += 1) expect((await api.call(cy, 'POST', `/ai/chat/messages?today=${TODAY}`, { text: `Message ${index}` })).status).toBe(200);
    await settle();
    const over = await api.call<{ code: string }>(cy, 'POST', `/ai/chat/messages?today=${TODAY}`, { text: 'One more' });
    expect(over.status).toBe(403);
    expect(over.body.code).toBe('AI_DAY_LIMIT');
    expect((await api.call<AiChatView>(cy, 'GET', `/ai/chat?today=${TODAY}`)).body).toMatchObject({ enabled: false });
  });
});
