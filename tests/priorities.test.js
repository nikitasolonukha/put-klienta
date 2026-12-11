import test from 'node:test';
import assert from 'node:assert/strict';
import { prioritize, hasMap, KIND_LABEL } from '../src/priorities.js';
import { NICHE_MAPS } from '../src/expectations.js';
import { questionsFor } from '../src/data.js';
import { diagnose } from '../src/score.js';
import { forQuestion } from '../src/knowledge.js';
import { guardAnswer } from '../lib/aiGuard.js';

// Худший вариант на каждый вопрос ниши (без «не знаю»).
function worst(niche) {
  return Object.fromEntries(questionsFor(niche).map(q => {
    const known = q.options.map((o, i) => [o, i]).filter(([o]) => !o.unknown);
    return [q.id, known[known.length - 1][1]];
  }));
}
function best(niche) {
  return Object.fromEntries(questionsFor(niche).map(q => [q.id, 0]));
}

test('карта ожиданий: у каждого ожидания вопросы, действие, метрика, измерение и проверяемые доказательства', () => {
  for (const niche of ['beauty', 'food', 'auto']) {
    const map = NICHE_MAPS[niche];
    assert.ok(map, niche);
    assert.ok(map.expectations.length >= 3 && map.expectations.length <= 5, `${niche}: 3–5 ожиданий`);
    const qids = new Set(questionsFor(niche).map(q => q.id));
    let ru = 0;
    for (const e of map.expectations) {
      assert.ok(['high', 'medium'].includes(e.importance), e.id);
      assert.ok(e.importance_basis.length > 40, `${e.id}: обоснование важности`);
      for (const q of e.questions) assert.ok(qids.has(q), `${e.id}: вопрос ${q} есть в анкете ниши`);
      for (const f of ['title', 'client_view', 'problem', 'action', 'metric', 'measure']) assert.ok(e[f], `${e.id}: ${f}`);
      assert.ok(e.evidence.length >= 1, e.id);
      for (const ev of e.evidence) {
        assert.match(ev.url, /^https:\/\//, ev.id);
        assert.ok(KIND_LABEL[ev.kind], `${ev.id}: тип данных`);
        for (const f of ['country', 'sample', 'period', 'measured', 'transfer']) assert.ok(ev[f], `${ev.id}: ${f}`);
        assert.ok(ev.year >= 2003, ev.id);
      }
      assert.ok(e.evidence.some(ev => ['behavior', 'survey'].includes(ev.kind)), `${e.id}: есть поведение или опрос по нише`);
      // Свежесть: у каждого ожидания есть источник 2025–2026.
      assert.ok(e.evidence.some(ev => ev.year >= 2025), `${e.id}: есть источник 2025–2026`);
      if (e.evidence.some(ev => /Россия/.test(ev.country))) ru++;
    }
    assert.ok(ru >= 2, `${niche}: минимум 2 ожидания с российским подтверждением`);
  }
});

test('регрессия: стоматология не становится основным доказательством для кафе', () => {
  const r = prioritize({ niche: 'food', answers: worst('food') });
  for (const p of r.all) {
    for (const ev of p.evidence) assert.ok(!/стоматолог|dentist/i.test(`${ev.id} ${ev.title} ${ev.measured}`), `${p.id}: ${ev.id}`);
    for (const k of p.context) if (/dentist|colonoscopy/.test(k.id)) assert.equal(k.fit, 'context', `${k.id} — только контекст`);
  }
  // И в навигации по этапам запись из стоматологии для кафе помечена как чужая отрасль и не идёт первой.
  const cards = forQuestion('after', 3, 'food');
  assert.notEqual(cards[0].id, 'dentist_reminder_postcard');
  assert.equal(cards.find(k => k.id === 'dentist_reminder_postcard')?.fit, 'context');
  // А для клиники та же запись — своя отрасль.
  assert.equal(forQuestion('after', 3, 'clinic').find(k => k.id === 'dentist_reminder_postcard')?.fit, 'niche');
});

test('регрессия: приоритет меняется, когда меняются релевантные ответы', () => {
  const a = worst('food');
  const first = prioritize({ niche: 'food', answers: a }).tomorrow.id;
  const exp = NICHE_MAPS.food.expectations.find(e => e.id === first);
  const fixed = { ...a, ...Object.fromEntries(exp.questions.map(q => [q, 0])) };
  const next = prioritize({ niche: 'food', answers: fixed }).tomorrow.id;
  assert.notEqual(next, first, 'закрыли разрыв — первым становится другое');
  // Ответ на нерелевантный вопрос приоритет не двигает.
  const other = { ...a, signature: 0 };
  assert.equal(prioritize({ niche: 'food', answers: other }).tomorrow.id, first);
});

test('регрессия: кафе и салон с одинаково слабыми ответами получают разные советы', () => {
  const salon = prioritize({ niche: 'beauty', answers: worst('beauty') });
  const cafe = prioritize({ niche: 'food', answers: worst('food') });
  assert.notEqual(salon.tomorrow.id, cafe.tomorrow.id);
  assert.notEqual(salon.tomorrow.action, cafe.tomorrow.action);
  const s = new Set(salon.priorities.map(p => p.action));
  assert.ok(cafe.priorities.every(p => !s.has(p.action)), 'ни один совет не повторяется');
  // Разница обоснована: у каждого приоритета свои доказательства ниши.
  for (const p of [...salon.priorities, ...cafe.priorities]) assert.ok(p.evidence.length, p.id);
});

test('регрессия: «не знаю» не создаёт сумму и не штрафует, а превращается в измерение', () => {
  const d = diagnose({ niche: 'food', visits: 2000, newClients: 300, check: 500, answers: {} });
  for (const s of d.stages) assert.equal(s.scenario, null, `${s.id}: без ответа нет рублей`);
  assert.equal(d.index, null);
  assert.equal(d.main, null, '«не знаю» не назначает главный этап');
  const pr = d.priorities;
  assert.ok(pr.priorities.length && pr.priorities.every(p => p.status === 'measure'));
  for (const p of pr.priorities) {
    assert.equal(p.gap, 0);
    assert.equal(p.text, '', 'без готового текста «исправления»');
    assert.doesNotMatch(`${p.action} ${p.metric}`, /₽|руб|%/);
  }
});

test('порядок: разрывы раньше измерений, высокая важность раньше средней, больший разрыв раньше', () => {
  const a = best('beauty');
  a.complaint = 2; a.ask = 2;            // medium: problem_gets_fixed, большой разрыв
  a.master_card = 1;                     // high: my_master_same_result, частичный
  delete a.price_upfront;                // high, но «не знаю» → измерение
  const r = prioritize({ niche: 'beauty', answers: a });
  assert.deepEqual(r.priorities.map(p => p.id), ['my_master_same_result', 'problem_gets_fixed', 'fair_price_no_pushing']);
  assert.deepEqual(r.priorities.map(p => p.status), ['gap', 'gap', 'measure']);
  assert.ok(r.priorities.length <= 3);
});

test('отзывы — данные о бизнесе: жалобы поднимают разрыв, даже если по ответам всё хорошо', () => {
  const a = best('food');
  const quiet = prioritize({ niche: 'food', answers: a });
  assert.equal(quiet.priorities.filter(p => p.status === 'gap').length, 0);
  const rv = { count: 10, topics: [{ id: 'wait', name: 'Ожидание и опоздания', neg: 3, quotes: { neg: ['ждали кофе 20 минут'] } }] };
  const loud = prioritize({ niche: 'food', answers: a, reviews: rv });
  assert.equal(loud.tomorrow.id, 'fast_service');
  assert.equal(loud.tomorrow.gapFrom, 'reviews');
});

test('ниши без карты: общая самопроверка без отраслевого рейтинга', () => {
  for (const n of ['clinic', 'fitness', 'kids', 'other']) {
    assert.equal(hasMap(n), false);
    const r = prioritize({ niche: n, answers: worst(n) });
    assert.equal(r.mode, 'general');
    assert.ok(r.priorities.every(p => p.importance === null && p.evidence.length === 0), 'без важности и отраслевых доказательств');
    assert.ok(r.rule.some(t => t.includes('нет отраслевой карты')));
  }
});

test('ИИ не определяет приоритет и не добавляет цифры', () => {
  const input = 'Приоритеты: [fast_service] Заказ быстро. Ответ: больше 10 минут';
  const g = guardAnswer({
    facts: [
      { text: 'Гость ждёт больше 10 минут', ref: 'peak_wait' },
      { text: 'Из-за этого уходит 3 гостя из 7', ref: 'peak_wait' },
    ],
    explain: [
      { priority: 'fast_service', text: 'Очередь в час пик — то, что гости замечают первым.' },
      { priority: 'new_idea', text: 'Сделайте сначала ремонт.' },
      { priority: 'fast_service', text: 'Это даст 40 гостей в неделю.' },
    ],
    first_step: 'Наймите второго бариста',
  }, { answerIds: ['peak_wait'], priorityIds: ['fast_service'], inputText: input });
  assert.deepEqual(g.facts.map(f => f.text), ['Гость ждёт больше 10 минут']);
  assert.deepEqual(g.explain, [{ priority: 'fast_service', text: 'Очередь в час пик — то, что гости замечают первым.' }]);
  assert.equal(g.first_step, undefined);
});

test('кафе: пояснение к вопросу «после первого визита» не опирается на стоматологию', async () => {
  const q = questionsFor('food').find(x => x.id === 'after');
  assert.doesNotMatch(`${q.why} ${q.basis} ${q.sources.join(' ')}`, /стоматолог|altmann/i);
  assert.match(questionsFor('beauty').find(x => x.id === 'after').why, /стоматолог/, 'у салона пояснение прежнее, с пометкой о другой отрасли в basis');
});
