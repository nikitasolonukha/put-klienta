import test from 'node:test';
import assert from 'node:assert/strict';
import { prioritize, hasMap, supportOf, MIN_CONFIRMED, KIND_LABEL, keyEvidence, whyFirst } from '../src/priorities.js';
import { NICHE_MAPS } from '../src/expectations.js';
import { questionsFor, NICHES } from '../src/data.js';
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
  for (const niche of Object.keys(NICHE_MAPS)) {
    const map = NICHE_MAPS[niche];
    assert.ok(map, niche);
    assert.ok(map.expectations.length >= 3 && map.expectations.length <= 5, `${niche}: 3–5 ожиданий`);
    const qids = new Set(questionsFor(niche).map(q => q.id));
    let ru = 0, fresh = 0;
    for (const e of map.expectations) {
      assert.ok(['high', 'medium'].includes(e.importance), e.id);
      assert.ok(e.importance_basis.length > 40, `${e.id}: обоснование важности`);
      for (const q of e.questions) assert.ok(qids.has(q), `${e.id}: вопрос ${q} есть в анкете ниши`);
      for (const f of ['title', 'client_view', 'problem', 'action', 'metric', 'measure']) assert.ok(e[f], `${e.id}: ${f}`);
      // Гипотеза может быть без доказательств, но тогда это видно в отчёте.
      if (supportOf(e) === 'hypothesis') continue;
      assert.ok(e.evidence.length >= 1, e.id);
      for (const ev of e.evidence) {
        assert.match(ev.url, /^https:\/\//, ev.id);
        assert.ok(KIND_LABEL[ev.kind], `${ev.id}: тип данных`);
        for (const f of ['country', 'sample', 'period', 'measured', 'transfer']) assert.ok(ev[f], `${ev.id}: ${f}`);
        assert.ok(ev.year >= 2003, ev.id);
      }
      assert.ok(e.evidence.some(ev => ev.in_niche !== false && ['behavior', 'survey'].includes(ev.kind)), `${e.id}: есть поведение или опрос именно по нише`);
      // Свежесть: у каждого подтверждённого ожидания источник не старше 2024, у большинства — 2025–2026.
      assert.ok(e.evidence.some(ev => ev.year >= 2024), `${e.id}: есть источник 2024–2026`);
      if (e.evidence.some(ev => ev.year >= 2025)) fresh++;
      if (e.evidence.some(ev => /Россия/.test(ev.country))) ru++;
    }
    assert.ok(ru >= 2, `${niche}: минимум 2 ожидания с российским подтверждением`);
    assert.ok(fresh >= 3, `${niche}: минимум 3 ожидания с источником 2025–2026`);
    assert.ok(hasMap(niche), `${niche}: не меньше ${MIN_CONFIRMED} подтверждённых ожиданий`);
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
  assert.equal(forQuestion('after', 3, 'dental').find(k => k.id === 'dentist_reminder_postcard')?.fit, 'niche');
  // После разделения ниш стоматологическое исследование — только контекст для косметологии и медклиники.
  for (const n of ['cosmetology', 'clinic']) {
    const k = forQuestion('after', 10, n).find(x => x.id === 'dentist_reminder_postcard');
    if (k) assert.equal(k.fit, 'context', n);
  }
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
  const rv = { count: 10, topics: [{ id: 'wait', name: 'Ожидание и опоздания', neg: 3 }], items: [{ neg: ['wait'], text: 'ждали кофе 20 минут' }, { neg: ['wait'], text: 'очередь' }, { neg: ['wait'], text: 'долго' }] };
  const loud = prioritize({ niche: 'food', answers: a, reviews: rv });
  assert.equal(loud.tomorrow.id, 'fast_service');
  assert.equal(loud.tomorrow.gapFrom, 'reviews');
});

