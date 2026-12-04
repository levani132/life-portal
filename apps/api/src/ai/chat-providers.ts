import { Inject, Injectable, Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import type { AiEffort, MealGuessModel, MealGuessProvider } from '@life-portal/shared-types';
import { aiCallCostMicros } from '@life-portal/shared-domain';
import { CONFIG, type AppConfig } from '../config/configuration';

/**
 * LP-54: one chat turn with tools, the same for both providers. The model may call tools for a
 * few rounds; each call is run by `execute` (which never throws: it answers an error as text)
 * and the final text comes back with what the whole turn cost.
 */
export interface ChatTool {
  name: string;
  description: string;
  /** A strict JSON schema: every property required, no extra ones (OpenAI's rule; Claude accepts it). */
  parameters: Record<string, unknown>;
  /**
   * LP-120: false for a large nested schema. Anthropic compiles every strict tool into one grammar
   * and refuses a request whose grammar is too large ("The compiled grammar is too large"), which
   * the two plan proposals made it. Their input is checked by the service either way.
   */
  strict?: false;
}

export interface ChatTurn {
  /** Fixed instructions, the same for every person and turn (cached where the provider can). */
  system: string;
  /** This person's context for this turn: today, targets, memories. */
  context: string;
  /** `image` (LP-83): a JPEG, base64, sent with that one message only. */
  history: { role: 'user' | 'assistant'; text: string; image?: string }[];
  tools: ChatTool[];
  maxReplyTokens: number;
  /** The tier's chat effort (spec 053). */
  effort: AiEffort;
}

export interface ChatTurnResult {
  text: string;
  usage: { inputTokens: number; outputTokens: number; costMicros: number };
  refused?: true;
}

export type ToolExecutor = (name: string, input: unknown) => Promise<string>;

export interface ChatProvider {
  provider: MealGuessProvider;
  available: boolean;
  turn(model: MealGuessModel, turn: ChatTurn, execute: ToolExecutor): Promise<ChatTurnResult>;
}

/** At most this many rounds of tool calls; on the last the tools stay defined but may not be used. */
/** LP-120: a plan is looked up, then proposed; five rounds ran out before the card was made. */
export const CHAT_TOOL_ROUNDS = 8;

const parseArgs = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

@Injectable()
export class AnthropicChat implements ChatProvider {
  readonly provider = 'anthropic' as const;
  private client?: Anthropic;
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}
  get available() {
    return !!this.config.anthropicApiKey || this.config.anthropicFederation;
  }

  async turn(model: MealGuessModel, turn: ChatTurn, execute: ToolExecutor): Promise<ChatTurnResult> {
    this.client ??= new Anthropic({ ...(this.config.anthropicApiKey ? { apiKey: this.config.anthropicApiKey } : {}), timeout: 60_000, maxRetries: 1 });
    const tools: Anthropic.Tool[] = turn.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters as Anthropic.Tool.InputSchema,
      strict: tool.strict ?? true,
    }));
    const messages: Anthropic.MessageParam[] = turn.history.map((entry) =>
      entry.image && entry.role === 'user'
        ? { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: entry.image } }, { type: 'text', text: entry.text }] }
        : { role: entry.role, content: entry.text },
    );
    const usage = { inputTokens: 0, outputTokens: 0, costMicros: 0 };
    // LP-126: priced by kind (the fixed brief is cached); `inputTokens` stays every input token.
    const kinds = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    try {
      for (let round = 0; ; round += 1) {
        const last = round >= CHAT_TOOL_ROUNDS;
        const response = await this.client.messages.create({
          model: model.id,
          // LP-120: room for a plan card's tool call (the answer itself is kept short by the brief).
          max_tokens: turn.maxReplyTokens + 3000,
          output_config: { effort: turn.effort },
          // The fixed part first and cached; the person's context after the breakpoint.
          system: [
            { type: 'text', text: turn.system, cache_control: { type: 'ephemeral' } },
            { type: 'text', text: turn.context },
          ],
          // A history with tool calls must keep the tools defined; the last round only forbids using them.
          // No tools at all (a summary) sends none.
          ...(tools.length ? { tools, ...(last ? { tool_choice: { type: 'none' as const } } : {}) } : {}),
          messages,
        });
        kinds.inputTokens += response.usage.input_tokens;
        kinds.cacheReadTokens += response.usage.cache_read_input_tokens ?? 0;
        kinds.cacheWriteTokens += response.usage.cache_creation_input_tokens ?? 0;
        kinds.outputTokens += response.usage.output_tokens;
        usage.inputTokens = kinds.inputTokens + kinds.cacheReadTokens + kinds.cacheWriteTokens;
        usage.outputTokens = kinds.outputTokens;
        usage.costMicros = aiCallCostMicros(model, kinds);
        if (response.stop_reason === 'refusal') return { text: '', usage, refused: true };
        const calls = response.content.filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use');
        const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('').trim();
        if (response.stop_reason !== 'tool_use' || calls.length === 0) return { text, usage };
        messages.push({ role: 'assistant', content: response.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const call of calls) results.push({ type: 'tool_result', tool_use_id: call.id, content: await execute(call.name, call.input) });
        messages.push({ role: 'user', content: results });
      }
    } catch (error) {
      if (error instanceof Anthropic.RateLimitError) throw new Error('Anthropic is rate-limiting us. Try again in a minute.');
      if (error instanceof Anthropic.AuthenticationError) throw new Error('Anthropic refused the credentials.');
      if (error instanceof Anthropic.APIError) {
        // The detail is for whoever runs the server; the person sees the short form.
        new Logger('AnthropicChat').warn(`Anthropic ${error.status}: ${error.message.slice(0, 300)}`);
        throw new Error(`Anthropic answered ${error.status ?? 'with an error'}.`);
      }
      throw error instanceof Error ? error : new Error('Anthropic could not be reached.');
    }
  }
}

