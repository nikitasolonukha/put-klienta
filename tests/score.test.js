import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, nicheById } from '../src/score.js';
import { QUESTIONS, STAGES } from '../src/data.js';
import { analyzeReviews, splitReviews } from '../src/reviews.js';
import { DEMO_REVIEWS } from '../src/demo.js';
import { pickFixes } from '../src/fixes.js';
import { SOURCES } from '../src/sources.js';

const best = Object.fromEntries(QUESTIONS.map(q => [q.id, 0]));
const worst = Object.fromEntries(QUESTIONS.map(q => [q.id, q.options.findLastIndex(o => !o.unknown)]));
const nums = { visits: 270, newClients: 50, check: 2000 };

test('лучшие ответы: без сценариев потерь, индекс 100', () => {
  const d = diagnose({ niche: 'beauty', ...nums, answers: best });
  assert.equal(d.index, 100);
  assert.equal(d.main, null);
  assert.ok(d.stages.every(s => s.scenario === null && s.score === 100));
});

test('худшие ответы: у каждого этапа балл 0 и свой сценарий', () => {
  const d = diagnose({ niche: 'beauty', ...nums, answers: worst });
  assert.equal(d.index, 0);
  assert.ok(d.stages.every(s => s.score === 0 && s.scenario?.value > 0));
});

test('общей суммы нет: сценарии этапов не складываются', () => {
  const d = diagnose({ niche: 'beauty', ...nums, answers: worst });
  assert.equal(d.total, undefined);
  assert.equal(d.realistic, undefined);
});

test('регрессия: кафе, всё «не знаю» — ни одного рубля, индекса нет, видно, чего не хватает', () => {
  const d = diagnose({ niche: 'food', visits: null, newClients: null, check: null, answers: {} });
  assert.ok(d.stages.every(s => s.scenario === null && s.score === null));
  assert.equal(d.index, null);
  assert.ok(d.stages.every(s => s.missing.length > 0));
  assert.ok(d.stages.some(s => s.missing.includes('средний чек')));
});

test('нет цифр, но ответы есть: баллы считаются, рубли нет, видно, чего не хватает', () => {
  const d = diagnose({ niche: 'beauty', visits: null, newClients: null, check: null, answers: worst });
  assert.equal(d.index, 0);
  assert.ok(d.stages.every(s => s.scenario === null));
  assert.ok(d.stages.find(s => s.id === 'entry').missing.includes('сколько новых клиентов приходит в месяц'));
  assert.ok(d.stages.find(s => s.id === 'more').missing.includes('сколько визитов (чеков) в месяц'));
});

test('единицы не смешиваются: этапы новых клиентов не зависят от визитов и наоборот', () => {
  const a = diagnose({ niche: 'beauty', visits: 270, newClients: 50, check: 2000, answers: worst });
  const moreVisits = diagnose({ niche: 'beauty', visits: 540, newClients: 50, check: 2000, answers: worst });
  const moreNew = diagnose({ niche: 'beauty', visits: 270, newClients: 100, check: 2000, answers: worst });
  const v = (d, id) => d.stages.find(s => s.id === id).scenario.value;
  for (const id of ['entry', 'first', 'return', 'refer']) {
    assert.equal(v(moreVisits, id), v(a, id), id);
    assert.ok(Math.abs(v(moreNew, id) - 2 * v(a, id)) <= 20000, id);
  }
  for (const id of ['more', 'wow']) {
    assert.equal(v(moreNew, id), v(a, id), id);
    assert.ok(Math.abs(v(moreVisits, id) - 2 * v(a, id)) <= 20000, id);
  }
});

test('этап с «не знаю» не считается, остальные считаются', () => {
  const answers = { ...worst }; delete answers.speed;
  const d = diagnose({ niche: 'beauty', ...nums, answers });
  const first = d.stages.find(s => s.id === 'first');
  assert.equal(first.score, null);
  assert.equal(first.scenario, null);
  assert.ok(first.missing[0].includes('мессенджер'));
  assert.ok(d.stages.find(s => s.id === 'entry').scenario.value > 0);
});

test('«кто из постоянных ушёл» не переводится в рубли от потока новых', () => {
  const answers = { ...best, lost: 2 };
  const d = diagnose({ niche: 'beauty', ...nums, answers });
  const ret = d.stages.find(s => s.id === 'return');
  assert.ok(ret.score < 100);
  assert.equal(ret.scenario, null);
});

test('у каждого вопроса есть пометка, что измерено и что допущение', () => {
  for (const q of QUESTIONS) assert.ok(q.basis && q.basis.length > 30, q.id);
  for (const id of ['luca', 'proserpio', 'uis', 'vankleef', 'altmann', 'schmitt']) assert.ok(SOURCES[id].measured && SOURCES[id].where, id);
});

