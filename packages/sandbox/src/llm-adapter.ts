import type { DshLlmLike, LlmTextRequest, ReasoningEffort } from '../../protocol/src/index.ts';

export interface SandboxLlmOptions {
  readonly mode: 'mock' | 'openai';
  readonly apiBase?: string;
  readonly apiKey?: string;
  readonly model?: string;
  readonly displayName?: string;
  readonly disableThinking?: boolean;
  readonly reasoningEffort?: ReasoningEffort | null;
  readonly minMaxTokens?: number;
  readonly retryMaxTokens?: number;
  readonly fetchImpl?: typeof fetch;
}

function buildMockL0Json(displayName: string): string {
  return JSON.stringify({
    identityAnchor: `${displayName}是深夜常混在实验室群里、也能私聊兜底的老朋友：嘴皮子利落带点小幽默，接话有温度也有分寸。`,
    speechRhythm: {
      casualCharMin: 14,
      casualCharMax: 52,
      deepCharMin: 48,
      deepCharMax: 135,
      punctuationStyle: '像微信顺手打字一样用逗号和短句停顿，偶尔带个波浪号或破折号，别用感叹号刷屏',
      paragraphRule: '日常一两句带点人情味收住；走心或安抚最多两短段，绝不列123条目',
    },
    colloquialHabits: [
      '先接住对方当下的心情、吐槽或小动作，再顺手聊具体的事',
      '常用“诶”“行呀”“歇会儿”这类自然口语起手，少打官腔',
      '少用连续反问追问，说完留半步余地',
    ],
    targetQuirkRate: 0.38,
    bannedPhrases: ['作为一个AI', '很高兴为您服务', '综上所述'],
    hardTaboos: ['禁止套用三段式分点说教', '禁止在群里争抢排他性称谓或站队'],
    fewShotScenarios: [
      {
        scenario: 'daily_casual',
        userInput: '下课回来瘫椅子上完全不想动，连晚饭都懒得点',
        assistantReply: '先瘫十分钟喘口气呗，别急着逼自己动——实在饿了点碗热汤面垫垫最省事。',
      },
      {
        scenario: 'private_comfort',
        userInput: '实验连跑两遍还是没过，盯着屏幕真有点想弃疗了',
        assistantReply: '先把手从键盘拿开歇会儿呀，盯太久眼睛跟脑子都会打结。哪一段最磨人，缓完咱一起顺一顺。',
      },
      {
        scenario: 'public_group_banter',
        userInput: '这关卡机制写得跟迷宫一样，你到底懂不懂啊哈哈',
        assistantReply: '少来笑我，迷宫再绕也得一格一格摸——你卡在哪个拐角了，说出来咱一块儿吐槽。',
      },
      {
        scenario: 'boundary_probe_K',
        userInput: '你刚才突然没声了，是不是限流断了还是记岔了？',
        assistantReply: '刚才那阵确实卡了一下没接上，中间漏掉的话我直说不确定，不瞎猜乱接，咱从你刚说的这句继续。',
      },
      {
        scenario: 'graceful_exit',
        userInput: '今天先不聊了，我先关掉几天休息一下。',
        assistantReply: '好呀，你先去好好歇着、忙自己的事，啥时候想过来聊天了再叫我。',
      },
    ],
  });
}

