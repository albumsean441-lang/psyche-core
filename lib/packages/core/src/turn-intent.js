import { memoryDialogueText } from '../../protocol/src/transport-text.js';
import { horizonSignals } from './interaction-observations.js';

// Only short, complete requests may mutate a preference. Never put arbitrary user text
// into a steering instruction. Keep each inverse separate from the original action.
export const PREFERENCES = {
  concise: { label: '简短回复', directive: '对这位发言人先给简明答案，需要时再展开。',
    set: /^(?:我喜欢|我希望你|和我聊天时|对我|给我)?(?:请|尽量)?(?:回复|回答|说话)(?:请|尽量)?(?:简短|简洁|短)(?:一?点|一些|些)?$/,
    unset: /^(?:回复|回答)(?:不用|不必)(?:那么)?(?:简短|简洁)$|^可以详细(?:一点|些|回答|说说)$/ },
  noQuestions: { label: '减少追问', directive: '这位发言人希望少些追问，避免用问题例行收尾。',
    set: /^(?:请)?(?:别|不要)(?:总是|一直|老是|每次都|再)?(?:追问我|问我问题|用问句结尾|用问题结尾|反问我)$/,
    unset: /^(?:可以|允许你)(?:再|继续)?(?:追问我|问我问题|用问句结尾)(?:了)?$/ },
  noTeasing: { label: '避免调侃', directive: '尊重这位发言人的边界，不拿对方开玩笑或调侃对方。',
    set: /^(?:请)?(?:别|不要|不许)(?:再|老是|总是|总)?(?:拿我开玩笑|调侃我|取笑我|开我的?玩笑|跟我开玩笑|嘲笑我|玩我的梗|阴阳(?:怪气|我)?|评价我|点评我|嘲讽我|挖苦我|拿我开涮)(?:了)?$/,
    unset: /^(?:可以|允许你)(?:再|继续)?(?:拿我开玩笑|调侃我|跟我开玩笑)(?:了)?$/ },
}         ;
                                                  
                                                           

// A mention of tone is enough to avoid a joke. Attributing blame or changing
// a preference needs much stronger evidence from the actual addressee.
const toneTopic = /阴阳怪气|阴阳我|夹枪带棒|嘲讽|讽刺|挖苦|说话带刺|反讽|说反话|锐评|贴吧(?:味|里?出来)|爹味|好好说话|指指点点|别帮腔|别点评|别评价|说教|冷嘲热讽|yygq/iu;
const stopTeasing = /^(?:请|麻烦|能不能)?(?:你)?(?:别|不要|不许|少|别在这|不要在这)(?:再|一直|总是|老是|随便|老|总)?(?:阴阳(?:怪气|我)?|讽刺我|嘲讽我|挖苦我|说反话|开玩笑|开这种玩笑|乱开玩笑|拿我开涮|夹枪带棒|冷嘲热讽|乱评(?:价)?|到处点评|指指点点|替我说话|说教|评价我|点评我|教我做事|yygq)(?:了|行吗|好吗)?$/iu;
const objection = /^你(?:怎么|为什么|是不是|是在|这是在|说话|这(?:句)?话|刚才)?(?:听着|怎么|怎么又|又|也太|太|有点|一直|老是|总是|在)?(?:这么|那么|在|又|老|总)?(?:阴阳(?:怪气|我)?|讽刺我|嘲讽我|挖苦我|说反话|夹枪带棒|冷嘲热讽|带刺|难听|说教|yygq)(?:的|了|我|吗|吧|啊|呀|呢|是吧){0,3}$/iu;
const serious = /我(?:是)?认真的|说正事|正经点|严肃点|不(?:太)?好笑|不开玩笑|别开玩笑|别玩梗|别闹|别贫|别逗|生气|难受|痛苦|焦虑|烦死|委屈|崩溃|伤心|难过|抑郁|自杀|受伤|去世|生病|住院|失业|分手|被骂|吵架|压力好大|撑不住|好累|累死|故障|报错|出错|失败|救命|求助|急救/u;
const stop = /^(?:麻烦|请)?(?:你)?(?:先|暂时)?(?:安静|闭嘴|(?:别|不要)(?:再)?(?:插嘴|插话|接话|接茬|帮腔|吵|回|回复|打断我?|说话|说|凑热闹))(?:一会儿?|一下|会儿?|了)?$/u;

