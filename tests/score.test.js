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
  assert.ok(Math.abs(b - 2 * a) <= 60000);
});

test('даже при всех худших ответах разрыв меньше 45% выручки', () => {
  for (const niche of ['beauty', 'clinic', 'fitness', 'auto', 'food', 'kids', 'other']) {
    const d = diagnose({ niche, clients: 270, check: 3000, answers: worst });
    const revenue = 270 * 3000 * 12;
    assert.ok(d.total < revenue * 0.45, `${niche}: ${d.total} vs ${revenue}`);
  }
});

test('«не знаю» снижает полноту и не выгоднее честного среднего ответа', () => {
  const unk = diagnose({ niche: 'beauty', clients: 270, check: 2000, answers: {} });
  const mid = diagnose({ niche: 'beauty', clients: 270, check: 2000, answers: Object.fromEntries(QUESTIONS.map(q => [q.id, 1])) });
  assert.ok(unk.completeness < 100);
  assert.ok(unk.total >= mid.total, `${unk.total} < ${mid.total}`);
});

test('реалистичная цель — часть разрыва, а не весь', () => {
  const d = diagnose({ niche: 'beauty', clients: 270, check: 2000, answers: worst });
  assert.ok(d.realistic[1] < d.total * 0.5 && d.realistic[0] > 0);
});

test('тон отзывов: отрицания и сарказм', () => {
  const pos = ['Обслуживаюсь здесь не первый раз, ничего лишнего не навязывали.', 'Не первый раз здесь и не последний!', 'Ни разу не пожалела, что пришла сюда.', 'Нет претензий, никаких проблем, всё сделали в срок.', 'Совсем не больно и не дорого, врач аккуратный.', 'Всё супер, рекомендую всем!', 'Отличный мастер, спасибо большое!', 'Нет слов, какие тут сырники! Никогда не ела вкуснее.'];
  const neg = ['Супер сервис, ничего не скажешь, спасибо за потерянный день.', 'Ну просто прекрасно: заказ перепутали дважды.', 'Даже не поздоровалась, кинула сдачу. Неприятно.', 'Ждали сорок минут, администратор нахамил.', 'Не советую, мастер испортил стрижку.', 'Дозвониться невозможно, никто не отвечает.'];
  const bad = [...pos.filter(t => !(analyzeReviews(t).positive === 1)), ...neg.filter(t => !(analyzeReviews(t).negative === 1))];
  assert.ok(bad.length <= 1, 'ошибки: ' + bad.join(' | '));
});

test('отзывы: ответ организации и короткие отзывы', () => {
  const t = 'Анна\nВсё супер, рекомендую!\n\nОльга\nЖдала сорок минут, ужас.\nОтвет организации\nОльга, нам очень жаль, исправим.';
  const list = splitReviews(t);
  assert.equal(list.length, 2);
  assert.ok(!list[1].includes('жаль'));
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
  assert.equal(r.source, 'rules');
});

test('исправления: во всех нишах нет пустых шаблонов и чужих слов', () => {
  const foreign = { auto: /стрижк|салон|студи|мастер Марин/i, clinic: /стрижк|кофе|студи/i, food: /стрижк|результат продержится|записать/i, kids: /стрижк|кофе/i, fitness: /стрижк|кофе/i };
  for (const id of ['beauty', 'clinic', 'fitness', 'auto', 'food', 'kids', 'other']) {
    const niche = nicheById(id);
    for (const bizName of ['', 'Тест']) {
      for (const s of STAGES) {
        for (const f of pickFixes(s.id, {}, niche, bizName)) {
          const all = f.text + f.title + f.steps.join();
          assert.ok(!/\{\w+\}/.test(all), `${id}/${s.id}: ${f.title}`);
          if (foreign[id]) assert.ok(!foreign[id].test(f.text), `${id}/${s.id}: чужое слово в «${f.text}»`);
        }
      }
    }
  }
});

test('у каждого вопроса есть источник, и он описан', () => {
  for (const q of QUESTIONS) {
    assert.ok(q.sources?.length, `нет источника у ${q.id}`);
    for (const id of q.sources) assert.ok(SOURCES[id]?.url, `нет описания источника ${id}`);
  }
});