interface OpenAiItem {
  type?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: { type?: string; text?: string }[];
}

/** OpenAI's Responses API by HTTP; nothing stored there (`store: false`). */
@Injectable()
export class OpenAiChat implements ChatProvider {
  readonly provider = 'openai' as const;
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}
  get available() {
    return !!this.config.openaiApiKey;
  }

  async turn(model: MealGuessModel, turn: ChatTurn, execute: ToolExecutor): Promise<ChatTurnResult> {
    const tools = turn.tools.map((tool) => ({ type: 'function', name: tool.name, description: tool.description, parameters: tool.parameters, strict: tool.strict ?? true }));
    const input: unknown[] = [
      { role: 'developer', content: turn.context },
      ...turn.history.map((entry) =>
        entry.image && entry.role === 'user'
          ? { role: 'user', content: [{ type: 'input_text', text: entry.text }, { type: 'input_image', image_url: `data:image/jpeg;base64,${entry.image}`, detail: 'auto' }] }
          : { role: entry.role, content: entry.text },
      ),
    ];
    const usage = { inputTokens: 0, outputTokens: 0, costMicros: 0 };
    const openai = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    for (let round = 0; ; round += 1) {
      const last = round >= CHAT_TOOL_ROUNDS;
      let response: Response;
      try {
        response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { authorization: `Bearer ${this.config.openaiApiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: model.id,
            instructions: turn.system,
            input,
            ...(tools.length ? { tools, ...(last ? { tool_choice: 'none' } : {}) } : {}),
            reasoning: { effort: turn.effort },
            // Reasoning is passed back between tool rounds without storing anything at OpenAI.
            include: ['reasoning.encrypted_content'],
            max_output_tokens: turn.maxReplyTokens + 3000,
            store: false,
          }),
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        throw new Error('OpenAI could not be reached.');
      }
      const body = (await response.json().catch(() => ({}))) as {
        output?: OpenAiItem[];
        usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } };
        error?: { message?: string };
      };
      if (response.status === 429) throw new Error('OpenAI is rate-limiting us, or the account has no credit left.');
      if (!response.ok) {
        new Logger('OpenAiChat').warn(`OpenAI ${response.status}: ${(body.error?.message ?? '').slice(0, 300)}`);
        throw new Error(`OpenAI answered ${response.status}.`);
      }
      // OpenAI counts cached input inside `input_tokens`; it is priced at the cached rate (LP-126).
      const cached = body.usage?.input_tokens_details?.cached_tokens ?? 0;
      const written = body.usage?.input_tokens_details?.cache_write_tokens ?? 0;
      openai.inputTokens += Math.max(0, (body.usage?.input_tokens ?? 0) - cached - written);
      openai.cacheReadTokens += cached;
      openai.cacheWriteTokens += written;
      openai.outputTokens += body.usage?.output_tokens ?? 0;
      usage.inputTokens = openai.inputTokens + openai.cacheReadTokens + openai.cacheWriteTokens;
      usage.outputTokens = openai.outputTokens;
      usage.costMicros = aiCallCostMicros(model, openai);
      const output = body.output ?? [];
      const parts = output.flatMap((item) => (item.type === 'message' ? (item.content ?? []) : []));
      if (parts.some((part) => part.type === 'refusal')) return { text: '', usage, refused: true };
      const calls = output.filter((item) => item.type === 'function_call');
      const text = parts.filter((part) => part.type === 'output_text').map((part) => part.text ?? '').join('').trim();
      if (calls.length === 0) return { text, usage };
      input.push(...output);
      for (const call of calls) input.push({ type: 'function_call_output', call_id: call.call_id, output: await execute(call.name ?? '', parseArgs(call.arguments ?? '{}')) });
    }
  }
}
