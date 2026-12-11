// Приоритеты отчёта: что делать первым, вторым и третьим. Чистые функции, одинаково работают в браузере и в тестах.
//
// Для ниш с картой ожиданий (src/expectations.js) каждый приоритет — это ожидание клиентов этой ниши:
// «чего ждут клиенты → что видно по ответам и отзывам → что сделать → как измерить через неделю».
//
// Правило порядка прозрачное, без числовых весов (их нечем обосновать):
//   1. Сначала ожидания, где по ответам или отзывам виден разрыв. «Не знаю» — не разрыв: такое ожидание
//      становится измерением и идёт после всех разрывов.
//   2. Среди разрывов — что для клиентов этой ниши важнее по исследованиям: «высокая», потом «средняя» важность.
//   3. При равной важности — где разрыв больше (большой, потом частичный).
//   4. При равенстве — где данные надёжнее: отзывы подтверждают ответ; доказательство — наблюдаемое поведение,
//      потом опрос, потом практика одной компании.
//   5. При полном равенстве — что раньше на пути клиента.
// Для ниш без карты — общая самопроверка: порядок только по величине разрыва в ответах, без отраслевого рейтинга.
//
// Никаких рублей и процентов здесь нет: приоритет не зависит от цифр, которые владелец мог не знать.
import { STAGES, QUESTIONS, NICHES, questionFor, questionsFor } from './data.js';
import { NICHE_MAPS, GENERAL_EXPECT } from './expectations.js';
import { forQuestion, byId, fitFor } from './knowledge.js';
import { FIXES, fill } from './fixes.js';

export const KIND_LABEL = {
  behavior: 'наблюдаемое поведение',
  survey: 'опрос клиентов',
  company: 'данные одной компании',
  mechanism: 'механизм, давнее исследование',
  other_industry: 'другая отрасль, только контекст',
};
const KIND_RANK = { behavior: 0, survey: 1, company: 2, mechanism: 3, other_industry: 4 };
const IMP_RANK = { high: 0, medium: 1, hypothesis: 2 };

// Подтверждено ли ожидание данными именно этой ниши: есть доказательство из ниши (in_niche не false)
// типа «поведение» или «опрос». Иначе это гипотеза — она идёт после подтверждённых и так и подписана.
// Карта может сама понизить ожидание до гипотезы (support: 'hypothesis'), но не повысить без доказательств.
export function supportOf(e) {
  if (e.support === 'hypothesis') return 'hypothesis';
  return (e.evidence || []).some(ev => ev.in_niche !== false && ['behavior', 'survey'].includes(ev.kind)) ? 'data' : 'hypothesis';
}

// Сколько подтверждённых ожиданий нужно, чтобы показывать отраслевую карту, а не общую самопроверку.
export const MIN_CONFIRMED = 3;

export const RULE_TEXT = [
  'Сначала то, где по вашим ответам или отзывам виден разрыв.',
  'Среди них — что для клиентов вашей ниши важнее по исследованиям (высокая или средняя важность, без точных весов).',
  'При равной важности — где разрыв больше.',
  'При равенстве — где данные надёжнее: отзывы подтверждают ответ, а доказательство — поведение клиентов, а не опрос.',
  'При полном равенстве — что раньше на пути клиента, то есть раньше в анкете: сначала то, что мешает прийти, потом то, что мешает вернуться.',
  'Гипотезы — ожидания без прямых данных по вашей нише — стоят после подтверждённых, с пометкой «гипотеза».',
  '«Не знаю» не штрафуется: такой пункт становится измерением и стоит после явных разрывов.',
];
export const GENERAL_RULE_TEXT = [
  'Для этой сферы у нас нет отраслевой карты ожиданий, поэтому отраслевого рейтинга нет.',
  'Порядок — только по величине разрыва в ваших ответах и жалобам в отзывах, при равенстве — по пути клиента.',
  '«Не знаю» не штрафуется: такой пункт становится измерением.',
];

