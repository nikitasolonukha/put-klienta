// База «Как это делают лучшие»: исследования, практики сильных компаний и подходы ведущих продактов и практиков сервиса.
// Каждая запись проверена по источнику, привязана к вопросам анкеты и переведена в действие для малого бизнеса.
// type: research — исследование; practice — практика компании; expert — подход эксперта.
// Данные — в knowledgeData.js, здесь только выборка.
import { KNOWLEDGE } from './knowledgeData.js';

export { KNOWLEDGE };

export const TYPE_LABEL = { research: 'Исследование', practice: 'Как делает компания', expert: 'Подход эксперта' };

const CONF = { high: 0, medium: 1, low: 2 };

// Лучшие записи для вопроса: сначала надёжные, по одной каждого типа, потом остальные.
export function forQuestion(qid, n = 2) {
  const list = KNOWLEDGE.filter(k => k.questions.includes(qid)).sort((a, b) => (CONF[a.confidence] ?? 3) - (CONF[b.confidence] ?? 3));
  const out = [], seen = new Set();
  for (const k of list) if (!seen.has(k.type) && out.length < n) { out.push(k); seen.add(k.type); }
  for (const k of list) if (out.length < n && !out.includes(k)) out.push(k);
  return out;
}

export function byId(id) {
  return KNOWLEDGE.find(k => k.id === id) || null;
}
