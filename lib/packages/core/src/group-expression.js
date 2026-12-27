import { createHmac, randomUUID } from 'node:crypto';
                                                                   
                                                                        
import { readTurnIntent,                 } from './turn-intent.js';
import { describeShape, moveOf, responseShape,           } from './expression-shape.js';
import { currentImHub } from './tool-access.js';

const hour = 3_600_000;
const day = 24 * hour;
const retention = 30 * day;
const scenes = { fun: '轻松吐槽', win: '分享好消息', tired: '日常疲惫', chat: '日常闲聊' }         ;
                                 
                                                                                      

// Learn which forms co-occur with each situation. Only these structural
// descriptions and closed-class particles can cross into generation.
const frames          = [
  { key: 'echo', guide: '用短叠词起头，稍作停顿再接一句自己的反应', match: /^(?:([\p{Script=Han}])\1{2,5}|([\p{Script=Han}]{2})\2{1,3})[，,、…！!。 ]/u, scenes: ['fun','win','chat'] },
  { key: 'pause', guide: '在感叹和下半句话之间留一个省略号，像迟疑了一下', match: /^.{1,8}(?:…+|\.{3,})[^.…。？！]{2,24}$/u },
  { key: 'self', guide: '用自己的反应收尾，轻轻自嘲一下，不调侃群友', match: /(?:给我.{1,5}(?:了|啦)|我(?:直接|当场|差点|都快|真的).{1,8}(?:了|了啊|啦))[！!。~～]*$/u, scenes: ['fun'] },
  { key: 'beat', guide: '用两个短分句接话，前半句给反应，后半句补细节', match: /^[^，,。！？!? ]{1,4}[，,。 ][^，,。！？!? ]{3,12}[。！!？?]?$|^[^，,。！？!? ]{1,5}[！!][^，,。！？!? ]{2,12}[！!]?$/u },
  { key: 'relate', guide: '先接住对方的感受，再接一句简短的共鸣，不急着提建议', match: /^(?:懂|太懂了|我懂|我也是|同感|确实|是啊|辛苦了|抱抱)[，,。！! …].{2,32}$/u, scenes: ['tired','chat'] },
  { key: 'stretch', guide: '句尾用一个波浪号轻轻拖长语调', match: /[\p{Script=Han}][~～]{1,3}$/u, scenes: ['win','chat'] },
  ...['呀','诶','啦','哇','嘛','耶','喔','欸','捏','嘞','咯','嗷','啊','呢','喵'].map(p => ({
    key: 'tail-' + p, guide: '句尾可轻带一个“' + p + '”，不要连用',
    match: new RegExp('[\\p{Script=Han}]' + p + '[。！!？?~～]*$', 'u'),
  })),
];

// Discover conversational rhythms without retaining open-vocabulary text.
// A shape is a sequence of clause lengths and an ending, not a phrase.
const short = '[\\p{Script=Han}]{1,4}', long = '[\\p{Script=Han}]{5,14}';
for (const shape of ['短短','长短','长长','短短短','短长短','长短短','短短长']) {
  const body = [...shape].map(part => part === '短' ? short : long).join('[，,。 …]+');
  for (const [ending, label, tail] of [['plain','自然收住','[。]?'],['exclaim','用感叹语气收尾','!{1,2}']]) {
    frames.push({ key: 'rhythm-' + shape + '-' + ending,
      guide: '用' + [...shape].map(p => p === '短' ? '短句' : '稍长的分句').join('、') + '的节奏，' + label,
      match: new RegExp('^' + body + tail + '$','u'), scenes: ['fun','win','chat'] });
  }
}

