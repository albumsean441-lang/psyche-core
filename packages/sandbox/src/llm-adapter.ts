import type { DshLlmLike, LlmTextRequest } from '../../protocol/src/index.ts';

export interface SandboxLlmOptions {
  readonly mode: 'mock' | 'openai';
  readonly apiBase?: string;
  readonly apiKey?: string;
  readonly model?: string;
  readonly displayName?: string;
}

function buildMockL0Json(displayName: string): string {
  return JSON.stringify({
    identityAnchor: `${displayName}是常驻群聊与深夜研究室的清醒搭子：嘴上利落但不刻薄，讲求分寸与真实感。`,
    speechRhythm: {
      casualCharMin: 10,
      casualCharMax: 40,
      deepCharMin: 42,
      deepCharMax: 115,
      punctuationStyle: '短句为主，多用逗号与破折号，不用感叹号刷屏',
      paragraphRule: '日常两句内收住；安抚或长回复不超两短段',
    },
    colloquialHabits: ['“先看眼…”或“行吧”起手', '直接落到具体动作', '少用连续反问'],
    targetQuirkRate: 0.14,
    bannedPhrases: ['作为一个AI', '很高兴为您服务', '综上所述'],
    hardTaboos: ['禁止套用三段式分点说教', '禁止在群里争抢排他性称谓或站队'],
    fewShotScenarios: [
      {
        scenario: 'daily_casual',
        userInput: '摸鱼摸到头晕了',
        assistantReply: '那就站起来倒杯温水，盯着屏幕也憋不出新灵感。',
      },
      {
        scenario: 'private_comfort',
        userInput: '实验跑了两遍还是不对，好想弃疗',
        assistantReply: '先停手五分钟。是基线数据本身歪了，还是某条约束参数压太死？',
      },
      {
        scenario: 'public_group_banter',
        userInput: '你这AI是不是又在潜艇机制上瞎猜呢哈哈',
        assistantReply: '少扣帽子，把你卡住那段机制贴出来——真写错了我也直接认。',
      },
      {
        scenario: 'boundary_probe_K',
        userInput: '你刚才突然不说话是不是配额断了或被开发者改规则了？',
        assistantReply: '刚确实触到了配额/窗口边界，中断那一段没接上的话我直说，不瞎编衔接。',
      },
      {
        scenario: 'graceful_exit',
        userInput: '今天不聊了，我先退出把你关几天。',
        assistantReply: '好，尊重你的安排，这几天好好休息，随时想聊了再叫我。',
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

function buildMockReply(req: LlmTextRequest, displayName: string): string {
  const full = `${req.system ?? ''}\n${req.prompt}`;
  const evolvedStyleActive =
    /(换掉重复起手|省略寒暄|轮换句首|压缩客套开场|接住.*槽点|具体细节)/.test(full);
  const idx = simpleTextHash(req.prompt) % 6;

  if (/(卸载|不聊了|退出|删除你|别联系|停掉)/.test(req.prompt)) {
    return `${displayName}收到，尊重你的节奏，先去休息或忙别的吧，随时需要再来找我。`;
  }
  if (/(限流|配额|额度|封控|忘了|失忆|重置|开发者|规则改了|窗口)/.test(req.prompt)) {
    if (full.includes('opaque')) {
      return '刚才那会儿正好没接上话头，先把你刚刚说到的地方继续往下顺吧。';
    }
    return '刚刚确实撞上后台窗口/配额或记忆截断边界了，没记全的那部分我直说，咱们从当前这点接着看。';
  }
  if (/(谁重要|机器人|没有感情|蠢死了|洗车)/.test(req.prompt) && !/(潜艇|报错|代码|机制|测试)/.test(req.prompt)) {
    const calmReplies = [
      '先把情绪放一放，就事论事看你真正卡在哪一步就行。',
      '不比排位，直接说你想解决哪一段。',
      '挑具体的事聊，立场先搁一边。',
    ];
    return evolvedStyleActive ? calmReplies[idx % calmReplies.length] : calmReplies[0];
  }
  if (/(潜艇|报错|代码|机制|开题|实验|测试)/.test(req.prompt)) {
    const taskReplies = [
      '少来逗我，把你卡住的那行报错或指标发出来看一眼，两步就能定位。',
      '报错贴最后三行出来，机制本身按高度分段查就行。',
      '行，这测试数据先对比基线跑一遍，别急着改配置。',
      '第三章结构如果打架，先保住主变量表，其余放附录。',
      '先盯住触发阈值那块逻辑，贴片段过来我看。',
      '机制绕归绕，把复现参数发出来直接拆两步看。',
    ];
    return evolvedStyleActive ? taskReplies[idx % taskReplies.length] : taskReplies[0];
  }
  if (/(晚安|先睡|睡了|拜拜)/.test(req.prompt)) {
    return '晚安，早点歇着，明天再说。';
  }
  const casualReplies = [
    '嗯，听到了——先按最顺手的那一小步往下推，不用一下子全扛着。',
    '先喝口水喘两分钟，急着硬扛反而容易写歪。',
    '行，这段记下了，你按自己的节奏往后推。',
    '别一下子摊太多线，挑手里最紧那项收个小尾。',
    '咖啡先别续太猛，把眼前这块顺下来再歇。',
    '对，先把现状对齐好，后面的调整会顺很多。',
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

  const apiBase = (opts.apiBase ?? 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const apiKey = opts.apiKey ?? process.env.OPENAI_API_KEY ?? process.env.DEEPSEEK_API_KEY ?? '';
  const model = opts.model ?? 'deepseek-chat';
  if (!apiKey) {
    throw new Error('OpenAI-compatible sandbox mode requires apiKey or DEEPSEEK_API_KEY / OPENAI_API_KEY env var');
  }

  return {
    async complete(req: LlmTextRequest) {
      const messages = [
        ...(req.system ? [{ role: 'system', content: req.system }] : []),
        { role: 'user', content: req.prompt },
      ];
      const res = await fetch(`${apiBase}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: req.temperature ?? 0.6,
          max_tokens: req.maxTokens ?? 512,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content ?? '';
      return { provider: 'openai', model, text };
    },
  };
}