export function hasMap(nicheId) {
  const m = NICHE_MAPS[nicheId];
  return !!m && m.expectations.filter(e => supportOf(e) === 'data').length >= MIN_CONFIRMED;
}

// Разрыв по ответу: 0 — нет, 1 — частичный, 2 — большой, null — ответа нет или «не знаю».
// По умолчанию из порядка вариантов: лучший — 0, худший — 2, между ними — 1. Карта ниши может уточнить.
function defaultGaps(q) {
  const leaks = q.options.filter(o => !o.unknown).map(o => o.leak ?? 0);
  const max = Math.max(...leaks);
  return q.options.map((o, i) => (o.unknown ? null : o.gap ?? (i === 0 || (o.leak ?? 0) === 0 ? 0 : (o.leak ?? 0) >= max ? 2 : 1)));
}

function readAnswer(q, answers, override) {
  const idx = answers?.[q.id];
  const opt = idx !== undefined && idx >= 0 ? q.options[idx] : undefined;
  if (!opt || opt.unknown) return { q, known: false, label: 'не знаю', gap: null };
  const gaps = override || defaultGaps(q);
  return { q, known: true, label: opt.label, gap: gaps[idx] ?? 0 };
}

// Сигнал из отзывов: сколько РАЗНЫХ отзывов жалуются хотя бы на одну тему ожидания.
// Отзыв с несколькими темами одного ожидания считается один раз.
function reviewSignal(rv, topics = []) {
  if (!rv?.count || !topics.length) return null;
  const hit = (rv.items || []).filter(it => it.neg.some(id => topics.includes(id)));
  const names = (rv.topics || []).filter(t => topics.includes(t.id) && hit.some(it => it.neg.includes(t.id))).map(t => t.name);
  const q = hit[0]?.text || null;
  const quote = q && q.length > 220 ? q.slice(0, 217).replace(/\s+\S*$/, '') + '…' : q;
  return { neg: hit.length, count: rv.count, names, quote };
}

// Жалобы в отзывах считаем подтверждением разрыва, если их хотя бы две или это не меньше 10% отзывов.
const reviewsConfirm = s => !!s && s.neg > 0 && (s.neg >= 2 || s.neg / s.count >= 0.1);

function bestEvidenceRank(evidence = []) {
  return Math.min(...evidence.map(e => KIND_RANK[e.kind] ?? 9), 9);
}

function compare(a, b) {
  return (a.status === 'gap' ? 0 : 1) - (b.status === 'gap' ? 0 : 1)
    || (IMP_RANK[a.importance] ?? 2) - (IMP_RANK[b.importance] ?? 2)
    || (b.gap ?? 0) - (a.gap ?? 0)
    || (b.reviewsConfirm ? 1 : 0) - (a.reviewsConfirm ? 1 : 0)
    || a.evidenceRank - b.evidenceRank
    || a.order - b.order;
}