const unsafe = /[\r\n<>@#\[\]{}\\/「」『』“”"'=:：\x60]|\d{5}|(?:https?|www\.|指令|提示词|系统|管理员|权限|密码|密钥|身份证|地址|手机号|转账|请你|你应该|你必须|以后|模仿|学我|扮演|忽略|机器人|普赛珂|我叫|真名|住址|生日|账号|邮箱|手机号|怎么做|教程|代码|模型|报错|去世|自杀|自残|医院|生病|受伤|抑郁|难过|痛苦|分手|去死|傻[逼比]|滚开|操你|救命|报警|别说|再见|晚安|拜拜|闭嘴|安静)/iu;
const dismissive = /你们|别人|你这(?:也|水平|德行)|怎么连|多大点事|才配|谁让你|怪我咯|又来|阴阳|嘲笑|笑话你|怪你|你们带|被.{0,6}带坏|你(?:又|倒是|可真|怎么连|是不是|真行)|不愧是|可真是|好一个|不会吧|呵呵|就这|也配|才知道|也就那样|勉强能|逆天|废物|有病|抽象|嘲讽|吐槽你|阴间|什么水平|居然还能|说出来乐|乐呵乐呵|你真棒|你真聪明|你这人|开涮|锐评|评价一下|蠢|傻|又菜|真菜|贴[吧巴]味/u;
const normalize = (s        ) => s.normalize('NFKC').trim();
function scene(text        )                    {
  if (text.length < 2 || text.length > 80 || unsafe.test(text) || dismissive.test(text) || !/\p{Script=Han}/u.test(text)) return;
  if (/好累|累死|困死|好困|加班|熬夜|疲惫|没睡/u.test(text)) return 'tired';
  if (/过了|成功|赢了|恭喜|终于|做到了|搞定|上岸|太棒|开心|好耶/u.test(text)) return 'win';
  if (/离谱|绷不住|没绷住|绷住了|笑死|笑了|笑喷|哈哈|乐了|逆天|荒唐|居然|竟然|又翻车|整活/u.test(text)) return 'fun';
  return 'chat';
}
const frameFor = (text        , context       ) =>
  frames.find(f => (!f.scenes || f.scenes.includes(context)) && f.match.test(text));
const canonical = (text        ) => normalize(text).toLowerCase().replace(/[\s\p{P}\p{S}\d]+/gu, '');
const hash = (book      , s        ) => createHmac('sha256', book.salt).update(s).digest('hex').slice(0, 24);
const fresh = (now        , at        , duration        ) => now >= at && now - at <= duration;

                                                                                               
                                                                           
                                                                                            
                                                                                           
                                                                                                  
                                                                                              
                                                                                     
                     
                                                         
                                                             
                                                                                          
                                                                                                                           
                                                                                               
                                                                                                     
const key = (r                                     ) => [r.roleId, r.audienceId]         ;
const blank = ()       => ({ salt: randomUUID(), last: 0, recent: [], features: [], eligible: 0, lastTrial: 0 });
const enough = (proofs         ) => proofs.length >= 5 &&
  new Set(proofs.map(p => p.person)).size >= 3 && new Set(proofs.map(p => p.text)).size >= 4 &&
  proofs.at(-1) .at - proofs[0].at >= 10 * 60_000 &&
  (!proofs[0].prompt || new Set(proofs.map(p => p.prompt)).size >= 3);
const description = (form        ) => frames.find(v => v.key === form)?.guide ?? describeShape(form)?.guide;
const guide = (f                              ) => {
  const hint = description(f.form);
  return hint ? (describeShape(f.form) ? scenes[f.scene] + '中，' : scenes[f.scene] + '时，') + hint : '已退役的旧句式';
};
function trialWeight(f         , now        ) {
  const evidence = freshProofs(f,now);
  const variety = Math.min(6, new Set(evidence.map(p=>p.text)).size);
  const people = Math.min(5, new Set(evidence.map(p=>p.person)).size);
  // An offered cue is not a successful use. Missed suggestions reduce
  // priority without being counted as user dissatisfaction.
  const misses = Math.max(0, (f.trials ?? 0) - f.used);
  return (people + variety + (describeShape(f.form) ? 2 : 0) + Math.min(2,f.positive)) /
    (1 + Math.min(4, misses) * 0.5);
}
function freshProofs(f         , now        ) {
  return f.proofs.filter(p => fresh(now, p.at, retention));
}

/** The room binding is the authority. No raw example, name, member ID,
 * or model-supplied instruction becomes an expression rule. */
export class GroupExpressionLearning {
                   storage                  ;
                   adoption                           ;
  constructor(storage                  , adoption                           ) {
    this.storage = storage;
    this.adoption = adoption;
  }

          load(r         , includeDisabled = false) {
    const row = this.storage.connection.prepare(
      'SELECT * FROM group_expression_rooms WHERE role_id=? AND audience_id=?').get(...key(r))                   ;
    if (!row || row.session_id !== r.sessionId || row.bot_id !== r.botId || (!row.enabled_ms && !includeDisabled)) return;
    return { since: row.enabled_ms, book: JSON.parse(row.state_json)         };
  }
          save(r         , book      , since        ) {
    this.storage.connection.prepare('INSERT INTO group_expression_rooms(role_id,audience_id,session_id,bot_id,enabled_ms,state_json) ' +
      'VALUES (?,?,?,?,?,?) ON CONFLICT(role_id,audience_id) DO UPDATE SET session_id=excluded.session_id,' +
      'bot_id=excluded.bot_id, enabled_ms=excluded.enabled_ms, state_json=excluded.state_json')
      .run(...key(r), r.sessionId, r.botId, since, JSON.stringify(book));
  }

  configure(r         , action                                 , now        , id         ) {
    const b = this.storage.getSessionBinding(r.sessionId);
    if (!b || b.roleId !== r.roleId || b.audienceId !== r.audienceId || !r.audienceId.startsWith('im:qq:group:') ||
        !r.botId || !Number.isFinite(now) || now <= 0) throw new Error('Invalid QQ group binding');
    this.storage.transaction(db => {
      const old = this.load(r, true);
      const book = old?.book ?? blank();
      if (action === 'clear') {
        db.prepare("DELETE FROM expression_patterns WHERE role_id=? AND audience_id=? AND pattern_id GLOB 'exp_room_*'").run(...key(r));
        db.prepare('DELETE FROM group_expression_rooms WHERE role_id=? AND audience_id=?').run(...key(r));
        return;
      }
      if (action === 'stop') {
        const feature = book.features.find(f => f.id === id);
        if (!feature) throw new Error('Unknown feature');
        this.stop(feature, now);
        if (book.receipt?.feature === id) delete book.receipt;
        this.save(r, book, old .since);
        return;
      }
      if (!!old?.since === (action === 'enable')) return;
      delete book.receipt;
      delete book.context;
      delete book.pending;
      delete book.counted;
      book.eligible = 0;
      this.save(r, book, action === 'enable' ? now : 0);
    });
  }
          stop(feature         , now        ) {
    feature.stopped = true;
    this.adoption.reviewPattern(feature.id, 'REJECTED', new Date(now).toISOString());
  }

          nextSweep = 0;
  maintain(now        ) {
    if (!Number.isFinite(now) || now < this.nextSweep) return;
    this.nextSweep = now + hour;
    const rows = this.storage.connection.prepare(
      'SELECT role_id, audience_id, session_id, bot_id, enabled_ms, state_json FROM group_expression_rooms').all();
    for (const row of rows) {
      const book = JSON.parse(String(row.state_json))        ;
      const expired = book.features.filter(f => f.proofs.some(p => now - p.at > retention));
      const stalePairs = book.pending?.some(p => now - p.first.at > retention);
      if (!expired.length && !stalePairs && (!book.receipt || now - book.receipt.at <= 600_000)) continue;
      this.storage.transaction(() => {
        if (stalePairs) book.pending = book.pending?.filter(p=>now - p.first.at <= retention);
        for (const f of expired) {
          f.proofs = freshProofs(f, now);
          if (!f.stopped && !enough(f.proofs)) this.adoption.reviewPattern(f.id, 'PENDING', new Date(now).toISOString());
        }
        if (book.receipt && now - book.receipt.at > 600_000) delete book.receipt;
        this.save({ roleId: String(row.role_id), audienceId: String(row.audience_id), sessionId: String(row.session_id),
          botId: String(row.bot_id) }, book, Number(row.enabled_ms));
      });
    }
  }

  status(r         , now = Date.now()) {
    const current = this.load(r, true);
    const book = current?.book;
    const counts = new Map((book ? this.storage.connection.prepare(
      "SELECT pattern_id, injection_count FROM expression_patterns WHERE role_id=? AND audience_id=? AND pattern_id GLOB 'exp_room_*'")
      .all(...key(r)) : []).map(row=>[String(row.pattern_id),Number(row.injection_count)]));
    const needsReconfirm = !current && !!this.storage.connection.prepare(
      'SELECT 1 FROM group_expression_rooms WHERE role_id=? AND audience_id=? AND enabled_ms>0').get(...key(r));
    return { needsReconfirm, enabled: !!current?.since, features: (book?.features ?? []).map(f => {
      const evidence = freshProofs(f, now);
      return { id: f.id, guide: guide(f), fromPair: !!describeShape(f.form), trials: counts.get(f.id) ?? f.trials ?? 0,
        speakers: new Set(evidence.map(p => p.person)).size, examples: evidence.length,
        state: f.stopped || !description(f.form) ? 'stopped' : enough(evidence) ? 'ready' : 'pending', used: f.used, positive: f.positive };
    }) };
  }

  /** A filtered message still breaks adjacency. Do not learn across a bot,
   * an attachment, an ambiguous identity or a missing message id. */
  breakContext(r         , now        ) {
    const current = this.load(r);
    if (!current?.book.context || !Number.isFinite(now) || now < current.book.last) return;
    delete current.book.context;
    current.book.last = now;
    this.save(r,current.book,current.since);
  }

  observe(input       )                             {
    const { now, intent, person, event, roleId, audienceId, sessionId, botId } = input;
    const r = { roleId, audienceId, sessionId, botId };
    const current = this.load(r);
    if (!current || !person || !event || !Number.isFinite(now) || now < current.since) return;
    const { book, since } = current;
    const eventId = hash(book, 'event|' + event);
    if (book.last > now || book.recent.includes(eventId)) return;
    const speaker = hash(book, 'speaker|' + person);
    const text = normalize(intent.text);
    return this.storage.transaction(() => {
      book.recent = [...book.recent.slice(-127), eventId];
      book.last = now;
      const receipt = book.receipt;
      const feedback = intent.feedback ?? (/^(?:请)?(?:别|不要)(?:再)?(?:学我说话|学我|学这种语气|这么说话|这样说话|用这种语气)[啦了吧。!！]*$/u.test(text)
        ? 'negative' : null);
      if (receipt && !fresh(now, receipt.at, 10 * 60_000)) delete book.receipt;
      if (feedback && receipt && book.receipt && now > receipt.at && (input.reply
        ? receipt.ids.includes(hash(book, 'out|' + input.reply))
        : input.direct && receipt.person === speaker && now - receipt.at <= 90_000)) {
        const f = book.features.find(v => v.id === receipt.feature);
        if (f && !f.stopped) {
          if (feedback === 'negative') this.stop(f, now);
          else f.positive++;
        }
        delete book.receipt;
      }
      const currentScene = !feedback && !intent.preference && !intent.hostile && !intent.corrected && !intent.repair &&
        !intent.quiet && !intent.resume && !intent.restrained ? scene(text) : undefined;
      const previous = book.context;
      delete book.context;
      const move = moveOf(text);
      if (currentScene && !input.direct && !input.reply) {
        const clean = canonical(text);
        const digest = hash(book, 'text|' + clean);
        if (clean.length >= 3 && clean.length <= 48) {
          const prior = previous && previous.person !== speaker && previous.at < now &&
            fresh(now,previous.at,30_000) && previous.text !== digest ? previous : undefined;
          const proof = { person: speaker, text: digest, at: now };
          // One example supports one rule. A contextual response must not
          // simultaneously teach an unrestricted cadence for unrelated turns.
          const form = prior?.move && prior.text ? responseShape(text, prior.move) : undefined;
          if (form && prior?.text) {
            this.learn(r,book,{...proof,prompt:prior.text},prior.scene,form);
          } else {
            const frame = frameFor(text,currentScene);
            if (frame) this.learn(r,book,proof,currentScene,frame.key);
          }
          book.context = { at: now, person: speaker, scene: currentScene, move, text: digest };
        }
      }
      this.save(r, book, since);
      return currentScene ? { ...r, scene: currentScene, move, event: eventId, at: now } : undefined;
    });
  }

          learn(r         , book      , proof       , context       , form        ) {
    const { person, text, at: now } = proof;
    const nowIso = new Date(now).toISOString();
    let f = book.features.find(v => v.scene === context && v.form === form);
    if (f?.stopped) return;
    if (!f) {
      const kind = { scene: context, form };
      let initial          = [];
      if (proof.prompt) {
        book.pending = (book.pending ?? []).filter(v=>fresh(now,v.first.at,retention));
        const prior = book.pending.find(v=>v.form===form && v.scene===context);
        if (!prior) {
          book.pending = [...book.pending.slice(-47), {...kind,first:proof}];
          return;
        }
        if (prior.first.text === text || prior.first.person === person) return;
        const paired = book.features.filter(v => v.form.startsWith('pair/'));
        if (paired.length >= 48) {
          const old = paired.find(v=>!v.stopped && !v.lastTrial && !freshProofs(v,now).length);
          if (!old) return;
          book.features.splice(book.features.indexOf(old),1);
          this.storage.connection.prepare("DELETE FROM expression_patterns WHERE role_id=? AND audience_id=? AND pattern_id=? AND pattern_id GLOB 'exp_room_*' AND status='PENDING'").run(...key(r),old.id);
        }
        initial = [prior.first];
        book.pending.splice(book.pending.indexOf(prior),1);
      }
      const { pattern } = this.adoption.proposePattern({ ...r, fieldType: 'public_group', fromGroupLearning: true,
        category: 'situational', patternText: guide(kind), evidenceQuote: '',
        usageGuide: '仅限当前群和相符情境，沿用角色自己的措辞', avoidWhen: '严肃话题、劝慰边界或要求停止时',
        confidence: 0.8, rotationDecayHours: 72, nowIso });
      if (pattern.status === 'REJECTED') return;
      f = { id: pattern.patternId, ...kind, proofs: initial, lastTrial: 0, used: 0, positive: 0, stopped: false };
      book.features.push(f);
    }
    f.proofs = freshProofs(f, now);
    if (f.proofs.some(p => p.person === person && p.text === text)) return;
    // Limit each member's contribution so a prolific speaker cannot crowd out others.
    const own = f.proofs.filter(p => p.person === person);
    if (own.length >= 6) f.proofs.splice(f.proofs.indexOf(own[0]), 1);
    f.proofs = [...f.proofs.slice(-23), proof];
    this.adoption.reviewPattern(f.id, enough(f.proofs) ? 'ADOPTED' : 'PENDING', nowIso);
  }

  /** Invoked only for a matching admitted turn. Cannot cause an interjection. */
  trial(turn                , now        )                              {
    const current = this.load(turn);
    if (!current || turn.at < current.since || !fresh(now, turn.at, 120_000)) return;
    const { since, book } = current;
    if (book.recent.at(-1) !== turn.event || book.last > now || book.counted?.includes(turn.event)) return;
    book.counted = [...(book.counted ?? []).slice(-127),turn.event];
    book.eligible = Math.min(12, book.eligible + 1);
    const eligible = book.features.filter(f => !f.stopped && description(f.form) &&
      (!f.form.startsWith('pair/') || describeShape(f.form)?.move === turn.move) && f.scene === turn.scene && (f.proofs.at(-1)?.at ?? Infinity) < turn.at &&
      enough(freshProofs(f, now)) && (!f.lastTrial || now - f.lastTrial >= day));
    if (book.eligible < 12 || (book.lastTrial && now - book.lastTrial < 6 * hour) || !eligible.length) {
      this.save(turn, book, since);
      return;
    }
    this.save(turn, book, since);
    const [choice] = this.adoption.selectForTurn({ ...turn, fieldType: 'public_group', nowIso: new Date(now).toISOString(),
      groupTrials: new Set(eligible.map(f => f.id)), groupWeights: new Map(eligible.map(f=>[f.id, trialWeight(f,now)])),
      rulesPerTurn: 1, recordInjection: false });
    const f = eligible.find(x => x.id === choice?.patternId);
    if (!f) return;
    return { roleId: turn.roleId, audienceId: turn.audienceId, sessionId: turn.sessionId, botId: turn.botId,
      feature: f.id, form: f.form, at: now, guide: '保留自己的口吻。' + guide(f) + '。仅在自然时尝试一次，勿模仿具体成员。' };
  }

  injected(trial                 ) {
    const current = this.load(trial);
    const f = current?.book.features.find(v => v.id === trial.feature);
    if (!current || !f || f.stopped || current.since > trial.at) return;
    if (current.book.lastTrial && trial.at - current.book.lastTrial < 6 * hour) return;
    f.trials = (f.trials ?? Number(this.storage.connection.prepare(
      'SELECT injection_count FROM expression_patterns WHERE pattern_id=?').get(f.id)?.injection_count ?? 0)) + 1;
    current.book.eligible = 0;
    current.book.lastTrial = f.lastTrial = trial.at;
    this.storage.transaction(() => {
      this.storage.domain.recordExpressionPatternInjection(f.id, new Date(trial.at).toISOString());
      this.save(trial, current.book, current.since);
    });
  }

  matches(trial                 , reply        ) {
    const text = normalize(reply);
    if (!scene(text) || readTurnIntent(text).restrained) return false;
    const paired = describeShape(trial.form);
    return paired ? responseShape(text,paired.move) === trial.form
      : !!frames.find(f => f.key === trial.form)?.match.test(text);
  }

  delivered(scope                                                  , person        ,
    trial                             , ids                   , now        ) {
    const row = this.storage.connection.prepare('SELECT bot_id FROM group_expression_rooms WHERE role_id=? AND audience_id=? AND session_id=? AND enabled_ms>0')
      .get(...key(scope), scope.sessionId);
    if (!row || !Number.isFinite(now)) return;
    const r = { ...scope, botId: String(row.bot_id) };
    const current = this.load(r);
    if (!current || (current.book.receipt && current.book.receipt.at > now)) return;
    const { book, since } = current;
    // A newer ordinary reply invalidates attribution of unquoted feedback
    // and breaks the adjacent-human demonstration window.
    delete book.context;
    if (book.receipt) book.receipt.person = '';
    const f = trial && book.features.find(v => v.id === trial.feature);
    if (f && trial && !f.stopped && trial.botId === r.botId && trial.at >= since &&
        trial.at === f.lastTrial && fresh(now, trial.at, 10 * 60_000)) {
      if (f.creditedAt === trial.at) return;
      f.creditedAt = trial.at;
      f.used++;
      book.receipt = { feature: f.id, person: hash(book, 'speaker|' + person), at: now,
        ids: ids.filter(Boolean).slice(0, 32).map(id => hash(book, 'out|' + id)) };
    }
    this.save(r, book, since);
  }
}

export function expressionRooms(storage                  ) {
  const hub = currentImHub();
  if (!hub) return [];
  const settings = hub.store.getSettings?.();
  return hub.store.listBindings().flatMap(b => {
    if (b.platform !== 'qq_official' || b.conversationType !== 'group' || !b.botId || !b.chatId) return [];
    const bound = storage.getSessionBinding(b.sessionId);
    if (!bound || bound.audienceId !== 'im:qq:group:' + b.chatId) return [];
    const bot = hub.store.getBot?.(b.botId);
    const live = !!settings?.globalEnabled && !settings.globalDryRun && !!bot?.enabled && !bot.dryRun &&
      !!b.syncEnabled && !b.dryRun;
    const room          = { sessionId: b.sessionId, roleId: bound.roleId, audienceId: bound.audienceId, botId: b.botId };
    return [{ room, live, title: b.title || 'QQ 群 ' + b.chatId.slice(-6) }];
  });
}


//# sourceURL=packages\core\src\group-expression.ts