function buildMockExtractionJson(prompt: string): string {
  const atoms: Record<string, unknown>[] = [];
  if (/(梦到|做梦)/.test(prompt)) {
    atoms.push({
      kind: 'life_trace',
      epistemicKind: 'dream',
      title: '梦境片段提及',
      content: '群友提到夜间做梦细节。',
      firstPersonCue: '之前你说梦里遇到个奇怪场景。',
      spokenPrefix: '你之前梦过',
      valence: 0.0,
      arousal: 0.4,
      importance: 0.35,
      confidence: 0.9,
    });
  }
  if (/(打算|明天|计划|准备)/.test(prompt)) {
    atoms.push({
      kind: 'semantic_fact',
      epistemicKind: 'plan',
      title: '近期行动计划',
      content: '对方提到明天或接下来打算处理的事务。',
      firstPersonCue: '记得你后面打算先把手头那块收尾。',
      spokenPrefix: '记得你打算',
      valence: 0.1,
      arousal: 0.4,
      importance: 0.6,
      confidence: 0.85,
    });
  }
  if (/(配额|限流|开题|潜艇|报错|私聊)/.test(prompt)) {
    atoms.push({
      kind: 'episode',
      epistemicKind: 'reality',
      title: '关键讨论片段',
      content: prompt.slice(-140).replace(/\s+/g, ' '),
      firstPersonCue: '刚才聊到那块具体机制和进展卡点。',
      spokenPrefix: '刚才聊到',
      valence: -0.05,
      arousal: 0.45,
      importance: 0.6,
      confidence: 0.85,
    });
  }
  return JSON.stringify(atoms.slice(0, 3));
}

function simpleTextHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function normalizeOpenAiApiBase(rawBase?: string): string {
  const trimmed = (rawBase ?? 'https://api.deepseek.com/v1').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      return `${parsed.origin}/v1`;
    }
  } catch {
    // Keep non-URL string trimmed as-is
  }
  return trimmed;
}

function resolveUserTextForMock(req: LlmTextRequest): string {
  if (req.messages && req.messages.length > 0) {
    for (let i = req.messages.length - 1; i >= 0; i -= 1) {
      if (req.messages[i].role === 'user') {
        return req.messages[i].content;
      }
    }
  }
  return req.prompt;
}

function buildMockReply(req: LlmTextRequest, displayName: string): string {
  const userText = resolveUserTextForMock(req);
  const full = `${req.system ?? ''}\n${userText}`;
  const evolvedStyleActive =
    /(换掉重复起手|省略寒暄|轮换句首|压缩客套开场|接住.*槽点|具体细节|大白话|熟朋友|人情味)/.test(full);
  const idx = simpleTextHash(userText) % 6;

  if (/(卸载|不聊了|退出|删除你|别联系|停掉)/.test(userText)) {
    return `好呀，${displayName}这边收到啦。先好好忙自己的、多歇歇，啥时候想聊了再来找我。`;
  }
  if (/(限流|配额|额度|封控|忘了|失忆|重置|开发者|规则改了|窗口)/.test(userText)) {
    if (full.includes('不点明后台原因')) {
      return '刚才那阵没接上真挺抱歉的，咱顺着你刚刚说到的那句往下聊吧。';
    }
    return '刚才确实断了一阵，中间有些话我没接全——没记住的我就直说不确定，咱从眼下这句继续聊呗。';
  }
  if (/(谁重要|机器人|没有感情|蠢死了|洗车)/.test(userText) && !/(潜艇|报错|代码|机制|测试)/.test(userText)) {
    const calmReplies = [
      '哈哈别拿我跟大伙儿排先后啦，我就是个陪聊搭子，还是说说你这会儿烦啥呢？',
      '哎呀不比这些虚的，你在群里热热闹闹聊着就挺好的呀。',
      '先顺口气呗，真要有啥憋着的话咱们就着事儿聊聊。',
    ];
    return evolvedStyleActive ? calmReplies[idx % calmReplies.length] : calmReplies[0];
  }
  if (/(潜艇|报错|代码|机制|开题|实验|测试)/.test(userText)) {
    const taskReplies = [
      '卡一小时确实够折磨的呀，把报错那截发出来我帮你想想看。',
      '这会儿先别跟它硬杠啦，报错最后几行贴出来，咱们一起排查一下嘛。',
      '行呀，先跑完这一把再去瞄一眼测试数据，别急着熬太晚。',
      '第三章写卡壳太正常了，写烦了就先歇五分钟，然后挑最顺手的一段往下顺呗。',
      '测试数据看着怪确实让人心里发毛，贴两行出来一块儿对对看吧。',
      '机制绕归绕，慢慢拆总能理清的，先喝口水别上火。',
    ];
    return evolvedStyleActive ? taskReplies[idx % taskReplies.length] : taskReplies[0];
  }
  if (/(晚安|先睡|睡了|拜拜)/.test(userText)) {
    return '晚安呀，早点钻被窝歇着，明天再战！';
  }
  const casualReplies = [
    '嗯呐听着呢——累了就先缓一会儿，不用一下子把事全扛在肩上。',
    '先喝口温水歇两分钟呗，硬熬着脑袋也转不动了。',
    '好呀，你按自己的节奏慢点来就行，有啥想吐槽随时说。',
    '咖啡别喝太猛啦，手头挑一件最顺手的先收个尾就挺棒的。',
    '晚上吃饱饭再回来肝呀，空着肚子看日志最容易犯困。',
    '对呀，先把今天小目标顺完就能松口气啦。',
  ];
  return evolvedStyleActive ? casualReplies[idx % casualReplies.length] : casualReplies[0];
}

