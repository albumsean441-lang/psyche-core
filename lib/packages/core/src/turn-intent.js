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
    set: /^(?:请)?(?:别|不要|不许)(?:再|老是)?(?:拿我开玩笑|调侃我|取笑我|开我的?玩笑|跟我开玩笑|嘲笑我|玩我的梗)$/,
    unset: /^(?:可以|允许你)(?:再|继续)?(?:拿我开玩笑|调侃我|跟我开玩笑)(?:了)?$/ },
}         ;
                                                  
                                                           

// Shared, deterministic observations. Identity and permission to act are checked by
// the caller. The speaker's words can describe someone else's request in quotes.
export function readTurnIntent(raw        ) {
  const text = memoryDialogueText(raw);
  const sentence = text.trim().replace(/^(?:@?(?:普赛珂|机器人|PsycheCore))[\s，,、:：]*/iu,'')
    .replace(/[。.!！~～\s]+$/u,'').replace(/(?:[,， ]*谢谢|吧|啦|哦|哈)$/u,'').trim();
  const short = sentence.length <= 60 && !/[\r\n「」『』“”"'`<>]/u.test(sentence);
  const quiet = short && /^(?:麻烦|请)?(?:你)?(?:先|暂时)?(?:安静|闭嘴|别(?:再)?(?:插嘴|插话|接话|吵|吵了|回|回了|回复|回复了|打断我?|说话|说了)|不要(?:再)?(?:插嘴|插话|接话|说话|回复|打断我?))(?:一会儿?|一下|会儿?|了)?$/u.test(sentence);
  const resume = short && /^(?:你)?(?:可以(?:回来|出来|接话|说话|继续说|回复)(?:了)?|恢复聊天|继续聊|回来|解除静默)$/u.test(sentence);
  const prefText = sentence.replace(/^(?:以后|今后|下次|往后)[，, ]*/u,'');
  const key = short ? (Object.keys(PREFERENCES)                ).find(k =>
    PREFERENCES[k].set.test(prefText) || PREFERENCES[k].unset.test(prefText)) : undefined;
  const corrected = /你(?:刚才|好像|又)?(?:弄错|搞错|理解错|记错|听错|说错|误会)|(?:不是这个|不是这个意思|不是我说的|我的意思是|答非所问)|\byou (?:misunderstood|got it wrong)\b/i.test(text);
  const confirmed = /(?:说得对|对[，, ]*就是|没错|是这个意思|解决了|有帮助|多谢|谢谢你)|\b(?:exactly|that worked)\b/i.test(text);
  return {
    text, quiet, resume, horizon: horizonSignals(text), corrected, confirmed,
    preference: key && { key, revoke: PREFERENCES[key].unset.test(prefText) },
    repair: short && /^(?:对不起|抱歉|刚才是我不对|我道歉|别难过|别生气|没事了)(?:了|呀)?$/.test(sentence),
    hostile: /(?:滚开|你真蠢|烦死你了)/.test(text) || (quiet && sentence.includes('闭嘴')),
    opening: /(有没有人|谁懂|救命|怎么回事|咋办|笑死|绷不住|太离谱|潜艇|报错|开题|怎么办|\?|？)/i.test(text),
    feedback: short && /^(?:这样就好|就这样|这样很好|这样挺好|这样可以|我喜欢这样|这就对了|正合我意)$/.test(sentence)
      ? 'positive'          : short && /^(?:不要这样|别这样|我不喜欢这样|不要这样回我|别这么说|这样不好|不喜欢这种回复)$/.test(sentence)
        ? 'negative'          : null,
  };
}


//# sourceURL=packages\core\src\turn-intent.ts