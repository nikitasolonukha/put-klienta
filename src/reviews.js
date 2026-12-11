// Разбор отзывов. Основной путь — нейросеть (api/ai.js, mode=reviews) размечает каждый отзыв.
// Запасной путь без ИИ — правила ниже: черновая разметка, рубли по ней не меняются.
import { STAGE_MAX_LEAK } from './data.js';

export const TOPICS = [
  { id: 'wait',     stage: 'first',  name: 'Ожидание и опоздания', stems: ['ожидан', 'ждал', 'ждат', 'очеред', 'задерж', 'опозда', 'перенес', 'перенёс', 'долго'] },
  { id: 'contact',  stage: 'first',  name: 'Дозвониться и записаться', stems: ['дозвон', 'не отвеча', 'не ответил', 'трубк', 'запис', 'перезвон', 'директ', 'ватсап', 'whatsapp'] },
  { id: 'staff',    stage: 'wow',    name: 'Отношение персонала', stems: ['груб', 'хам', 'вежлив', 'приветлив', 'внимател', 'улыб', 'отношен', 'персонал', 'администрат', 'поздорова'] },
  { id: 'master',   stage: 'return', name: 'Мастер и качество работы', stems: ['мастер', 'врач', 'доктор', 'тренер', 'педагог', 'профессионал', 'качеств', 'результат', 'сделал', 'ремонт', 'стрижк', 'вкусн', 'невкусн', 'сырник', 'кофе', 'перепута'] },
  { id: 'price',    stage: 'return', name: 'Цена и навязывание', stems: ['дорог', 'цен', 'стоимост', 'навяз', 'развод', 'переплат', 'прайс', 'доплат', 'счёт', 'счет'] },
  { id: 'clean',    stage: 'wow',    name: 'Чистота и атмосфера', stems: ['чист', 'грязн', 'уют', 'атмосфер', 'интерьер', 'запах', 'музык'] },
  { id: 'return',   stage: 'return', name: 'Возвращаются ли', stems: ['вернус', 'приду ещё', 'приду еще', 'постоянн', 'хожу', 'больше не', 'ни ногой', 'снова', 'не первый раз', 'не последний', 'обслуживаюсь'] },
  { id: 'refer',    stage: 'refer',  name: 'Советуют ли', stems: ['рекоменд', 'совету', 'посовет', 'подруг', 'друз', 'знакомым'] },
  { id: 'complain', stage: 'wow',    name: 'Реакция на проблему', stems: ['жалоб', 'претенз', 'извин', 'компенс', 'исправ', 'переделал', 'вернули деньги', 'проигнор', 'руководств'] },
];

const POS = ['отлич', 'прекрас', 'супер', 'спасиб', 'рекоменд', 'совету', 'любим', 'лучш', 'класс', 'довол', 'нрав', 'вежлив', 'приятн', 'уют', 'чист', 'внимател', 'профессионал', 'вернус', 'восторг', 'идеальн', 'быстр', 'вкусн', 'аккуратн', 'качествен', 'хорош', 'замечател', 'чудесн', 'благодар', 'шикарн', 'бережн', 'честн'];
const NEG = ['ужас', 'плох', 'груб', 'хам', 'разочар', 'отврат', 'кошмар', 'жаль', 'долго', 'грязн', 'дорог', 'навяз', 'обман', 'испорт', 'хуже', 'игнор', 'опозда', 'задерж', 'перенес', 'неприятн', 'невкусн', 'медлен', 'бардак', 'развод', 'больно', 'перепута', 'кинул', 'забыл', 'потерян', 'сломал', 'недовол', 'никогда больше'];
// Фразы, где отрицание на самом деле похвала.
const POS_PHRASES = ['не первый раз', 'не последний', 'ничего лишнего', 'не пожалел', 'нет претензий', 'никаких проблем', 'без навязыв', 'ничего не навязыв', 'не больно', 'не дорого', 'недорого', 'не разочаров', 'нет слов', 'не пожалела', 'ни разу не пожал', 'не подвели', 'не обманули'];
const NEG_PHRASES = ['не советую', 'не рекомендую', 'больше не', 'ни ногой', 'не приду', 'не вернусь', 'не понравил', 'не дозвон', 'не ответил', 'не отвеча', 'не предупред', 'не поздорова'];
const SARCASM = /(ну конечно|ну просто|ничего не скажешь|спасибо за потерянн|«[^»]*(лучш|прекрас|супер)[^»]*»|"[^"]*(лучш|прекрас|супер)[^"]*")/i;

