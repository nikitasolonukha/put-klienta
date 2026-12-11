// Расчёт диагностики. Чистые функции: одинаково работают в браузере и в тестах.
//
// Единая модель ценности, чтобы этапы не противоречили друг другу:
//   V — визитов в месяц, C — чек визита, freq — визитов в год у постоянного клиента;
//   N = V × newShare — новых клиентов в месяц;
//   A = V × 12 / freq — сколько разных людей ходит к вам за год (примерно);
//   r0 = 35% — базовая доля новых, кто возвращается (Phorest 29%, Boulevard 45%);
//   ценность нового клиента за год = C × (1 + r0 × (freq − 1) × ½): первый визит + ожидаемые повторные.
// Разрыв этапа — сколько бизнес недополучает против лучшей практики. Реально закрыть за год можно часть.
import { STAGES, NICHES, QUESTIONS, questionFor } from './data.js';

export const BASE_RETURN = 0.35;
export const LAPSE_RATE = 0.3; // доля постоянных, которые за год перестают ходить (фитнес: удержание 66%, HFA 2025)
export const REALISTIC = [0.2, 0.4]; // допущение: какую часть разрыва обычно закрывают за год, внедрив исправления

export function nicheById(id) {
  return NICHES.find(n => n.id === id) || NICHES[NICHES.length - 1];
}

// answers: { [questionId]: optionIndex }. worst=true — худший вариант на каждый вопрос (для шкалы).
export function stageLeaks(answers, nicheId = 'other', worst = false) {
  const keep = Object.fromEntries(STAGES.map(s => [s.id, 1]));
  const unknown = Object.fromEntries(STAGES.map(s => [s.id, 0]));
  const picked = {};
  for (const base of QUESTIONS) {
    const q = questionFor(base, nicheId);
    let opt;
    if (worst) opt = q.options.reduce((a, o) => (o.leak > a.leak ? o : a));
    else {
      const idx = answers[q.id];
      const fallback = q.options.find(o => o.unknown) || q.options[Math.floor((q.options.length - 1) / 2)];
      opt = (idx !== undefined && q.options[idx]) || fallback;
      if (opt.unknown || idx === undefined) unknown[q.stage] += 1;
    }
    keep[q.stage] *= 1 - opt.leak;
    picked[q.id] = opt;
  }
  const leaks = Object.fromEntries(STAGES.map(s => [s.id, 1 - keep[s.id]]));
  return { leaks, unknown, picked };
}

export function money({ clients: V, check: C, niche }, leaks, picked) {
  const n = nicheById(niche);
  const N = V * n.newShare;
  const A = V * 12 / n.freq;
  const valueNew = C * (1 + BASE_RETURN * (n.freq - 1) * 0.5);
  const repeatValue = C * (n.freq - 1) * 0.5;
  const fmt = v => Math.round(v).toLocaleString('ru-RU');
  const p = v => `${(v * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
  const lostBefore = l => N * l; // нижняя граница: считаем долю от пришедших, а не от всех обратившихся
  const lAfter = picked.after?.leak || 0, lLost = picked.lost?.leak || 0;

  return {
    entry: {
      value: lostBefore(leaks.entry) * 12 * valueNew,
      formula: `к вам приходит ≈${fmt(N)} новых в месяц; из-за рейтинга и отзывов не меньше ${p(leaks.entry)} от этого числа выбирают других, это ≈${fmt(lostBefore(leaks.entry) * 12)} человек в год × ${fmt(valueNew)} ₽ (ценность нового клиента за год)`,
    },
    first: {
      value: lostBefore(leaks.first) * 12 * valueNew,
      formula: `к вам приходит ≈${fmt(N)} новых в месяц; из-за скорости ответа и записи теряется не меньше ${p(leaks.first)} от этого числа, это ≈${fmt(lostBefore(leaks.first) * 12)} человек в год × ${fmt(valueNew)} ₽ (ценность нового клиента за год)`,
    },
    more: {
      value: V * C * leaks.more * 12,
      formula: `${fmt(V)} визитов в месяц × ${fmt(C)} ₽ × ${p(leaks.more)} недобор к чеку × 12 мес.`,
    },
    return: {
      value: N * 12 * lAfter * repeatValue + A * LAPSE_RATE * lLost * C * n.freq * 0.5,
      formula: `новые: ${fmt(N * 12)} в год × ${p(lAfter)} не вернулись без напоминания × ${fmt(repeatValue)} ₽ их повторных визитов; постоянные: из ≈${fmt(A * LAPSE_RATE)} ушедших за год ${p(lLost)} можно вернуть × ${fmt(C * n.freq * 0.5)} ₽`,
    },
    refer: {
      value: N * 12 * leaks.refer * valueNew,
      formula: `${fmt(N * 12)} новых в год × ${p(leaks.refer)} недополученных рекомендаций и отзывов × ${fmt(valueNew)} ₽`,
    },
    wow: {
      value: A * leaks.wow * C * n.freq * 0.5,
      formula: `≈${fmt(A)} клиентов в год × ${p(leaks.wow)} тихо уходят после неудачного опыта × ${fmt(C * n.freq * 0.5)} ₽ (полгода их визитов)`,
    },
  };
}

const round = v => (v >= 100000 ? Math.round(v / 10000) * 10000 : Math.round(v / 1000) * 1000);

export function diagnose(input) {
  const nicheId = input.niche || 'other';
  const { leaks, unknown, picked } = stageLeaks(input.answers || {}, nicheId);
  for (const [k, v] of Object.entries(input.boost || {})) if (k in leaks) leaks[k] = Math.min(0.6, leaks[k] + v);
  const w = stageLeaks({}, nicheId, true);
  const m = money(input, leaks, picked);
  const mw = money(input, w.leaks, w.picked);
  const stages = STAGES.map(s => {
    const gap = m[s.id].value, max = mw[s.id].value;
    const score = Math.max(0, Math.round(100 * (1 - (max ? gap / max : 0))));
    return { ...s, leak: leaks[s.id], score, unknown: unknown[s.id], money: round(gap), formula: m[s.id].formula };
  });
  const total = stages.reduce((a, s) => a + s.money, 0);
  const worstTotal = STAGES.reduce((a, s) => a + mw[s.id].value, 0);
  const index = Math.max(0, Math.round(100 * (1 - total / worstTotal)));
  const realistic = REALISTIC.map(k => round(total * k));
  const revenue = input.clients * input.check * 12;
  const ranked = [...stages].sort((a, b) => b.money - a.money);
  const unknownCount = Object.values(unknown).reduce((a, b) => a + b, 0);
  const completeness = Math.round(100 * (1 - unknownCount / QUESTIONS.length));
  return { stages, total, realistic, revenue, index, top: ranked.filter(s => s.money > 0).slice(0, 3), picked, completeness };
}

export function fmtRub(v) {
  if (v >= 995000) return `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн ₽`;
  if (v >= 1e3) return `${Math.round(v / 1e3).toLocaleString('ru-RU')} тыс. ₽`;
  return `${Math.round(v)} ₽`;
}
