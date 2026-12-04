import Anthropic from '@anthropic-ai/sdk';
import { MEAL_GUESS_MODELS } from '@life-portal/shared-types';
import type { AppConfig } from '../config/configuration';
import { AnthropicChat, CHAT_TOOL_ROUNDS, OpenAiChat, type ChatTurn } from './chat-providers';

const haiku = MEAL_GUESS_MODELS.find((model) => model.id === 'claude-haiku-5-5')!;
const luna = MEAL_GUESS_MODELS.find((model) => model.id === 'gpt-6-luna')!;
const turn: ChatTurn = {
  system: 'fixed',
  context: 'today',
  history: [{ role: 'user', text: 'How much protein today?' }],
  tools: [
    { name: 'get_day', description: 'd', parameters: { type: 'object', properties: { day: { type: 'string' } }, required: ['day'], additionalProperties: false } },
    // LP-120: a large nested tool is sent without strict, or Anthropic's grammar gets too large.
    { name: 'propose_workout_plan', description: 'p', parameters: { type: 'object', properties: {}, required: [], additionalProperties: false }, strict: false },
  ],
  maxReplyTokens: 400,
  effort: 'low',
};

describe('the AI coach’s providers (LP-54)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('Anthropic: runs a tool, sends its result back, caches the fixed part and sums the cost', async () => {
    const requests: Anthropic.MessageCreateParams[] = [];
    const answers = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'get_day', input: { day: '2026-12-01' } }], usage: { input_tokens: 1000, output_tokens: 40 } },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: '92 g so far.' }], usage: { input_tokens: 1100, output_tokens: 20, cache_read_input_tokens: 500 } },
    ];
    jest.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((params: Anthropic.MessageCreateParams) => {
      requests.push(structuredClone(params));
      return Promise.resolve(answers.shift());
    }) as never);
    const chat = new AnthropicChat({ anthropicApiKey: 'k', anthropicFederation: false } as AppConfig);
    const executed: unknown[] = [];
    const result = await chat.turn(haiku, turn, async (name, input) => {
      executed.push([name, input]);
      return 'protein 92 g';
    });
    expect(result.text).toBe('92 g so far.');
    expect(executed).toEqual([['get_day', { day: '2026-12-01' }]]);
    expect(requests[0].system).toEqual([{ type: 'text', text: 'fixed', cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'today' }]);
    expect(requests[0].tools?.[0]).toMatchObject({ name: 'get_day', strict: true });
    expect(requests[0].tools?.[1]).toMatchObject({ name: 'propose_workout_plan', strict: false });
    expect(requests[1].messages.at(-1)).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'protein 92 g' }] });
    // Every input token is counted (2,600), but the 500 read from the cache cost a tenth (LP-126).
    expect(result.usage).toEqual({ inputTokens: 2600, outputTokens: 60, costMicros: Math.round(0.1 * (2100 + 500 * 0.1) + 0.5 * 60) });
  });

  it('Anthropic: on the last round the tools stay defined but may not be used', async () => {
    const requests: Anthropic.MessageCreateParams[] = [];
    jest.spyOn(Anthropic.Messages.prototype, 'create').mockImplementation(((params: Anthropic.MessageCreateParams) => {
      requests.push(structuredClone(params));
      const last = requests.length > CHAT_TOOL_ROUNDS;
      return Promise.resolve(
        last
          ? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }], usage: { input_tokens: 10, output_tokens: 1 } }
          : { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `t${requests.length}`, name: 'get_day', input: {} }], usage: { input_tokens: 10, output_tokens: 1 } },
      );
    }) as never);
    const chat = new AnthropicChat({ anthropicApiKey: 'k', anthropicFederation: false } as AppConfig);
    expect((await chat.turn(haiku, turn, async () => 'x')).text).toBe('done');
    expect(requests).toHaveLength(CHAT_TOOL_ROUNDS + 1);
    expect(requests.at(-1)).toMatchObject({ tool_choice: { type: 'none' } });
    expect(requests.at(-1)!.tools).toHaveLength(turn.tools.length);
    expect(requests[0]).not.toHaveProperty('tool_choice');
  });

  it('OpenAI: passes function calls and their outputs back, stores nothing', async () => {
    const bodies: Record<string, unknown>[] = [];
    const answers = [
      { output: [{ type: 'reasoning', encrypted_content: 'r' }, { type: 'function_call', call_id: 'c1', name: 'get_day', arguments: '{"day":"2026-12-01"}' }], usage: { input_tokens: 900, output_tokens: 30 } },
      { output: [{ type: 'message', content: [{ type: 'output_text', text: '92 g.' }] }], usage: { input_tokens: 950, output_tokens: 10 } },
    ];
    jest.spyOn(globalThis, 'fetch').mockImplementation((async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify(answers.shift()), { status: 200 });
    }) as never);
    const chat = new OpenAiChat({ openaiApiKey: 'k' } as AppConfig);
    const result = await chat.turn(luna, turn, async () => 'protein 92 g');
    expect(result.text).toBe('92 g.');
    expect(bodies[0]).toMatchObject({ model: 'gpt-6-luna', instructions: 'fixed', store: false, include: ['reasoning.encrypted_content'] });
    expect((bodies[0]['tools'] as unknown[])[0]).toMatchObject({ type: 'function', name: 'get_day', strict: true });
    expect((bodies[1]['input'] as unknown[]).slice(-3)).toEqual([
      { type: 'reasoning', encrypted_content: 'r' },
      { type: 'function_call', call_id: 'c1', name: 'get_day', arguments: '{"day":"2026-12-01"}' },
      { type: 'function_call_output', call_id: 'c1', output: 'protein 92 g' },
    ]);
    expect(result.usage.inputTokens).toBe(1850);
  });
});