const NAME_LINE = /^[А-ЯЁA-Z][а-яёa-z-]+(\s+[А-ЯЁA-Z][а-яёa-z-]*\.?){0,2}$/;
const SERVICE = /^(подписаться|знаток города|ответ организации|ответ владельца|читать целиком|ещё|показать|полезно|\d+ (январ|феврал|март|апрел|ма|июн|июл|август|сентябр|октябр|ноябр|декабр)\S*( \d{4})?|\d{1,2}\.\d{1,2}\.\d{2,4}|\d+ (отзыв|оценк)\S*)/i;

export function splitReviews(text) {
  const t = (text || '').replace(/\r/g, '').trim();
  if (!t) return [];
  let blocks = t.split(/\n\s*\n+/);
  if (blocks.length < 2) blocks = t.split(/\n/);
  return blocks
    .map(b => {
      const out = [];
      for (const raw of b.split('\n')) {
        const l = raw.trim();
        if (/^(ответ организации|ответ владельца)/i.test(l)) break; // дальше в блоке пишет сама компания
        if (!l || SERVICE.test(l) || NAME_LINE.test(l)) continue;
        out.push(l);
      }
      return out.join(' ').replace(/\s+/g, ' ').trim();
    })
    .filter(s => s.length >= 10);
}

export function tone(text) {
  const s = ' ' + text.toLowerCase().replace(/ё/g, 'е') + ' ';
  let score = 0;
  let rest = s;
  for (const ph of POS_PHRASES) if (rest.includes(ph.replace(/ё/g, 'е'))) { score += 2; rest = rest.split(ph.replace(/ё/g, 'е')).join(' '); }
  for (const ph of NEG_PHRASES) if (rest.includes(ph)) { score -= 2; rest = rest.split(ph).join(' '); }
  const words = rest.match(/[а-яa-z]+/g) || [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let pol = 0;
    if (NEG.some(st => w.startsWith(st))) pol = -1;
    else if (POS.some(st => w.startsWith(st))) pol = 1;
    if (!pol) continue;
    const negated = ['не', 'ни', 'нет', 'без'].includes(words[i - 1]) || ['не', 'ни'].includes(words[i - 2]);
    score += negated ? -pol : pol;
  }
  if (SARCASM.test(text)) score = Math.min(score, 0) - 2;
  return score;
}

function topicsOf(text) {
  const low = text.toLowerCase();
  return TOPICS.filter(t => t.stems.some(st => low.includes(st))).map(t => t.id);
}

// Правила: каждый отзыв целиком получает тон, темы — по упоминаниям.
export function analyzeReviews(text) {
  const reviews = splitReviews(text);
  const marks = reviews.map(r => {
    const tn = tone(r);
    const topics = topicsOf(r);
    return { tone: tn > 0 ? 'pos' : tn < 0 ? 'neg' : 'neutral', pos: tn > 0 ? topics : [], neg: tn < 0 ? topics : [] };
  });
  return aggregate(reviews, marks, 'rules');
}

// marks: [{ tone, pos: [topicId], neg: [topicId] }] — от правил или от нейросети.
export function aggregate(reviews, marks, source) {
  const stats = Object.fromEntries(TOPICS.map(t => [t.id, { pos: 0, neg: 0, quotes: { pos: [], neg: [] } }]));
  let positive = 0, negative = 0;
  marks.forEach((m, i) => {
    if (!m) return;
    if (m.tone === 'pos') positive++;
    if (m.tone === 'neg') negative++;
    const quote = reviews[i].length > 220 ? reviews[i].slice(0, 217).replace(/\s+\S*$/, '') + '…' : reviews[i];
    for (const b of ['pos', 'neg']) for (const id of m[b] || []) {
      if (!stats[id]) continue;
      stats[id][b]++;
      if (stats[id].quotes[b].length < 4) stats[id].quotes[b].push(quote);
    }
  });
  const topics = TOPICS.map(t => ({ ...t, ...stats[t.id] }));
  const praises = topics.filter(t => t.pos > 0).sort((a, b) => b.pos - a.pos).slice(0, 3);
  const complaints = topics.filter(t => t.neg > 0).sort((a, b) => b.neg - a.neg).slice(0, 3);
  // Частые жалобы добавляют этапу потерь: до 30% от максимума этапа, пропорционально доле отзывов с жалобой.
  const stageBoost = {};
  for (const c of complaints) {
    const share = reviews.length ? c.neg / reviews.length : 0;
    const max = STAGE_MAX_LEAK[c.stage];
    stageBoost[c.stage] = Math.min(max * 0.3, (stageBoost[c.stage] || 0) + share * max * 0.5);
  }
  return { count: reviews.length, positive, negative, praises, complaints, topics, stageBoost, source };
}