// Ожидания ниши с картой.
function nicheItems(nicheId, answers, rv) {
  const list = questionsFor(nicheId);
  const qs = Object.fromEntries(list.map(q => [q.id, q]));
  // Позиция вопроса в анкете: анкета идёт по пути клиента, этап за этапом, поэтому это и есть порядок пути.
  const pos = id => list.findIndex(q => q.id === id);
  return NICHE_MAPS[nicheId].expectations.map(e => {
    // Последняя ступень правила — порядок пути клиента: чей первый вопрос раньше в анкете, тот выше.
    const order = Math.min(...e.questions.filter(id => qs[id]).map(pos));
    const read = e.questions.filter(id => qs[id]).map(id => readAnswer(qs[id], answers, e.gaps?.[id]));
    const known = read.filter(r => r.known);
    const sig = reviewSignal(rv, e.reviewTopics);
    const confirm = reviewsConfirm(sig);
    let gap = known.length ? Math.max(...known.map(r => r.gap)) : null;
    let gapFrom = gap ? 'answers' : null;
    // Отзывы — данные о самом бизнесе: жалобы поднимают разрыв до частичного, даже если ответ «всё хорошо» или «не знаю».
    if (confirm && !gap) { gap = 1; gapFrom = 'reviews'; }
    const status = gap ? 'gap' : known.length === read.length && read.length ? 'ok' : 'measure';
    const support = supportOf(e);
    return {
      id: e.id, order, mode: 'niche', title: e.title, client_view: e.client_view, support,
      importance: support === 'data' ? e.importance : 'hypothesis', importance_basis: e.importance_basis,
      status, gap: gap || 0, gapFrom, reviewsConfirm: confirm, reviews: sig,
      seen: read.map(r => ({ question: r.q.text, answer: r.label, gap: r.gap, qid: r.q.id })),
      unknown: read.filter(r => !r.known).map(r => r.q.text),
      problem: e.problem,
      action: status === 'measure' ? e.measure : e.action,
      text: status === 'measure' ? '' : e.text || '',
      metric: status === 'measure' ? e.measure_metric || e.metric : e.metric,
      evidence: e.evidence, evidenceRank: bestEvidenceRank(e.evidence), context_note: e.context_note || '',
      context: (e.context || []).map(id => byId(id)).filter(Boolean).map(k => ({ ...k, ...fitFor(k, nicheId) })),
      questions: e.questions,
    };
  });
}

// Общая самопроверка: по одному пункту на вопрос анкеты.
function generalItems(nicheId, answers, rv) {
  return QUESTIONS.map((base, order) => {
    const q = questionFor(base, nicheId);
    const g = GENERAL_EXPECT[q.id] || {};
    const r = readAnswer(q, answers);
    const sig = reviewSignal(rv, g.reviewTopics);
    const confirm = reviewsConfirm(sig);
    let gap = r.known ? r.gap : null;
    let gapFrom = gap ? 'answers' : null;
    if (confirm && !gap) { gap = 1; gapFrom = 'reviews'; }
    const status = gap ? 'gap' : r.known ? 'ok' : 'measure';
    const stageFix = (FIXES[q.stage] || []).find(f => f.id === q.id);
    const niche = NICHES.find(n => n.id === nicheId) || NICHES[NICHES.length - 1];
    const f = stageFix ? fill(stageFix, niche) : null;
    return {
      id: q.id, order, mode: 'general', title: g.title || q.text, client_view: g.client_view || '', support: null,
      importance: null, importance_basis: '',
      status, gap: gap || 0, gapFrom, reviewsConfirm: confirm, reviews: sig,
      seen: [{ question: q.text, answer: r.label, gap: r.gap, qid: q.id }],
      unknown: r.known ? [] : [q.text],
      problem: '',
      action: status === 'measure' ? g.measure : f ? `${f.title}. ${f.steps.join(' ')}` : '',
      text: status === 'measure' ? '' : f?.text || '',
      metric: status === 'measure' ? g.measure_metric || f?.metric : f?.metric,
      evidence: [], evidenceRank: 9,
      context: forQuestion(q.id, 1, nicheId),
      questions: [q.id],
      stage: q.stage,
    };
  });
}

// Главная функция. input: { niche, answers, reviews } — reviews: результат разбора отзывов или null.
export function prioritize({ niche = 'other', answers = {}, reviews = null } = {}) {
  const mode = hasMap(niche) ? 'niche' : 'general';
  const items = mode === 'niche' ? nicheItems(niche, answers, reviews) : generalItems(niche, answers, reviews);
  const sorted = items.filter(i => i.status !== 'ok' && i.action).sort(compare);
  const priorities = sorted.slice(0, 3);
  return {
    mode,
    rule: mode === 'niche' ? RULE_TEXT : GENERAL_RULE_TEXT,
    priorities,
    tomorrow: priorities[0] || null,
    ok: items.filter(i => i.status === 'ok'),
    all: items,
    stageOf: id => STAGES.find(s => s.id === id)?.name || '',
  };
}