test('ниши без карты: общая самопроверка без отраслевого рейтинга', () => {
  const without = NICHES.map(n => n.id).filter(id => !NICHE_MAPS[id]);
  assert.ok(without.includes('other'));
  for (const n of without) {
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

test('регрессия: отзыв с несколькими темами одного ожидания считается один раз', async () => {
  const { aggregate } = await import('../src/reviews.js');
  const texts = Array.from({ length: 20 }, (_, i) => `отзыв ${i}`);
  const marks = texts.map(() => ({ tone: 'pos', pos: ['master'], neg: [] }));
  // Один недовольный клиент жалуется и на ожидание, и на запись: обе темы относятся к одному ожиданию салона.
  marks[0] = { tone: 'neg', pos: [], neg: ['wait', 'contact'] };
  const rv = aggregate(texts, marks, 'ai');
  const r = prioritize({ niche: 'beauty', answers: best('beauty'), reviews: rv });
  const p = r.all.find(x => x.id === 'easy_find_and_book');
  assert.equal(p.reviews.neg, 1, 'одна жалоба, а не две');
  assert.equal(p.reviewsConfirm, false, 'одна жалоба из 20 не подтверждает разрыв');
  assert.equal(p.status, 'ok');
  // Два разных отзыва — уже подтверждение.
  marks[1] = { tone: 'neg', pos: [], neg: ['contact'] };
  const r2 = prioritize({ niche: 'beauty', answers: best('beauty'), reviews: aggregate(texts, marks, 'ai') });
  assert.equal(r2.all.find(x => x.id === 'easy_find_and_book').reviews.neg, 2);
  assert.equal(r2.all.find(x => x.id === 'easy_find_and_book').status, 'gap');
});

test('карта, где подтверждено меньше трёх ожиданий, показывается как общая самопроверка', () => {
  const saved = NICHE_MAPS.kids;
  try {
    NICHE_MAPS.kids = { expectations: saved.expectations.map((e, i) => i < 3 ? { ...e, support: 'hypothesis' } : e) };
    assert.equal(hasMap('kids'), false);
    const r = prioritize({ niche: 'kids', answers: worst('kids') });
    assert.equal(r.mode, 'general', 'мало данных — честно общая самопроверка, а не отраслевая оценка');
  } finally { NICHE_MAPS.kids = saved; }
});

test('гипотеза идёт после подтверждённых ожиданий и подписана', () => {
  const saved = NICHE_MAPS.fitness;
  try {
    const ex = saved.expectations.map((e, i) => i === 0 ? { ...e, support: 'hypothesis' } : e);
    NICHE_MAPS.fitness = { expectations: ex };
    const r = prioritize({ niche: 'fitness', answers: worst('fitness') });
    const h = r.all.find(p => p.id === ex[0].id);
    assert.equal(h.support, 'hypothesis');
    assert.equal(h.importance, 'hypothesis');
    assert.equal(h.status, 'gap');
    assert.ok(!r.priorities.some(p => p.id === h.id), 'при трёх подтверждённых разрывах гипотеза не попадает в приоритеты');
    assert.ok(r.priorities.every(p => p.support === 'data'));
    assert.ok(r.rule.some(t => t.includes('гипотеза')));
  } finally { NICHE_MAPS.fitness = saved; }
});

test('новые ниши: «не знаю» везде даёт задачи на измерение, без сумм', () => {
  for (const niche of Object.keys(NICHE_MAPS)) {
    // Как в интерфейсе: вариант «не знаю» из списка, а где его нет — кнопка «не знаю» (-1).
    const unknown = Object.fromEntries(questionsFor(niche).map(q => [q.id, q.options.findIndex(o => o.unknown)]));
    const r = prioritize({ niche, answers: unknown });
    assert.equal(r.mode, 'niche', niche);
    assert.ok(r.priorities.length >= 1, niche);
    for (const p of r.priorities) { assert.equal(p.status, 'measure', `${niche}/${p.id}`); assert.ok(p.action && p.metric, `${niche}/${p.id}`); assert.equal(p.text, ''); }
    const d = diagnose({ niche, answers: unknown, clients: 100, check: 1000 });
    assert.equal(d.main, null, `${niche}: нет главной потери без ответов`);
  }
});

test('стоматология и косметология разведены: разные вопросы, ожидания и советы', () => {
  const dq = new Set(questionsFor('dental').map(q => q.id)), cq = new Set(questionsFor('cosmetology').map(q => q.id));
  assert.ok(dq.has('dental_fear_check') && !cq.has('dental_fear_check'));
  assert.ok(cq.has('cosm_proof_safety') && !dq.has('cosm_proof_safety'));
  const d = prioritize({ niche: 'dental', answers: worst('dental') }), c = prioritize({ niche: 'cosmetology', answers: worst('cosmetology') });
  const ids = r => new Set(r.all.map(p => p.id));
  for (const id of ids(d)) assert.ok(!ids(c).has(id), id);
  assert.notEqual(d.tomorrow.action, c.tomorrow.action);
  // Доказательства одной ниши не подкладываются другой.
  for (const p of c.all) for (const ev of p.evidence) assert.ok(!/стоматолог|dental|dentist/i.test(`${ev.id} ${ev.title}`), `${p.id}: ${ev.id}`);
});

test('стоматология: гипотезы помечены и не выдаются за данные', () => {
  const r = prioritize({ niche: 'dental', answers: worst('dental') });
  const hyp = r.all.filter(p => p.support === 'hypothesis').map(p => p.id).sort();
  assert.deepEqual(hyp, ['dental_recall', 'dental_reviews']);
  assert.ok(r.priorities.every(p => p.support === 'data'), 'при худших ответах первыми идут подтверждённые');
});

test('в каждой карте нет скрытой ничьей: последняя ступень правила различает все ожидания', () => {
  for (const niche of Object.keys(NICHE_MAPS)) {
    const orders = prioritize({ niche, answers: {} }).all.map(p => p.order);
    assert.equal(new Set(orders).size, orders.length, `${niche}: два ожидания начинаются с одного вопроса — порядок решал бы файл`);
  }
});

test('«Почему это первое» разделяет важность для ниши, то, что видно у вас, и статус действия', () => {
  for (const niche of [...Object.keys(NICHE_MAPS), 'other']) {
    for (const answers of [worst(niche), {}]) {
      const t = prioritize({ niche, answers }).tomorrow;
      const w = whyFirst(t);
      assert.ok(w.niche && w.yours && w.action, niche);
      assert.notEqual(w.niche, w.yours);
      // Исследование про отток не доказывает, что действие сработает: формулировка не обещает результат.
      assert.doesNotMatch(w.action, /вернёт клиентов|гарантир|точно сработает/i, niche);
      if (t.status === 'measure') { assert.match(w.yours, /не знаю/); assert.match(w.action, /замер/); }
      else { assert.match(w.yours, /видно у вас|разрыв/); assert.match(w.action, /не доказанный результат/); }
      if (t.support === 'hypothesis') assert.match(w.niche, /гипотез/);
      if (t.mode === 'general') { assert.match(w.niche, /общая самопроверка/); assert.equal(w.key, null); }
    }
  }
});

test('ссылка у «Действия на завтра»: прямое измерение и методика важнее страны', () => {
  const e = { evidence: [
    { id: 'ru_retell', country: 'Россия', kind: 'survey', in_niche: true, method: 'none' },
    { id: 'open_niche', country: 'США', kind: 'survey', in_niche: true, method: 'open' },
    { id: 'ru_other', country: 'Россия', kind: 'behavior', in_niche: false, method: 'open' },
  ] };
  assert.equal(keyEvidence(e).id, 'open_niche');
  assert.equal(keyEvidence({ ...e, key_evidence: 'ru_retell' }).id, 'ru_retell', 'явный выбор в карте важнее правила');
});

test('в картах ключевой источник существует и для подтверждённого ожидания измерен в самой нише', () => {
  for (const niche of Object.keys(NICHE_MAPS)) for (const e of NICHE_MAPS[niche].expectations) {
    if (e.key_evidence) assert.ok(e.evidence.some(ev => ev.id === e.key_evidence), `${niche}/${e.id}: key_evidence есть в списке`);
    const k = keyEvidence(e);
    // Ключ подтверждённого ожидания — измерение в самой нише: поведение или опрос, либо исследование с открытой методикой.
    if (supportOf(e) === 'data') assert.ok(k.in_niche !== false && (['behavior', 'survey'].includes(k.kind) || k.method === 'open'), `${niche}/${e.id}: ${k.id}`);
    if (e.key_claim) assert.ok(e.key_evidence, `${niche}/${e.id}: утверждение на первом экране привязано к конкретному источнику`);
  }
});

test('у каждого ожидания явно выбран источник для первого экрана, у каждого доказательства указана методика', () => {
  for (const niche of Object.keys(NICHE_MAPS)) for (const e of NICHE_MAPS[niche].expectations) {
    assert.ok(e.key_evidence, `${niche}/${e.id}: key_evidence`);
    for (const ev of e.evidence) assert.ok(['open', 'partial', 'none'].includes(ev.method), `${niche}/${ev.id}: method`);
    // Гипотеза не получает утверждения о важности на первом экране.
    if (supportOf(e) === 'hypothesis') assert.ok(!e.key_claim, `${niche}/${e.id}: у гипотезы нет key_claim`);
  }
});

test('детские центры и фитнес: первым экраном не стоит пересказ без методики там, где есть источник с методикой', () => {
  const kids = Object.fromEntries(NICHE_MAPS.kids.expectations.map(e => [e.id, keyEvidence(e)]));
  assert.equal(kids.child_wants_to_go.id, 'hse_meo_2013_dropout_reasons');
  assert.equal(kids.child_wants_to_go.method, 'open');
  assert.notEqual(kids.child_wants_to_go.id, 'vyberu_2026', 'коммерческий опрос без методики — только фон');
  assert.equal(supportOf(NICHE_MAPS.kids.expectations.find(e => e.id === 'visible_progress')), 'hypothesis');
  const fit = Object.fromEntries(NICHE_MAPS.fitness.expectations.map(e => [e.id, keyEvidence(e)]));
  // HFA: на странице отчёта чисел нет — цифры подписаны как пересказ, страница отчёта дана отдельно.
  assert.match(fit.noticed_when_missing.publisher, /Health Club Management/);
  assert.equal(fit.noticed_when_missing.report_url, 'https://hub.healthandfitness.org/2026-global-retention-report');
  assert.equal(supportOf(NICHE_MAPS.fitness.expectations.find(e => e.id === 'flexible_payment')), 'hypothesis');
});
