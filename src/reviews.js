// Разбор отзывов без ИИ: делим текст на отзывы, ищем темы по основам слов,
// определяем тон фразы по маркерам похвалы и жалобы. ИИ-режим уточняет, но не обязателен.

export const TOPICS = [
  { id: 'wait',     stage: 'first',  name: 'Ожидание и опоздания', stems: ['ожидан', 'ждал', 'ждат', 'очеред', 'задерж', 'опозда', 'долго ', 'час ждал', 'перенес'] },
  { id: 'contact',  stage: 'first',  name: 'Дозвониться и записаться', stems: ['дозвон', 'не отвеча', 'не ответил', 'трубк', 'запис', 'администрат', 'перезвон'] },
  { id: 'staff',    stage: 'wow',    name: 'Отношение персонала', stems: ['грубо', 'груб', 'хам', 'вежлив', 'приветлив', 'внимател', 'улыб', 'добр', 'отношен', 'персонал'] },
  { id: 'master',   stage: 'more',   name: 'Мастер и качество работы', stems: ['мастер', 'врач', 'тренер', 'профессионал', 'качеств', 'результат', 'руки', 'сделал', 'работ'] },
  { id: 'price',    stage: 'more',   name: 'Цена и навязывание', stems: ['дорог', 'цен', 'стоимост', 'навяз', 'развод', 'переплат', 'прайс', 'доплат'] },
  { id: 'clean',    stage: 'wow',    name: 'Чистота и атмосфера', stems: ['чист', 'грязн', 'уют', 'атмосфер', 'интерьер', 'запах', 'музык', 'красив'] },
  { id: 'return',   stage: 'return', name: 'Возвращаются ли', stems: ['вернус', 'приду ещё', 'приду еще', 'постоянн', 'хожу', 'больше не', 'ни ногой', 'снова', 'не первый раз'] },
  { id: 'refer',    stage: 'refer',  name: 'Советуют ли', stems: ['рекоменд', 'совету', 'посовет', 'подруг', 'друз', 'не советую'] },
  { id: 'complain', stage: 'wow',    name: 'Реакция на проблему', stems: ['жалоб', 'претенз', 'извин', 'компенс', 'исправ', 'переделал', 'вернули деньги', 'проигнор', 'руководств'] },
];

const NEG = ['не ', 'нет ', 'ужас', 'плох', 'груб', 'хам', 'никогда', 'разочар', 'отврат', 'кошмар', 'жаль', 'долго', 'грязн', 'дорого', 'навяз', 'не советую', 'больше не', 'ни ногой', 'обман', 'испорт', 'хуже', 'проигнор', 'минус'];
const POS = ['отлич', 'прекрас', 'супер', 'спасибо', 'рекоменд', 'советую', 'любим', 'лучш', 'класс', 'довол', 'нрав', 'вежлив', 'приятн', 'уют', 'чист', 'внимател', 'профессионал', 'вернусь', 'восторг', 'идеальн', 'плюс'];

export function splitReviews(text) {
  const t = (text || '').replace(/\r/g, '').trim();
  if (!t) return [];
  let blocks = t.split(/\n\s*\n+/);
  if (blocks.length < 2) blocks = t.split(/\n/);
  // Внутри блока отбрасываем служебные строки со страницы карт: имя, дату, «Знаток города», «Подписаться».
  const service = /^(подписаться|знаток города|ответ организации|читать целиком|ещё|показать|полезно|\d+ (января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)( \d{4})?|\d{1,2}\.\d{1,2}\.\d{2,4})/i;
  return blocks
    .map(b => b.split('\n').map(l => l.trim()).filter(l => l && !service.test(l) && !(l.length < 30 && l.split(/\s+/).length <= 3)).join(' '))
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => s.length >= 25);
}

function tone(sentence) {
  const s = ' ' + sentence.toLowerCase() + ' ';
  let score = 0;
  for (const w of POS) if (s.includes(w)) score += 1;
  for (const w of NEG) if (s.includes(w)) score -= 1;
  // «не советую», «больше не приду» сильнее одиночного «не».
  if (/не совет|больше не|ни ногой|не рекоменд/.test(s)) score -= 2;
  return score;
}

export function analyzeReviews(text) {
  const reviews = splitReviews(text);
  const stats = Object.fromEntries(TOPICS.map(t => [t.id, { pos: 0, neg: 0, quotes: { pos: [], neg: [] } }]));
  let positive = 0, negative = 0;
  for (const r of reviews) {
    const total = tone(r);
    if (total > 0) positive++; else if (total < 0) negative++;
    const sentences = r.split(/(?<=[.!?])\s+/);
    for (const sent of sentences) {
      const low = sent.toLowerCase();
      const tn = tone(sent);
      for (const t of TOPICS) {
        if (!t.stems.some(st => low.includes(st))) continue;
        const bucket = tn < 0 ? 'neg' : tn > 0 ? 'pos' : null;
        if (!bucket) continue;
        stats[t.id][bucket]++;
        const q = stats[t.id].quotes[bucket];
        if (q.length < 2 && sent.length <= 220) q.push(sent.trim());
      }
    }
  }
  const topics = TOPICS.map(t => ({ ...t, ...stats[t.id] }));
  const praises = topics.filter(t => t.pos > 0).sort((a, b) => b.pos - a.pos).slice(0, 3);
  const complaints = topics.filter(t => t.neg > 0).sort((a, b) => b.neg - a.neg).slice(0, 3);
  // Жалобы на этапе усиливают оценку потерь этапа: до +4 п.п. при частых жалобах.
  const stageBoost = {};
  for (const c of complaints) {
    const share = reviews.length ? c.neg / reviews.length : 0;
    stageBoost[c.stage] = Math.min(0.04, (stageBoost[c.stage] || 0) + share * 0.1);
  }
  return { count: reviews.length, positive, negative, praises, complaints, stageBoost };
}