test('у каждого источника вопроса есть описание', () => {
  for (const q of QUESTIONS) for (const id of q.sources || []) assert.ok(SOURCES[id]?.url, `${q.id}: ${id}`);
});

test('отзывы: делятся, служебные строки отброшены', () => {
  const list = splitReviews(DEMO_REVIEWS);
  assert.equal(list.length, 12);
  assert.ok(list.every(r => !/^Знаток/.test(r)));
});

test('отзывы: черновая разметка находит жалобы и похвалу', () => {
  const r = analyzeReviews(DEMO_REVIEWS);
  const complaints = r.complaints.map(t => t.id);
  assert.ok(complaints.includes('wait') || complaints.includes('contact'), complaints.join());
  assert.ok(r.praises.some(t => t.id === 'master'), r.praises.map(t => t.id).join());
  assert.equal(r.source, 'rules');
});

test('тон отзывов: отрицания и сарказм', () => {
  const pos = ['Обслуживаюсь здесь не первый раз, ничего лишнего не навязывали.', 'Не первый раз здесь и не последний!', 'Ни разу не пожалела, что пришла сюда.', 'Нет претензий, никаких проблем, всё сделали в срок.', 'Совсем не больно и не дорого, врач аккуратный.', 'Всё супер, рекомендую всем!', 'Отличный мастер, спасибо большое!', 'Нет слов, какие тут сырники! Никогда не ела вкуснее.'];
  const neg = ['Супер сервис, ничего не скажешь, спасибо за потерянный день.', 'Ну просто прекрасно: заказ перепутали дважды.', 'Даже не поздоровалась, кинула сдачу. Неприятно.', 'Ждали сорок минут, администратор нахамил.', 'Не советую, мастер испортил стрижку.', 'Дозвониться невозможно, никто не отвечает.'];
  const bad = [...pos.filter(t => analyzeReviews(t).positive !== 1), ...neg.filter(t => analyzeReviews(t).negative !== 1)];
  assert.ok(bad.length <= 1, 'ошибки: ' + bad.join(' | '));
});

test('отзывы: ответ организации и короткие отзывы', () => {
  const t = 'Анна\nВсё супер, рекомендую!\n\nОльга\nЖдала сорок минут, ужас.\nОтвет организации\nОльга, нам очень жаль, исправим.';
  const list = splitReviews(t);
  assert.equal(list.length, 2);
  assert.ok(!list[1].includes('жаль'));
});

test('исправления: во всех нишах нет пустых шаблонов и чужих слов, у каждого есть метрика', () => {
  const foreign = { auto: /стрижк|салон|студи|мастер Марин/i, clinic: /стрижк|кофе|студи|гигиен|зуб/i, dental: /стрижк|кофе|студи|анализ/i, cosmetology: /стрижк|кофе|зуб|гигиен|анализ/i, food: /стрижк|результат продержится|записать/i, kids: /стрижк|кофе/i, fitness: /стрижк|кофе/i };
  for (const id of ['beauty', 'dental', 'cosmetology', 'clinic', 'fitness', 'auto', 'food', 'kids', 'other']) {
    const niche = nicheById(id);
    for (const bizName of ['', 'Тест']) {
      for (const s of STAGES) {
        for (const f of pickFixes(s.id, {}, niche, bizName)) {
          const all = f.text + f.title + f.steps.join();
          assert.ok(!/\{\w+\}/.test(all), `${id}/${s.id}: ${f.title}`);
          assert.ok(f.metric, `${id}/${f.id}: нет метрики`);
          if (foreign[id]) assert.ok(!foreign[id].test(f.text), `${id}/${s.id}: чужое слово в «${f.text}»`);
        }
      }
    }
  }
});

test('«не знаю» не считается слабым ответом и не порождает советов', () => {
  const d = diagnose({ niche: 'beauty', ...nums, answers: {} });
  assert.ok(Object.values(d.picked).every(o => o.unknown && o.leak === 0));
  for (const s of STAGES) assert.equal(pickFixes(s.id, d.picked, nicheById('beauty'), '').filter(f => d.picked[f.id].leak > 0).length, 0);
});

test('кафе: шаги «после первого визита» про карту гостя, а не про мастера', async () => {
  const { FIXES, fill } = await import('../src/fixes.js');
  const { nicheById } = await import('../src/score.js');
  const f = fill(FIXES.return.find(x => x.id === 'after'), nicheById('food'));
  assert.ok(f.steps.join(' ').includes('карту гостя'), f.steps.join(' '));
  assert.ok(!f.steps.join(' ').includes('кто работал с клиентом'));
});
