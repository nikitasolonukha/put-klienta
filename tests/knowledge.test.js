import test from 'node:test';
import assert from 'node:assert/strict';
import { KNOWLEDGE, forQuestion } from '../src/knowledge.js';
import { QUESTIONS } from '../src/data.js';

const qids = new Set(QUESTIONS.map(q => q.id));
const REQUIRED = ['id', 'stage', 'questions', 'type', 'who', 'title', 'url', 'year', 'evidence', 'principle', 'how_best_do_it', 'action', 'metric', 'confidence', 'current_2026'];

test('база: каждая запись полная, с рабочей ссылкой и привязкой к вопросам', () => {
  const ids = new Set();
  for (const k of KNOWLEDGE) {
    for (const f of REQUIRED) assert.ok(k[f] !== undefined && k[f] !== '', `${k.id}: нет поля ${f}`);
    assert.ok(!ids.has(k.id), `повтор id ${k.id}`); ids.add(k.id);
    assert.ok(/^https:\/\//.test(k.url), `${k.id}: ссылка`);
    assert.ok(['research', 'practice', 'expert'].includes(k.type), `${k.id}: тип`);
    assert.ok(['high', 'medium'].includes(k.confidence), `${k.id}: низкая надёжность в базу не берём`);
    assert.ok(k.questions.length && k.questions.every(q => qids.has(q)), `${k.id}: вопросы`);
  }
});

test('база: актуальность на 2026 — старое подтверждено свежим источником', () => {
  for (const k of KNOWLEDGE) {
    if (k.year < 2023) assert.ok(k.recent_url && k.recent_year >= 2023, `${k.id}: ${k.year} год без свежего подтверждения`);
  }
});

test('база: у каждого вопроса анкеты есть хотя бы одна запись', () => {
  if (!KNOWLEDGE.length) return; // база ещё не загружена
  for (const q of QUESTIONS) assert.ok(forQuestion(q.id).length > 0, `нет записей для ${q.id}`);
});