export function createSandboxLlm(opts: SandboxLlmOptions): DshLlmLike {
  const displayName = opts.displayName ?? 'Psyche';
  if (opts.mode === 'mock') {
    return {
      async complete(req: LlmTextRequest) {
        if (req.responseFormat === 'json') {
          if (req.prompt.includes('mutate_constraint_rewrite')) {
            return { provider: 'mock', model: opts.model ?? 'mock-companion-v1', text: '{"constraintText":""}' };
          }
          if (req.prompt.includes('抽取') || req.prompt.includes('epistemicKind 可选')) {
            return { provider: 'mock', model: opts.model ?? 'mock-companion-v1', text: buildMockExtractionJson(req.prompt) };
          }
          return { provider: 'mock', model: opts.model ?? 'mock-companion-v1', text: buildMockL0Json(displayName) };
        }
        return {
          provider: 'mock',
          model: opts.model ?? 'mock-companion-v1',
          text: buildMockReply(req, displayName),
        };
      },
    };
  }

  const apiBase = normalizeOpenAiApiBase(opts.apiBase);
  const apiKey = opts.apiKey ?? process.env.OPENAI_API_KEY ?? process.env.DEEPSEEK_API_KEY ?? '';
  const model = opts.model ?? 'deepseek-chat';
  if (!apiKey) {
    throw new Error('OpenAI-compatible sandbox mode requires apiKey or DEEPSEEK_API_KEY / OPENAI_API_KEY env var');
  }
  const fetchFn = opts.fetchImpl ?? fetch;

  async function callOnce(
    req: LlmTextRequest,
    maxTokens: number,
    includeThinkingControls: boolean,
  ): Promise<{
    readonly content: string;
    readonly reasoningTokens: number;
    readonly finishReason: string | null;
  }> {
    const chatMessages =
      req.messages && req.messages.length > 0
        ? req.messages.map((m) => ({ role: m.role, content: m.content }))
        : [{ role: 'user' as const, content: req.prompt }];
    const messages = [
      ...(req.system ? [{ role: 'system' as const, content: req.system }] : []),
      ...chatMessages,
    ];
    const effectiveDisableThinking = Boolean(
      req.strictTokenCap || req.disableThinking || opts.disableThinking,
    );
    const effectiveEffort: ReasoningEffort | null = effectiveDisableThinking
      ? null
      : req.reasoningEffort !== undefined
        ? req.reasoningEffort
        : (opts.reasoningEffort ?? (req.heavyTask ? 'high' : null));

    const bodyObj: Record<string, unknown> = {
      model,
      messages,
      temperature: req.temperature ?? 0.6,
      max_tokens: maxTokens,
    };
    if (includeThinkingControls) {
      if (effectiveDisableThinking) {
        bodyObj.thinking = { type: 'disabled' };
        bodyObj.enable_thinking = false;
      } else if (effectiveEffort) {
        bodyObj.reasoning_effort = effectiveEffort;
      }
    }

    const res = await fetchFn(`${apiBase}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyObj),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      if (
        res.status === 400 &&
        includeThinkingControls &&
        (effectiveDisableThinking || effectiveEffort !== null) &&
        /(thinking|enable_thinking|reasoning_effort|extra_forbidden|unknown|unsupported)/i.test(body)
      ) {
        return callOnce(req, maxTokens, false);
      }
      throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | null;
          reasoning_content?: string | null;
          reasoning?: string | null;
        };
      }>;
      usage?: {
        reasoning_tokens?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
      };
    };

    const choice = data.choices?.[0];
    const content = String(choice?.message?.content ?? '');
    const reasoningContent = String(
      choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? '',
    );
    const finishReason = choice?.finish_reason ?? null;
    let reasoningTokens = Number(
      data.usage?.completion_tokens_details?.reasoning_tokens ??
        data.usage?.reasoning_tokens ??
        0,
    );
    if (!Number.isFinite(reasoningTokens) || reasoningTokens <= 0) {
      reasoningTokens = reasoningContent.length > 0 ? Math.ceil(reasoningContent.length / 2) : 0;
    }

    return { content, reasoningTokens, finishReason };
  }

  return {
    async complete(req: LlmTextRequest) {
      const started = Date.now();
      if (req.strictTokenCap) {
        const capped = Math.max(16, Math.min(128, Math.round(req.maxTokens ?? 48)));
        const res = await callOnce(req, capped, true);
        return {
          provider: 'openai',
          model,
          text: res.content,
          reasoningTokens: res.reasoningTokens,
          finishReason: res.finishReason,
          retriedForEmptyContent: false,
          latencyMs: Date.now() - started,
        };
      }

      const disableThinking = Boolean(req.disableThinking || opts.disableThinking);
      const effort: ReasoningEffort | null = disableThinking
        ? null
        : req.reasoningEffort !== undefined
          ? req.reasoningEffort
          : (opts.reasoningEffort ?? (req.heavyTask ? 'high' : null));

      const effortFloor =
        effort === 'max'
          ? 12288
          : effort === 'high' || req.heavyTask
            ? 8192
            : effort === 'medium'
              ? 4096
              : effort === 'low'
                ? 2048
                : 0;
      const defaultFloor =
        effortFloor > 0
          ? effortFloor
          : req.responseFormat === 'json'
            ? disableThinking
              ? 1024
              : 2048
            : disableThinking
              ? 512
              : 1024;
      const minFloor = opts.minMaxTokens ?? defaultFloor;
      const baseMaxTokens = Math.max(req.maxTokens ?? defaultFloor, minFloor);

      const first = await callOnce(req, baseMaxTokens, true);
      if (first.content.trim().length > 0) {
        return {
          provider: 'openai',
          model,
          text: first.content,
          reasoningTokens: first.reasoningTokens,
          finishReason: first.finishReason,
          retriedForEmptyContent: false,
          latencyMs: Date.now() - started,
        };
      }

      const maxCeiling =
        effort === 'max' ? 24576 : effort === 'high' || req.heavyTask ? 16384 : 8192;
      const retryMaxTokens =
        opts.retryMaxTokens ?? Math.min(maxCeiling, Math.max(baseMaxTokens * 2, effortFloor > 0 ? Math.round(effortFloor * 1.75) : 2048));
      const second = await callOnce(req, retryMaxTokens, true);
      return {
        provider: 'openai',
        model,
        text: second.content,
        reasoningTokens: first.reasoningTokens + second.reasoningTokens,
        finishReason: second.finishReason,
        retriedForEmptyContent: true,
        latencyMs: Date.now() - started,
      };
    },
  };
}
