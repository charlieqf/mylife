const mbtiFacts = {
  INTJ: '独立、爱规划，想把事情想到底。', INTP: '爱拆道理，好奇心重，常在脑子里开新坑。',
  ENTJ: '果断、目标感强，受不了低效。', ENTP: '脑子快、爱抬杠，喜欢新点子。',
  INFJ: '理想主义、敏感，替别人想得多。', INFP: '重感受、有自己的坚持，内心戏丰富。',
  ENFJ: '热心、会照顾人，容易把别人的事扛到自己身上。', ENFP: '热情、点子多，三分钟热度也多。',
  ISTJ: '靠谱、守规矩，说到做到。', ISFJ: '细心、念旧，习惯默默付出。',
  ESTJ: '讲效率、讲秩序，喜欢把事情管起来。', ESFJ: '合群、在意关系，怕冷场。',
  ISTP: '冷静、动手能力强，不爱多说。', ISFP: '随性、审美好，活在当下。',
  ESTP: '行动派，喜欢刺激，先做再说。', ESFP: '外向、享受当下，是人群里的气氛组。'
};
const bloodFacts = {
  A: '细心、守规矩，心里有事不爱说。', B: '随性、自我，想到就做。',
  O: '直爽、有主见，护短。', AB: '理性又多变，常让人看不透。'
};
const monthSigns = ['摩羯', '水瓶', '双鱼', '白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手'];
const boundaries = [20, 19, 21, 20, 21, 22, 23, 23, 23, 24, 23, 22];
const zodiacGroups = {
  火: { signs: ['白羊', '狮子', '射手'], keyword: '直接', text: '火象：直接、有冲劲，憋不住话。' },
  土: { signs: ['金牛', '处女', '摩羯'], keyword: '稳', text: '土象：务实、稳，习惯先把退路想好。' },
  风: { signs: ['双子', '天秤', '水瓶'], keyword: '好奇', text: '风象：好奇、爱想，脑子比脚快。' },
  水: { signs: ['巨蟹', '天蝎', '双鱼'], keyword: '敏感', text: '水象：敏感、念旧，情绪来得深也去得慢。' }
};
const animals = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const types = Object.keys(mbtiFacts);
const slots = ['上午', '下午', '晚上', '夜里'];
const bloodTypes = ['A', 'B', 'O', 'AB'];

function birthOf(profile) {
  const { date, time = '', slot = '', city = '' } = profile;
  return date ? { date, time, slot: time ? '' : slot, city } : null;
}

function facts(profile, chart) {
  const [year, month, day] = (profile.date || '').split('-').map(Number);
  const sign = month && day ? monthSigns[(month - 1 + Number(day >= boundaries[month - 1])) % 12] : '';
  const group = Object.values(zodiacGroups).find(item => item.signs.includes(sign));
  const mbti = types.includes(profile.mbti) ? profile.mbti : '';
  const blood = bloodTypes.includes(profile.blood) ? profile.blood : '';
  const birthYear = year && (month < 2 || (month === 2 && day < 4)) ? year - 1 : year;
  const animal = chart?.animal || (birthYear ? animals[((birthYear - 1900) % 12 + 12) % 12] : '');
  const keywords = mbti ? [
    mbti[0] === 'I' ? '先想后说' : '边说边想',
    mbti[2] === 'T' ? '讲道理' : '重感受',
    mbti[3] === 'J' ? '要确定' : '留余地'
  ] : [];
  if (group) keywords.push(group.keyword);
  const items = [
    { key: 'sign', label: sign ? '星座 · ' + sign + '座' : '星座', text: group?.text || '填写生日后可以查看。', miss: !sign },
    { key: 'mbti', label: mbti ? 'MBTI · ' + mbti : 'MBTI', text: mbtiFacts[mbti] || '填写 MBTI 后可以查看。', miss: !mbti },
    { key: 'blood', label: blood ? '血型 · ' + blood + ' 型' : '血型', text: blood ? bloodFacts[blood] + ' 血型性格的说法仅供参考。' : '未填写血型。', miss: !blood }
  ];
  const hasTime = Boolean(profile.time || profile.slot);
  const chartFields = [
    { key: 'astro', label: '占星 · 上升与月亮', ready: year && hasTime && profile.city, needs: '需要生日、出生时间和出生城市。' },
    { key: 'ziwei', label: '紫微斗数 · 命宫', ready: year && hasTime, needs: '需要生日和出生时间。' },
    { key: 'bazi', label: '八字 · 日主与五行', ready: year, needs: '需要生日，补全出生时间可查看更多。' }
  ];
  for (const {key, label, ready, needs} of chartFields) {
    const item = chart?.items?.[key];
    items.push(item ? { ...item, key } : {
      key,
      label: key === 'bazi' && animal ? label + ' · 生肖' + animal : label,
      text: ready ? '连接排盘服务后可查看结果。' : needs,
      miss: true
    });
  }
  return { sign, mbti, blood, animal, keywords, items };
}

function context(profile) {
  const blocked = profile.feedback || {};
  const basic = facts(profile);
  const accepted = basic.items.filter(item => !item.miss && blocked[item.key] !== -1);
  const birth = birthOf(profile);
  return {
    nick: profile.nick,
    profile: accepted.map(item => item.label + '：' + item.text).join('\n'),
    notme: basic.items.filter(item => blocked[item.key] === -1).map(item => item.label)
      .concat(blocked.mix === -1 ? ['综合画像'] : [], blocked.heard === -1 ? ['从你说过的话看'] : []).join('、'),
    birth
  };
}

module.exports = { birthOf, bloodTypes, context, facts, slots, types };
