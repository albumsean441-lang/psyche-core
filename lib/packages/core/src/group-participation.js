                                                                                  
import { readTurnIntent } from './turn-intent.js';

/** Conversational purpose, never an authorization or a source of speaker identity. */
                                                                                                                                   

export const ambientFocus                                      = {
  celebrate:'current', requested_image:'current', shared_image:'same_speaker', share:'same_speaker',
  topic:'discussion', repair:'discussion', company:'same_speaker', choice:'current',
};
                 
               
                                             
                     
                                 
                      
  

const joy = /^(?:哦*耶+[耶嘿]*|好耶+|太好了|太棒了|芜湖+|呜呼+|万岁|开心死了|好开心|终于成了|赢啦|成功啦|yay+|woohoo+)[啊呀啦哇哈嗷咯～~!！。🎉🥳\s]*$/iu;
const nonChat = /^(?:\[(?:卡片消息|分享消息|QQ小程序|合并转发|小程序|JSON消息|XML消息)\]|!\[img|\/\S|暂不能查看该消息)/iu;
const unsafe = /https?:\/\/|^[/!！]\S|^\s*<@/iu;
const company = /(?:没人|没有人|有没有人|想找个?人|来个?人|找个?人|有谁|谁能).{0,4}(?:陪我(?:聊|说说话)|和我聊|一起聊天)|谁来聊聊/u;
const listen = /(?:有没有人|有人(?:可以|愿意|能)|谁能|谁愿意|想找个?人|想有个?人)(?:可以|愿意|能)?(?:听我(?:说说|倾诉|吐槽|讲讲)|陪我(?:说说话|聊聊|待一会儿?)|安慰我)/u;
const decline = /不要|不想|不需要|不用|别|谁说|[他她]说|拒绝|滚|没人想|没有人想|不愿意|[“”「」]/u;
const choice = /^(?:兄弟们|朋友们|各位|大伙[儿]?|大家|群友们|家人们|伙计们|老师们)[，,！!啊呀\s].{0,28}(?:纠结|怎么选|选哪|选.{1,15}还是|推荐哪个|有啥建议)/u;
const directed = /^(?:你[俩两们]?|他[俩两们]?|她[俩两们]?|人家|这人|那人|这家伙|咱俩|咱两)|(?:是不是|就是|真是).{0,4}(?:笨|蠢|菜|傻|垃圾)|谁让|活该/u;
// Require a firsthand or temporal anchor plus a concrete activity or outcome.
// The current subject wins: never borrow another member's plans.
const firsthand = /^(?:我(?:们|俩)?(?:想|要|刚|做|吃|用|买|也|还|在|最近|第|准备|打算|决定|计划|试|今天|终于|喜欢|不喜欢|从没|都没|以前|家|开始|发现)|打算|准备|第一次|是时候|好久没)/u;
const timeAnchor = /^(?:今[天晚早儿日]|明[天早晚]|昨[天晚]|周末|这周|下周|最近|刚[才刚]?|终于|这次|等下|待会儿?|一会儿?)/u;
const activity = /去|看|试|做|画|学|打|玩|读|跑|买|换|写|装|吃|拍|通关|研究|分析|搭|开|练|爬|旅行|出门|完成|拿到|继续|发现|搞|出发|工作|参加|走路|下班|上班|厨房|放[点了过]|直播|首映|发布|分享|赢|抽|做饭|到手|升级|出[了来]|下的|通勤/u;
const win = /(?:终于|总算|第一次|居然|竟然|成功).{0,15}(?:成了|过了|成功|拿下|赢|(?:过瘾|痛快|爽)了|搞定|通过|跑通|画完|出货|集齐|做完|完成|上线|找到了)|^(?:我)?赢了[啊哦呀啦~！!。]*$/u;
const shareCue = /(?:这(?:个|张|是)?我|我(?:的|来|刚|做|画|拍|试)|刚(?:拍|做|画)|分享|新鲜出炉|快看|给大家看|太(?:好看|漂亮|美|可爱|有趣|好玩)了)/u;
const needsPlayer = /^(?:有(?:没(?:有)?)?人?|谁(?:能|来)?|来[个位]?(?:人|队友)?)(?:一起|想|能|要|来|可以|跟我|陪我|想要|跟我们|和我){0,3}(?:组队|开黑|双排|上号|开一局|拼车|面基)(?:的|一起)?(?:吗|么|没|不|嘛|呀|啊|呢)?[~～。！？?!\s]*$/u;
const aboutPeople = /都怪|怪你|你[们俩]|他[们俩]|她[们俩]|人家|这家伙|队友|别人的|[你他她](?:就|也|又|太|真的?|的|在|说|做|干|玩|是)|笨蛋|傻[逼子]|脑残|玻璃心|挖苦|嘲笑|不满|真服了|恶心|丢人|阴阳怪气|禁言|身份证|密码|手机号/u;
const idea = /(?:我发现|我试过|原来|这样一来|有个思路|我在想|突然想到|有意思的是|换个角度|其实可以|还有一种|没想到|有个问题|有点好奇)/u;
const refusal = /(?:别插|别接|别吵|别回|闭嘴|别打断|滚开|别帮腔|别点评|不要插话)/u;

// Two speakers have contributed to the same subject. A common pronoun,
// a backchannel, or a single person's repeated posts cannot establish this.
function sharedSubject(text        , context                             ) {
  const keys = [...text.replace(/我们|大家|可以|感觉|其实|发现|这样|这个|那里|有点|原来|还有|想到|怎么|就是|时候|问题|一下|今天|一个|好奇/gu,' ')
    .matchAll(/(?=([\p{Script=Han}]{2}|[a-z\d]{3,}))/giu)].map(m=>m[1]);
  return keys.some(k => new Set(context.filter(row => row.speaker > 0 && !row.service &&
    !row.toPeer && row.ageMs <= 150_000 && row.text.includes(k)).map(row => row.speaker)).size >= 2);
}

/** Decide if a weak, unaddressed message has a positive social opening.
 * Strong requests still use the normal gate. The history is local-only. */
                                                                                  
export function contextualOpening(input          , hold         )          {
  if (!input.groupHistory) return {hold};
  const support = listen.test(input.text) && !decline.test(input.text);
  if (hold && !(support && hold === 'sensitive_aside') &&
      !['ambient_media','peer_exchange','short_reaction','no_invitation'].includes(hold)) {
    return { hold };
  }
  const intent = readTurnIntent(input.text);
  const text = intent.text.trim();
  if (nonChat.test(text) || (hold && refusal.test(text))) return {hold:'not_conversation'};
  const wantsCompany = support || (company.test(text) && !decline.test(text));
  if ((company.test(text) || listen.test(text)) && !wantsCompany) return {hold:'declined_company'};
  if (input.termOffer || intent.quiet || intent.speculate || intent.toneComplaint || intent.preference ||
      intent.hostile || intent.feedback || (intent.restrained && !support)) return {hold};
  if (needsPlayer.test(text)) return {hold:'requires_participant'};
  if (/不满|禁言|好烦|烦人|关掉/u.test(text) && /机器人|这家伙|不满|禁言|这(?:个)?(?:ai|bot)/iu.test(text) &&
      !/^(?:请问|求助|怎么|如何)|怎么(?:处理|办|解决|设置)/u.test(text)) return {hold:'sensitive_aside'};
  const history = input.groupHistory.slice(-40).reverse().filter(h => h.ageMs >= 0 && h.ageMs <= 600_000 &&
    Number.isInteger(h.speaker) && h.speaker >= 0).sort((a,b) => a.ageMs - b.ageMs);
  const lastBot = history.find(h => h.speaker === 0);
  const lastMine = history.find(h => h.speaker === 1);
  const last = history[0];
  const image = /^(?:\[图片\]\s*)+$/u.test(text);
  if (image && input.hasImage && input.recentReplyToSpeaker && lastBot && lastBot.ageMs <= 120_000 &&
      /(?:请|能|可以|方便|麻烦|再|把|发).{0,14}(?:截图|照片|原图|图片|张图)|(?:截图|照片|原图|图片).{0,6}(?:发来|发我|发一下|贴出来|给我看)/u.test(lastBot.text)) {
    return {action:'requested_image',grounded:true};
  }
  const echo = /^([\p{L}\p{N}]{2,9})[?？]+$/u.exec(text)?.[1];
  // A challenge to an assumption requires both a real receipt to the same
  // speaker and a matching claim. Do not import a different member's plan.
  if (input.recentReplyToSpeaker && lastBot && lastBot.ageMs <= 120_000 &&
      (intent.corrected || (echo && lastBot.text.includes(echo)))) return {action:'repair'};
  if (echo && /[?？]{2,}/u.test(text) && !/(?:怎么|什么|为啥|哪里|谁|咋|如何|多少|为什么)/u.test(echo)) {
    return {hold:'unanchored_echo'};
  }
  // Interrogative form alone can be a suggestion to the previous speaker
  // or the second half of one's own exclamation. Don't infer an addressee
  // across an intervening turn, an actual request or a verified follow-up.
  if (!input.recentReplyToSpeaker && !hold && text.length <= 36 &&
      !/大家|各位|群友|请问|求助|帮忙|谁能|有人|怎么(?:办|解决|处理|修复)|什么原因|[，,。；;\n]/u.test(text)) {
    if (last && !last.service && !last.toPeer && last.ageMs <= 20_000) {
      if (last.speaker > 1 && /我(?:的|没|不|想|只有|用|还|在|打算|需要|刚|准备)/u.test(last.text) &&
          /^那(?:你)?(?:为什么|为啥|怎么)不(?:先|去|换|买|试|用|找|把|让|问|选)/u.test(text)) {
        return {hold:'peer_continuation'};
      }
      if (last.speaker === 1 && /^(?:我[草艹靠]|服了|无语了?|气死我了|真离谱|绷不住了)[啊呀了！!。~～\s]*$/u.test(last.text) &&
          /怎么.{0,6}(?:这么|那么).{1,6}$/u.test(text)) return {hold:'venting'};
    }
    if (/^[\p{L}\d]{1,10}这(?:下|回)(?:还|又)?怎么说[呢啊呀了！!？?。~～\s]*$/u.test(text) &&
        !/英语|日语|中文|翻译|用.{1,4}语/u.test(text)) return {hold:'rhetorical_aside'};
  }
  // A group choice with a question mark is already an open question. Keep
  // the purpose before the generic fast return, even without a weak hold.
  const isChoice = choice.test(text) && !directed.test(text) && !/评价|点评|谁更|他俩|她俩/u.test(text);
  if (!hold && isChoice && !unsafe.test(text)) return {action:'choice'};
  if (!hold && !image && !wantsCompany) return {};
  if (unsafe.test(text)) return {hold:'not_conversation'};
  // Fresh social turns should leave room for others. Follow-ups to actual
  // questions above are not discretionary social turns.
  if (lastBot && lastBot.ageMs < 90_000) return {hold:'leave_room'};
  // Reserve one short drafting window per room. A second optional response
  // from another speaker would otherwise start even before the first lands.
  if (history.some(h => h.speaker > 0 && h.entered && h.ageMs < 25_000)) return {hold:'same_turn'};
  if (history.some(h => h.ageMs < 60_000 && h.speaker > 0 && !h.toPeer && !h.service &&
      (refusal.test(h.text) || ((!support || h.speaker !== 1) && readTurnIntent(h.text).restrained)))) return {hold:'serious_context'};
  if (image) {
    const disputed = history.some(h => h.speaker === 1 && h.ageMs < 20_000 &&
      !h.toPeer && !h.service && /都怪|怪你|活该|别说了|又输了|不高兴/u.test(h.text));
    if (!disputed && input.hasImage && last?.speaker === 1 && !last.toPeer && !last.service && last.ageMs <= 20_000 &&
        !unsafe.test(last.text) && !nonChat.test(last.text) && !directed.test(last.text) && !aboutPeople.test(last.text) &&
        (shareCue.test(last.text) || joy.test(last.text) || win.test(last.text))) {
      return {action:'shared_image',grounded:true};
    }
    return {hold:'ambient_media'};
  }
  if (joy.test(text)) return {action:'celebrate'};
  if (lastMine?.toPeer && lastMine.ageMs <= 30_000) return {hold:'peer_continuation'};
  if (wantsCompany && !directed.test(text) && !/[“”「」]|他说|她说|他们|别人/u.test(text)) return {action:'company'};
  if (isChoice) return {action:'choice'};
  if (aboutPeople.test(text) || directed.test(text) ||
      /(?:我收回|没有依据|我随口说的|我试试|我看看|我查查|我等下再|别人说的)/u.test(text)) return {hold};
  if (/(?:没能?|并未|差点|还差|没法|不能|未能|别想).{0,5}(?:赢|成功|完成|过关|通过|拿下)|[输败]了|没过|白忙|翻车/u.test(text)) return {hold};
  if (win.test(text)) return {action:'celebrate',grounded:true};
  if (/(?:是吧|对吧|不是吗|没错吧)[啊呀。！!~]*$/u.test(text)) return {hold};
  if (text.length < 6 || text.length > 180 || /[“”「」]|(?:他说|她说|你说|你觉得|你是|他说的|别人说)/u.test(text)) return {hold};
  if (idea.test(text) && sharedSubject(text, history)) return {action:'topic',grounded:true};
  const crowded = new Set(history.filter(h => h.speaker > 0 && h.ageMs <= 20_000 && !h.service)
    .map(h => h.speaker)).size >= 3;
  const phrase = text.split(/[，。！？,!?；;\n]/u, 1)[0].slice(0, 30);
  const milestone = /^(?:我)?(?:刚刚?|刚才|今天|这两天|最近|终于|第一次|总算)(?:又|才|自己|独立)?(?:学会|做出|拼好|完成|调通|拍到|修好|解锁|试完|学完|跑完|写完|搭好|画好|做完).{2,}/u.test(phrase);
  if (!crowded && milestone) return {action:'share', grounded:true};
  if (!crowded && (timeAnchor.test(text) || firsthand.test(text)) && activity.test(phrase)) {
    // A new conversational opening after a lull, or an explicit first-person
    // report with a second time cue. Neither increases the room's ledger.
    const startsTopic = !!last && last.ageMs >= 30_000;
    const concrete = firsthand.test(text) && /刚|最近|今天|终于|第一次|新|从没|以前/u.test(text);
    return {action:'share',grounded:startsTopic || concrete};
  }
  return {hold};
}

export const participationHint                               = {
  choice:'群里在征集选择建议。只说一个有用的取舍，信息不够可以问最在意什么，别替对方决定。',
  company:'对方想找人聊聊。可以主动说自己在，顺着眼前的话题开个小头，不分析对方为什么没人陪。',
  celebrate:'接住这一声开心，和对方一起高兴就好。别猜原因或点评之前的图。',
  requested_image:'看对方按你刚才的请求发来的图，接着回答原问题。看不清就说清楚，不要编细节。',
  shared_image:'只接发图者刚才分享的这一刻。看得清才说一个真细节，不辨认人物，不代入其他图。',
  share:'只接这人刚分享的事，说一点自己的感受或好奇。别带入别人的图片、安排或身份。',
  topic:'接当前共同话题，从自己的角度补一点新东西。不要选边、当裁判或重复别人的结论。',
  repair:'先核对自己上一句。串错人或说错就收回那一点，没把握就承认不确定。别反问或替人补动机。',
};

/** Precise last-resort checks on a generated *interjection*, never user input,
 * private messages or requested answers. Prefer abstention to rewriting facts. */
export function personalAside(text        )          {
  const body = text.replace(/\s+/gu,'');
  const blame = /(?:被|都怪|全怪|还得怪)(?:你们?|大家|群友)(?:给|把我|把人)?(?:带坏|带偏|教坏|带出来|传染)/u;
  const label = /(?:你们?|他|她)(?:这人|这个人|这家伙|可真|果然|就是|一看就|骨子里|也太|真是|简直|可太|怎么这么|也真).{0,5}(?:蠢|笨|菜|矫情|丢人|嘴硬|玻璃心|心虚|没救|不行|抽象|离谱|有病)/u;
  const mindReading = /[你他她](?:们|俩)?(?:是不是|怕不是|肯定|八成|分明|心里|其实就是|明明).{0,12}(?:故意|心虚|急了|破防|嘴硬|装傻|装懂|装作|害怕|怕丢人|想太多|才(?:突然|刚|终于)?(?:发现|意识到|想明白))/u;
  const pairing = /(?:你们|他俩|她俩)(?:两个|俩|两人)?(?:就|正好|干脆)?(?:凑一队|搭个伴|约好了)/u;
  const taunt = /活该|不愧是你|就你这水平|又菜又爱玩|还真有你的|看把你能的/u;
  return [blame,label,mindReading,pairing,taunt].some(re => re.test(body)) || unsolicitedAppraisal(body);
}

// Pair a personal comparison with a dismissive conclusion. A measurement,
// a first-person anecdote or advice about a technical process alone is fine.
function unsolicitedAppraisal(body       ) {
  const pace = /(?:看[你这]的?|按你(?:这|的)?|照你(?:这|的)?)(?:个)?(?:进度|速度|效率|水平)|(?:你|你们)(?:这才|到现在才|才刚|居然才)/u;
  const gloss = /急不来|别急嘛|慢慢来吧|还早着呢|有得[等练]|还得[练学]|早干嘛去了|还差得远|也就这样|只能这样了/u;
  const faintPraise = /(?:对你(?:们)?来说|以你(?:们)?(?:现在|目前)?的?(?:水平|能力)|就你(?:们)?这(?:水平|能力)).{0,12}(?:已经|能).{0,10}(?:不错|难得|不容易|可以了|挺好)/u;
  return pace.test(body) && gloss.test(body) || faintPraise.test(body);
}

/** Only remove a self-contained final aside. Never splice words, a quotation,
 * structured media or code. For an unsafe whole draft, silence is preferable. */
export function reviewInterjection(text       )        {
  if (!personalAside(text)) return text;
  if (/[\x60<>\[\]{}]/u.test(text)) return '';
  const parts = text.trim().match(/^([\s\S]*[。！？!?])\s*([^。！？!?]+[。！？!?]*)$/u);
  if (!parts || /[“”「」『』"]/u.test(parts[2]) ||
      !unsolicitedAppraisal(parts[2].replace(/\s+/gu,'')) || personalAside(parts[1])) return '';
  return parts[1].trim().length >= 6 ? parts[1].trim() : '';
}


//# sourceURL=packages\core\src\group-participation.ts