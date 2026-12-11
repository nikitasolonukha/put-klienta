// Расчёт диагностики. Чистые функции: одинаково работают в браузере и в тестах.
import { STAGES, NICHES, QUESTIONS, STAGE_MAX_LEAK } from './data.js';

export function nicheById(id) {
  return NICHES.find(n => n.id === id) || NICHES[NICHES.length - 1];
}

// answers: { [questionId]: optionIndex }
export function stageLeaks(answers) {
  // keep — доля, которая доходит до конца этапа. Потери перемножаются: 20% и 8% дают 26,4%, а не 28%.
  const keep = Object.fromEntries(STAGES.map(s => [s.id, 1]));
  const unknown = Object.fromEntries(STAGES.map(s => [s.id, 0]));
  const picked = {};
  for (const q of QUESTIONS) {
    const idx = answers[q.id];
    // Нет ответа = вариант «не знаю», если он есть, иначе средний по потерям.
    const fallback = q.options.find(o => o.unknown) || q.options[Math.floor((q.options.length - 1) / 2)];
    const opt = (idx !== undefined && q.options[idx]) || fallback;
    keep[q.stage] *= 1 - opt.leak;
    if (opt.unknown || idx === undefined) unknown[q.stage] += 1;
    picked[q.id] = opt;
  }
  const leaks = Object.fromEntries(STAGES.map(s => [s.id, 1 - keep[s.id]]));
  return { leaks, unknown, picked };
}

// Год работы этапа в рублях: сколько бизнес недополучает при текущих ответах.
// Логика каждого этапа описана словами в formula, чтобы владелец видел арифметику.
export function money({ clients, check, niche }, leaks) {
  const n = nicheById(niche);
  const newPerMonth = clients * n.newShare;
  const rub = v => Math.round(v / 1000) * 1000;
  const fmt = v => v.toLocaleString('ru-RU');
  const p = v => `${Math.round(v * 100)}%`;
  const repeatValue = check * Math.max(1, (n.freq - 1) * 0.5);

  const r = {
    entry: {
      value: rub(newPerMonth * leaks.entry * check * 12),
      formula: `${fmt(Math.round(newPerMonth))} новых клиентов в месяц × ${p(leaks.entry)} выбирают других × ${fmt(check)} ₽ × 12 мес.`,
    },
    first: {
      value: rub(newPerMonth * leaks.first * check * 12),
      formula: `${fmt(Math.round(newPerMonth))} обращений в месяц × ${p(leaks.first)} не доходят до записи × ${fmt(check)} ₽ × 12 мес.`,
    },
    more: {
      value: rub(clients * check * leaks.more * 12),
      formula: `${fmt(clients)} визитов × ${fmt(check)} ₽ × ${p(leaks.more)} недобор к чеку × 12 мес.`,
    },
    return: {
      value: rub(newPerMonth * leaks.return * repeatValue * 12),
      formula: `${fmt(Math.round(newPerMonth))} новых в месяц × ${p(leaks.return)} могли бы вернуться × ${fmt(Math.round(repeatValue))} ₽ (половина их повторных визитов за год) × 12 мес.`,
    },
    refer: {
      value: rub(newPerMonth * leaks.refer * check * 12),
      formula: `${fmt(Math.round(newPerMonth))} новых в месяц × ${p(leaks.refer)} недополученных рекомендаций × ${fmt(check)} ₽ × 12 мес.`,
    },
    wow: {
      value: rub(clients * leaks.wow * check * 12 * 0.5),
      formula: `${fmt(clients)} клиентов × ${p(leaks.wow)} тихо уходят или не советуют × ${fmt(check)} ₽ × 12 мес. × ½ (осторожно)`,
    },
  };
  return r;
}

export function diagnose(input) {
  const { leaks, unknown, picked } = stageLeaks(input.answers || {});
  for (const [k, v] of Object.entries(input.boost || {})) if (k in leaks) leaks[k] += v;
  const m = money(input, leaks);
  const stages = STAGES.map(s => {
    const score = Math.round(100 * (1 - Math.min(1, leaks[s.id] / STAGE_MAX_LEAK[s.id])));
    return { ...s, leak: leaks[s.id], score, unknown: unknown[s.id], money: m[s.id].value, formula: m[s.id].formula };
  });
  const total = stages.reduce((a, s) => a + s.money, 0);
  const index = Math.round(stages.reduce((a, s) => a + s.score, 0) / stages.length);
  const ranked = [...stages].sort((a, b) => b.money - a.money);
  const unknownCount = Object.values(unknown).reduce((a, b) => a + b, 0);
  const accuracy = Math.round(100 * (1 - unknownCount / QUESTIONS.length));
  return { stages, total, index, top: ranked.filter(s => s.money > 0).slice(0, 3), picked, accuracy };
}

export function fmtRub(v) {
  if (v >= 1e6) return `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн ₽`;
  if (v >= 1e3) return `${Math.round(v / 1e3).toLocaleString('ru-RU')} тыс. ₽`;
  return `${v} ₽`;
}
