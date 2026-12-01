/**
 * Bridge adapting real DeepSeek Harness `ctx.llm.stream()` to `DshLlmLike`.
 *
 * Ensures ALL internal Companion Lab LLM operations (L0 compilation, memory
 * extraction, episode summarization, and constraint mutation rewrites) flow
 * exclusively through DSH's routed `ctx.llm` service with automatic reasoning-model
 * `max-tokens` retry protection.
 */

import { randomUUID } from 'node:crypto';
import type { DshLlmLike, DshLlmRequest, DshLlmResponse } from '../../protocol/src/index.ts';

export interface DshStreamChunkLike {
  readonly type: string;
  readonly text?: string;
  readonly usage?: {
    readonly inputTokens?: number;
    readonly outputTokens?: number;
    readonly cacheReadTokens?: number;
    readonly reasoningTokens?: number;
  };
  readonly reason?: { readonly kind?: string };
}

export interface DshNativeLlmServiceLike {
  stream(options: {
    readonly provider: string;
    readonly model: string;
    readonly system?: string;
    readonly messages: readonly {
      readonly id: string;
      readonly role: 'user' | 'assistant';
      readonly content: readonly { readonly type: 'text'; readonly text: string }[];
      readonly source: { readonly kind: 'user' } | { readonly kind: 'model'; readonly provider: string; readonly model: string };
    }[];
    readonly temperature?: number;
    readonly maxTokens?: number;
    readonly signal?: AbortSignal;
  }): AsyncIterable<DshStreamChunkLike>;
}

export interface DshLlmRoute {
  readonly provider: string;
  readonly model: string;
}

export interface DshLlmBridgeOptions {
  readonly resolveRoute: () => DshLlmRoute | null;
  readonly signal?: AbortSignal;
}

async function consumeDshStream(
  llm: DshNativeLlmServiceLike,
  route: DshLlmRoute,
  req: DshLlmRequest,
  maxTokens: number,
  signal?: AbortSignal,
): Promise<{
  readonly text: string;
  readonly reasoningText: string;
  readonly finishKind: string | null;
  readonly usage?: DshLlmResponse['usage'];
}> {
  const messages: Array<{
    readonly id: string;
    readonly role: 'user' | 'assistant';
    readonly content: readonly { readonly type: 'text'; readonly text: string }[];
    readonly source: { readonly kind: 'user' } | { readonly kind: 'model'; readonly provider: string; readonly model: string };
  }> = [];

  if (req.messages && req.messages.length > 0) {
    for (const m of req.messages) {
      if (m.role === 'system') continue;
      if (m.role === 'assistant') {
        messages.push({
          id: randomUUID(),
          role: 'assistant',
          content: [{ type: 'text', text: m.content }],
          source: { kind: 'model', provider: route.provider, model: route.model },
        });
      } else {
        messages.push({
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: m.content }],
          source: { kind: 'user' },
        });
      }
    }
  } else {
    messages.push({
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: req.prompt }],
      source: { kind: 'user' },
    });
  }

  let text = '';
  let reasoningText = '';
  let finishKind: string | null = null;
  let usage: DshLlmResponse['usage'];

  const stream = llm.stream({
    provider: route.provider,
    model: route.model,
    system: req.system,
    messages,
    temperature: req.temperature,
    maxTokens,
    signal,
  });

  for await (const chunk of stream) {
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      text += chunk.text;
    } else if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
      reasoningText += chunk.text;
    } else if (chunk.type === 'usage' && chunk.usage) {
      usage = {
        promptTokens: chunk.usage.inputTokens,
        completionTokens: chunk.usage.outputTokens,
        cacheReadTokens: chunk.usage.cacheReadTokens,
        reasoningTokens: chunk.usage.reasoningTokens,
      };
    } else if (chunk.type === 'finish' && chunk.reason?.kind) {
      finishKind = chunk.reason.kind;
    }
  }

  return { text, reasoningText, finishKind, usage };
}

export function createDshLlmBridge(
  llm: DshNativeLlmServiceLike | DshLlmLike,
  opts: DshLlmBridgeOptions,
): DshLlmLike {
  // Pass through if caller already passed a DshLlmLike mock/adapter
  if ('complete' in llm && typeof llm.complete === 'function') {
    return llm;
  }

  const nativeLlm = llm as DshNativeLlmServiceLike;

  return {
    async complete(req: DshLlmRequest): Promise<DshLlmResponse> {
      const route = opts.resolveRoute();
      if (!route) {
        throw new Error('dsh-llm-bridge: unable to resolve active DSH LLM provider/model route');
      }

      const initialMaxTokens = Math.max(256, req.maxTokens ?? 1024);
      let result = await consumeDshStream(nativeLlm, route, req, initialMaxTokens, opts.signal);

      // Reasoning model guard: retry once with raised maxTokens when reasoning consumed the budget
      if (
        result.text.trim().length === 0 &&
        (result.finishKind === 'max-tokens' || result.reasoningText.length > 0)
      ) {
        const retryMaxTokens = Math.max(initialMaxTokens * 2, 2048);
        result = await consumeDshStream(nativeLlm, route, req, retryMaxTokens, opts.signal);
      }

      return {
        text: result.text,
        usage: result.usage,
        model: `${route.provider}/${route.model}`,
      };
    },
  };
}
