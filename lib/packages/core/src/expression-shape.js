// Learn the relationship between the preceding speaker's move and the
// structure of a human response. The alphabet is closed, the sequences
// are induced. No variable text can ever reach a prompt via a learned key.
const moves = {
  ask: '别人向群里提问',
  share: '别人讲自己的近况',
  news: '别人分享好消息',
  fun: '别人明确邀大家玩梗',
  casual: '大家在闲聊',
}         ;
                                      
export function moveOf(text        )       {
  if (/来个(?:笑话|段子)|接个梗|讲个笑话|玩(?:个|一下)梗|一起整活/u.test(text)) return 'fun';
  if (/[?？]|怎么|为啥|谁知道|求推荐|有没有|吗[呀啊呢]?$/.test(text)) return 'ask';
  if (/成功|终于|搞定|上岸|赢了|考上|过关|做到了/u.test(text)) return 'news';
  if (/^(?:今天|昨天|最近|刚刚|刚才|这两天|我|明天|下周|这周|今晚|昨晚)/u.test(text)) return 'share';
  return 'casual';
}

const openings = {
  a: ['应一声', /^(?:嗯+|噢+|好呀|哦+|懂了|好[的哇]|行呀|原来如此|好耶|哇+|诶+|啊+|收到)$/u],
  b: ['表示共鸣', /^(?:同感|确实|我也|我懂|是啊|对呀|是的|没错|好巧|懂你)/u],
  c: ['说自己的反应', /^(?:我|有点|好想|忍不住|突然|感觉|真想)/u],
  d: ['承接前一句，可用“这”或“那”起头', /^(?:那|这|所以|然后|原来|看来)/u],
  e: ['留一点不确定', /^(?:或许|好像|可能|大概|也许|应该是|感觉像|似乎)/u],
  f: ['送个祝愿', /^(?:希望|祝|恭喜|辛苦|愿|加油|好好休息)/u],
  g: ['说一个具体步骤', /^(?:先|再|最后|可以先|试试|不如先|记得先)/u],
  h: ['补一个细节', /^(?:还有|顺便|而且|另外|特别是|尤其|连|其实|对了|比如)/u],
  j: ['重复一个短音节', /^(\p{Script=Han}{1,2})\1+/u],
  x: ['用自己的话接住内容', /./u],
}         ;
                                
const labels = { s:'短句', m:'稍长的分句', l:'长句' }         ;
const endings = { p:'自然收住', w:'语尾略拖长', i:'用感叹语气结束' }         ;

export function responseShape(text        , move      )                     {
  if (text.length > 64 || /[?？]|\b\d|^(?:你|他|她|它|别|不许|请|帮|求|好一个|真是|不愧|可真)/u.test(text)) return;
  const body = text.replace(/[。!~.]+$/u,'');
  const clauses = body.split(/[。!，,、…\. ]+/u);
  if (!clauses.length || clauses.length > 4 || clauses.some(s=>!/^\p{Script=Han}{1,20}$/u.test(s))) return;
  const ops = Object.keys(openings)        ;
  const sequence = clauses.map(s => {
    const op = ops.find(k=>openings[k][1].test(s)) ?? 'x';
    return op + (s.length < 5 ? 's' : s.length <= 10 ? 'm' : 'l');
  });
  // One-clause responses rarely agree in exact length and punctuation.
  // Pool their opening move only. Multi-clause rhythms keep all slots.
  if (sequence.every(s=>s[0]==='x')) return;
  if (sequence.length === 1) {
    if (sequence[0] === 'cs' || sequence[0] === 'ds') return;
    return ['pair',move,sequence[0][0] + 'v','p'].join('/');
  }
  return ['pair',move,sequence.join(''),text.endsWith('~')?'w':text.endsWith('!')?'i':'p'].join('/');
}

export function describeShape(key        ) {
  const parsed = /^pair\/(ask|share|news|fun|casual)\/((?:[abcdefghjx][sml]){2,4}|[abcdefghj]v)\/([pwi])$/u.exec(key);
  if (!parsed) return;
  const move = parsed[1]        ;
  const sequence = parsed[2].match(/../gu) ;
  const steps = sequence.map(s=>(s[1] === 'v' ? '一句话' : labels[s[1]                       ]) + openings[s[0]      ][0]);
  return {move, guide: moves[move] + '时，用' + steps.join('，再用') + '，' +
    endings[parsed[3]                        ] + '。只说有依据的内容，不虚构经历，不给人下评语'};
}


//# sourceURL=packages\core\src\expression-shape.ts