// Shared, deterministic observations. Identity and permission to act are checked by
// the caller. The speaker's words can describe someone else's request in quotes.
export function readTurnIntent(raw        ) {
  const text = memoryDialogueText(raw);
  const sentence = text.trim().replace(/^(?:@?(?:普赛珂|机器人|PsycheCore))[\s，,、:：]*/iu,'')
    .replace(/[。.!！~～\s]+$/u,'').replace(/(?:[,， ]*谢谢|吧|啦|哦|哈)$/u,'').trim();
  const short = sentence.length <= 60 && !/[\r\n「」『』“”"'`<>]/u.test(sentence);
  const parts = sentence.split(/[\s，,。！!、]+/u);
  const quiet = short && parts.length <= 3 && parts.every(s => stop.test(s));
  const plain = sentence.replace(/[?？]+$/u,'');
  const toneComplaint = short && !quiet && (objection.test(plain) || stopTeasing.test(plain) ||
    /^(?:(?:能不能|能|可以|请)?好好说话|你说话(?:怎么|也)?(?:这么|那么|太|好)冲|说话别这么冲|你这(?:样|么说)不好笑|这(?:个玩笑|话|一点也?)?不好笑|你这话说得太难听了|你这也太阴阳怪气了|你别什么都点评|能不能不要什么都评价一下|别这么说|别这样说话|别用这种语气)(?:了|行吗|好吗)?$/u.test(plain));
  // An invitation to guess a third person's motives is not evidence of them.
  const speculate = /(?:他|她|这人|那人|这家伙|那家伙|这个人|那个人|这位群友)(?:们|俩)?(?:到底|究竟|又|在|脑子里|心里|是|有|个|什么|是不是|怎么|为什么|为啥|这么|那么|也太){0,4}(?:想干(?:什么|啥|嘛)|想(?:什么|啥)|怎么想的|图什么|啥心态|什么心态|什么心理|什么毛病|什么目的|故意的|有病|蠢|丢人|菜得|真笨)/u.test(text);
  const restrained = quiet || toneComplaint || speculate || toneTopic.test(text) || serious.test(text);
  const resume = short && /^(?:你)?(?:可以(?:回来|出来|接话|说话|继续说|回复)(?:了)?|恢复聊天|继续聊|回来|解除静默)$/u.test(sentence);
  const prefText = sentence.replace(/^(?:以后|今后|下次|往后)[，, ]*/u,'');
  const key = short ? (Object.keys(PREFERENCES)                ).find(k =>
    PREFERENCES[k].set.test(prefText) || PREFERENCES[k].unset.test(prefText)) : undefined;
  const corrected = /你(?:刚才|好像|又)?(?:弄错|搞错|理解错|记错|听错|说错|误会)|(?:不是这个|不是这个意思|不是我说的|我的意思是|答非所问)|\byou (?:misunderstood|got it wrong)\b/i.test(text);
  const confirmed = /(?:说得对|对[，, ]*就是|没错|是这个意思|解决了|有帮助|多谢|谢谢你)|\b(?:exactly|that worked)\b/i.test(text);
  return {
    text, quiet, resume, toneComplaint, restrained, speculate, horizon: horizonSignals(text), corrected, confirmed,
    preference: key && { key, revoke: PREFERENCES[key].unset.test(prefText) },
    repair: short && /^(?:对不起|抱歉|刚才是我不对|我道歉|别难过|别生气|没事了)(?:了|呀)?$/.test(sentence),
    hostile: /(?:滚开|你真蠢|烦死你了)/.test(text),
    opening: /(有没有人|谁懂|救命|怎么回事|咋办|笑死|绷不住|太离谱|潜艇|报错|开题|怎么办|\?|？)/i.test(text),
    feedback: short && /^(?:这样就好|就这样|这样很好|这样挺好|这样可以|我喜欢这样|这就对了|正合我意)$/.test(sentence)
      ? 'positive'          : toneComplaint || (key === 'noTeasing' && !PREFERENCES.noTeasing.unset.test(prefText)) || short && /^(?:不要这样|别这样|我不喜欢这样|不要这样回我|别这么说|这样不好|不喜欢这种回复)$/.test(sentence)
        ? 'negative'          : null,
  };
}


//# sourceURL=packages\core\src\turn-intent.ts