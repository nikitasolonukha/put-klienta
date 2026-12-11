import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, stageLeaks } from '../src/score.js';
import { QUESTIONS, STAGES, STAGE_MAX_LEAK } from '../src/data.js';
import { analyzeReviews, splitReviews } from '../src/reviews.js';
import { DEMO_REVIEWS } from '../src/demo.js';
import { pickFixes } from '../src/fixes.js';
import { nicheById } from '../src/score.js';
import { SOURCES } from '../src/sources.js';

const best = Object.fromEntries(QUESTIONS.map(q => [q.id, 0]));
const worst = Object.fromEntries(QUESTIONS.map(q => [q.id, q.options.findLastIndex(o => !o.unknown)]));

test('лучшие ответы: без потерь и индекс 100', () => {
  const d = diagnose({ niche: 'beauty', clients: 270, check: 2000, answers: best });
  assert.equal(d.total, 0);
  assert.equal(d.index, 100);
  assert.equal(d.top.length, 0);
});

test('худшие ответы: каждый этап с потерями, индекс 0', () => {
  const d = diagnose({ niche: 'beauty', clients: 270, check: 2000, answers: worst });
  assert.ok(d.stages.every(s => s.money > 0));
  assert.equal(d.index, 0);
  assert.equal(d.top.length, 3);
});

test('максимум утечки этапа совпадает с суммой худших ответов', () => {
  const { leaks } = stageLeaks(worst);
  for (const s of STAGES) assert.ok(Math.abs(leaks[s.id] - STAGE_MAX_LEAK[s.id]) < 1e-9, s.id);
});

test('потери растут линейно с числом клиентов', () => {
  const a = diagnose({ niche: 'auto', clients: 100, check: 5000, answers: worst }).total;
  const b = diagnose({ niche: 'auto', clients: 200, check: 5000, answers: worst }).total;
  assert.ok(Math.abs(b - 2 * a) <= 12000);
});

test('потери осторожные: не больше 40% годовой выручки', () => {
  for (const niche of ['beauty', 'clinic', 'fitness', 'auto', 'food', 'kids', 'other']) {
    const d = diagnose({ niche, clients: 270, check: 3000, answers: worst });
    const revenue = 270 * 3000 * 12;
    assert.ok(d.total < revenue * 0.4, `${niche}: ${d.total} vs ${revenue}`);
  }
});

test('«не знаю» снижает точность', () => {
  const d = diagnose({ niche: 'beauty', clients: 270, check: 2000, answers: {} });
  assert.ok(d.accuracy < 100);
});

test('отзывы: делятся, служебные строки отброшены', () => {
  const list = splitReviews(DEMO_REVIEWS);
  assert.equal(list.length, 12);
  assert.ok(list.every(r => !/^Знаток/.test(r)));
});

test('отзывы: находит жалобы на ожидание и запись, похвалу мастеру', () => {
  const r = analyzeReviews(DEMO_REVIEWS);
  const complaints = r.complaints.map(t => t.id);
  assert.ok(complaints.includes('wait') || complaints.includes('contact'), complaints.join());
  assert.ok(r.praises.some(t => t.id === 'master'), r.praises.map(t => t.id).join());
  assert.ok(r.stageBoost.first > 0);
});

test('исправления: подставлена ниша, нет пустых шаблонов', () => {
  const niche = nicheById('beauty');
  for (const s of STAGES) {
    for (const f of pickFixes(s.id, {}, niche)) {
      assert.ok(!/\{\w+\}/.test(f.text + f.title + f.steps.join()), `${s.id}: ${f.title}`);
    }
  }
});

test('у каждого вопроса есть источник, и он описан', () => {
  for (const q of QUESTIONS) {
    assert.ok(q.sources?.length, `нет источника у ${q.id}`);
    for (const id of q.sources) assert.ok(SOURCES[id]?.url, `нет описания источника ${id}`);
  }
});
