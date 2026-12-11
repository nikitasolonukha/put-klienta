// Расчёт диагностики. Чистые функции: одинаково работают в браузере и в тестах.
//
// Честные правила расчёта:
// 1. Каждый этап — отдельный сценарий «что если подтянуть только этот этап». Сценарии НЕ складываются:
//    они захватывают одних и тех же людей (тот, кто не пришёл из-за рейтинга, не мог и не вернуться).
// 2. Это потенциальная выручка, а не прибыль.
// 3. Единицы не смешиваются: этапы про новых людей считаются от «новых клиентов в месяц»,
//    этапы про визиты — от «визитов в месяц». Ценность клиента берём минимальную: один визит.
// 4. Никаких значений по умолчанию: если владелец не знает цифры или ответил «не знаю»,
//    рубли этапа не считаются, а показывается, чего не хватает.
import { STAGES, QUESTIONS, NICHES, questionFor, questionsFor } from './data.js';
import { prioritize } from './priorities.js';

export function nicheById(id) {
  return NICHES.find(n => n.id === id) || NICHES[NICHES.length - 1];
}

// Какие цифры нужны каждому этапу и в каких единицах.
export const STAGE_UNITS = {
  entry:  { base: 'newClients', unit: 'новых клиентов' },
  first:  { base: 'newClients', unit: 'новых клиентов' },
  more:   { base: 'visits',     unit: 'визитов' },
  return: { base: 'newClients', unit: 'повторных визитов новых клиентов' },
  refer:  { base: 'newClients', unit: 'новых клиентов' },
  wow:    { base: 'visits',     unit: 'визитов' },
};

// На какие вопросы опирается рублёвый сценарий этапа. lost (кто из постоянных ушёл) в рубли не переводим:
// для этого нужно число постоянных клиентов, а его анкета не спрашивает.
const MONEY_QUESTIONS = { return: ['after'] };

const INPUT_LABEL = {
  newClients: 'сколько новых клиентов приходит в месяц',
  visits: 'сколько визитов (чеков) в месяц',
  check: 'средний чек',
};

export function stageAnswers(answers, nicheId) {
  const out = {};
  for (const base of QUESTIONS) {
    const q = questionFor(base, nicheId);
    const idx = answers?.[q.id];
    const opt = idx !== undefined ? q.options[idx] : undefined;
    out[q.id] = { q, opt, known: !!opt && !opt.unknown };
  }
  return out;
}

const pct = v => `${(v * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
const num = v => (v < 10 ? v.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : Math.round(v).toLocaleString('ru-RU'));
const round = v => (v >= 100000 ? Math.round(v / 10000) * 10000 : Math.round(v / 1000) * 1000);

// input: { niche, visits, newClients, check, answers, reviews } — визиты, новые и чек могут быть null («не знаю»),
// reviews — результат разбора отзывов или null.
export function diagnose(input) {
  const nicheId = input.niche || 'other';
  const ans = stageAnswers(input.answers || {}, nicheId);
  const nums = { visits: input.visits || null, newClients: input.newClients || null, check: input.check || null };

  const stages = STAGES.map(s => {
    const qs = QUESTIONS.filter(q => q.stage === s.id).map(q => ans[q.id]);
    const unknownQs = qs.filter(a => !a.known).map(a => a.q);
    // Балл этапа: насколько ответы далеки от худших возможных. Только если на все вопросы этапа есть ответ.
    let score = null, leak = null;
    if (!unknownQs.length) {
      const keep = qs.reduce((k, a) => k * (1 - a.opt.leak), 1);
      const worst = qs.reduce((k, a) => k * (1 - Math.max(...a.q.options.map(o => o.leak))), 1);
      leak = 1 - keep;
      score = Math.round(100 * (1 - leak / (1 - worst)));
    }
    // Рублёвый сценарий.
    const u = STAGE_UNITS[s.id];
    const moneyQs = (MONEY_QUESTIONS[s.id] || qs.map(a => a.q.id)).map(id => ans[id]);
    const missing = [];
    for (const a of moneyQs) if (!a.known) missing.push(`ответ на вопрос «${a.q.text}»`);
    if (!nums[u.base]) missing.push(INPUT_LABEL[u.base]);
    if (!nums.check) missing.push(INPUT_LABEL.check);
    let scenario = null;
    if (!missing.length) {
      const l = 1 - moneyQs.reduce((k, a) => k * (1 - a.opt.leak), 1);
      if (l > 0) {
        const perMonth = nums[u.base] * l;
        scenario = {
          value: round(perMonth * 12 * nums.check),
          perMonth,
          unit: u.unit,
          formula: `${num(nums[u.base])} ${u.base === 'visits' ? 'визитов' : 'новых клиентов'} в месяц × ${pct(l)} (коэффициент этапа) ≈ ${num(perMonth)} ${u.unit} в месяц × чек ${num(nums.check)} ₽ × 12 месяцев`,
        };
      }
    }
    return { ...s, score, leak, unknown: unknownQs.length, scenario, missing, unit: u.unit };
  });

  const known = stages.filter(s => s.score !== null);
  const index = known.length >= 3 ? Math.round(known.reduce((a, s) => a + s.score, 0) / known.length) : null;
  // Что делать первым, решает не балл этапа, а прозрачное правило из priorities.js:
  // важность ожидания для ниши → разрыв по ответам и отзывам → надёжность данных. Рубли на выбор не влияют.
  const pr = prioritize({ niche: nicheId, answers: input.answers || {}, reviews: input.reviews || null });
  // Главный этап есть, только если есть реальный разрыв: «не знаю» этап не назначает.
  const top = pr.priorities.find(p => p.status === 'gap') || null;
  const qStage = top ? questionsFor(nicheId).find(q => q.id === top.questions[0])?.stage : null;
  const main = qStage ? stages.find(s => s.id === qStage) : null;
  // «Не знаю» — не слабый ответ, а отсутствие данных: потерь по нему не показываем и советов не даём.
  const picked = Object.fromEntries(Object.entries(ans).map(([id, a]) => [id, a.known ? a.opt : { label: 'не знаю', leak: 0, unknown: true }]));
  return { stages, index, knownStages: known.length, main, picked, priorities: pr };
}

export function fmtRub(v) {
  if (v >= 995000) return `${(v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн ₽`;
  if (v >= 1e3) return `${Math.round(v / 1e3).toLocaleString('ru-RU')} тыс. ₽`;
  return `${Math.round(v)} ₽`;
}
