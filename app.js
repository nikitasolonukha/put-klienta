import { STAGES, NICHES, QUESTIONS, CLIENT_RANGES, CHECK_RANGES, STUDIO_TOOLS, questionFor, CHECK_LEGEND } from './src/data.js';
import { diagnose, nicheById, fmtRub, REALISTIC } from './src/score.js';
import { analyzeReviews, splitReviews, aggregate } from './src/reviews.js';
import { pickFixes } from './src/fixes.js';
import { SOURCES } from './src/sources.js';
import { DEMO_REVIEWS } from './src/demo.js';
import { CONFIG } from './src/config.js';

const app = document.getElementById('app');
const KEY = 'put-klienta-v1';
const state = load() || fresh();
if (state.ai?.loading) state.ai = null;

function fresh() {
  return { step: 'start', niche: null, business: '', clients: null, check: null, answers: {}, stageIdx: 0, reviews: '', ai: null, lead: null };
}
function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} }

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function go(step) {
  state.step = step; save(); render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  app.focus({ preventScroll: true });
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2200);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Скопировано'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
    document.execCommand('copy'); ta.remove(); toast('Скопировано');
  }
}

// ---------- экраны ----------

function viewStart() {
  return `
  <section class="hero">
    <p class="eyebrow">Для владельцев салонов, клиник, студий, сервисов и кафе</p>
    <h1>Где ваш бизнес <em>теряет клиентов</em> и сколько это стоит в год</h1>
    <p class="lead">12 вопросов о том, как клиент проходит путь от первого поиска до «вау». На выходе карта пути, потери в рублях с понятным расчётом и готовые тексты, чтобы начать исправлять уже сегодня.</p>
    <div class="hero-actions">
      <button class="btn primary big" data-act="begin">Пройти за 3 минуты</button>
      <button class="btn ghost" data-act="demo">Посмотреть пример отчёта</button>
    </div>
    <ul class="facts">
      <li><b>Без регистрации</b>ответы хранятся только в вашем браузере</li>
      <li><b>Без точных цифр</b>отвечайте на глаз, можно «не знаю»</li>
      <li><b>С источниками</b>коэффициенты из исследований, допущения помечены</li>
    </ul>
    ${journeySvg()}
  </section>`;
}

function journeySvg(stages) {
  const w = 900, h = 150, pad = 60;
  const pts = STAGES.map((s, i) => ({ x: pad + i * (w - 2 * pad) / (STAGES.length - 1), y: i % 2 ? 50 : 100, s, i }));
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ');
  const dot = p => {
    const st = stages?.[p.i];
    const cls = st ? scoreClass(st.score) : '';
    return `<g class="jdot ${cls}"><circle cx="${p.x}" cy="${p.y}" r="9"/><text x="${p.x}" y="${p.y + (p.i % 2 ? -22 : 34)}" text-anchor="middle">${esc(p.s.name)}</text>${st ? `<text class="jval" x="${p.x}" y="${p.y + (p.i % 2 ? -40 : 52)}" text-anchor="middle">${st.score}</text>` : ''}</g>`;
  };
  return `<svg class="journey" viewBox="0 0 ${w} ${h}" role="img" aria-label="Путь клиента: ${STAGES.map(s => s.name).join(', ')}">
    <path d="${path}" class="jline"/>${pts.map(dot).join('')}</svg>`;
}

function scoreClass(v) { return v >= 75 ? 'good' : v >= 45 ? 'mid' : 'bad'; }

function viewProfile() {
  const chips = (name, list, cur) => list.map((o, i) => `<button class="chip" role="radio" aria-checked="${cur === o.value}" data-${name}="${o.value}">${esc(o.label)}</button>`).join('');
  const n = state.niche ? nicheById(state.niche) : null;
  return `
  <section class="card step">
    ${progress(0)}
    <h2>Расскажите о бизнесе</h2>
    <p class="muted">Нужны только для оценки в рублях. Не знаете точно, выбирайте на глаз или «не знаю».</p>
    <fieldset><legend>Сфера</legend><div class="chips wrap" role="radiogroup">
      ${NICHES.map(x => `<button class="chip" role="radio" aria-checked="${state.niche === x.id}" data-niche="${x.id}">${esc(x.name)}</button>`).join('')}
    </div></fieldset>
    <fieldset><legend>Сколько клиентов (визитов) в месяц?</legend><div class="chips" role="radiogroup">
      ${chips('clients', CLIENT_RANGES, state.clients)}<button class="chip soft" role="radio" aria-checked="${state.clients === 0}" data-clients="0">не знаю</button>
    </div></fieldset>
    <fieldset><legend>${esc(CHECK_LEGEND[state.niche] || 'Средний чек одного визита?')}</legend><div class="chips" role="radiogroup">
      ${chips('check', CHECK_RANGES, state.check)}<button class="chip soft" role="radio" aria-checked="${state.check === 0}" data-check="0">не знаю</button>
    </div></fieldset>
    <label class="field"><span>Название бизнеса <i>(по желанию, подставим в тексты)</i></span>
      <input id="business" maxlength="60" value="${esc(state.business)}" placeholder="например, Студия «Лён»"></label>
    <div class="row end">
      <button class="btn primary" data-act="profile-next" ${state.niche && state.clients !== null && state.check !== null ? '' : 'disabled'}>Дальше</button>
    </div>
    ${n ? '' : ''}
  </section>`;
}

function progress(idx) {
  const steps = ['О бизнесе', ...STAGES.map(s => s.name), 'Отзывы'];
  return `<ol class="progress" aria-label="Шаги">${steps.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}" ${i === idx ? 'aria-current="step"' : ''}><span>${esc(s)}</span></li>`).join('')}</ol>`;
}

function viewStage() {
  const stage = STAGES[state.stageIdx];
  const qs = QUESTIONS.filter(q => q.stage === stage.id).map(q => questionFor(q, state.niche));
  const done = qs.every(q => state.answers[q.id] !== undefined);
  return `
  <section class="card step">
    ${progress(state.stageIdx + 1)}
    <p class="eyebrow">Этап ${state.stageIdx + 1} из 6 · ${esc(stage.short)}</p>
    <h2>${esc(stage.name)}</h2>
    ${qs.map(q => `
      <fieldset class="q"><legend>${esc(q.text)}</legend>
        <div class="options" role="radiogroup">
          ${q.options.map((o, i) => `<button class="opt" role="radio" aria-checked="${state.answers[q.id] === i}" data-q="${q.id}" data-i="${i}">${esc(o.label)}</button>`).join('')}
        </div>
      </fieldset>`).join('')}
    <div class="row between">
      <button class="btn ghost" data-act="stage-back">Назад</button>
      <button class="btn primary" data-act="stage-next" ${done ? '' : 'disabled'}>${state.stageIdx === 5 ? 'К отзывам' : 'Дальше'}</button>
    </div>
  </section>`;
}

function viewReviews() {
  return `
  <section class="card step">
    ${progress(7)}
    <p class="eyebrow">По желанию, но так разбор точнее</p>
    <h2>Вставьте отзывы о себе</h2>
    <p class="muted">Откройте свою карточку на Яндекс Картах или в 2ГИС, выделите отзывы и скопируйте сюда как есть, вместе с датами и лишним текстом. Разберём, за что вас хвалят и на что жалуются, и учтём это в карте пути.</p>
    <label class="field"><span class="sr">Текст отзывов</span>
      <textarea id="reviews" rows="9" placeholder="Вставьте сюда 10–50 отзывов">${esc(state.reviews)}</textarea></label>
    <div class="row between wrap">
      ${['beauty', 'other'].includes(state.niche) ? '<button class="btn ghost small" data-act="reviews-demo">Вставить пример отзывов салона</button>' : '<span></span>'}
      <span class="muted small" id="rv-count"></span>
    </div>
    <div class="row between">
      <button class="btn ghost" data-act="reviews-back">Назад</button>
      <div class="row">
        <button class="btn ghost" data-act="reviews-skip">Пропустить</button>
        <button class="btn primary" data-act="reviews-next">Получить разбор</button>
      </div>
    </div>
  </section>`;
}

function viewAnalyzing() {
  return `<section class="card step"><p class="eyebrow">Почти готово</p><h2>Нейросеть читает ваши отзывы</h2><p class="muted">Размечаем каждый отзыв: похвала или жалоба и о чём именно. Обычно это 10–20 секунд.</p></section>`;
}

// Отзывы размечает нейросеть. Если она недоступна, отчёт строится без влияния отзывов на рубли.
async function analyzeAndReport() {
  state.rvAi = null;
  const list = splitReviews(state.reviews || '').slice(0, 60);
  if (!list.length) return go('report');
  go('analyzing');
  try {
    const r = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'reviews', reviews: list.map(t => t.slice(0, 500)) }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok && Array.isArray(j.marks)) {
      const full = splitReviews(state.reviews);
      state.rvAi = { marks: full.map((_, i) => j.marks[i] || null) };
    }
  } catch {}
  save(); go('report');
}

const usedQuotes = new Set();
// Не повторяем одну цитату под разными темами.
function pickQuote(list = []) {
  const q = list.find(x => !usedQuotes.has(x));
  if (q) usedQuotes.add(q);
  return q;
}
function plural(n) {
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? 'отзыв' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'отзыва' : 'отзывов';
  return `${n} ${w}`;
}

function compute() {
  const niche = nicheById(state.niche || 'other');
  const clients = state.clients || niche.clientsDefault;
  const check = state.check || niche.checkDefault;
  let rv = null;
  if (state.reviews) {
    const list = splitReviews(state.reviews);
    rv = state.rvAi?.marks?.length === list.length ? aggregate(list, state.rvAi.marks, 'ai') : analyzeReviews(state.reviews);
  }
  // Рубли двигают только отзывы, размеченные нейросетью: правила без ИИ слишком грубые.
  const d = diagnose({ niche: niche.id, clients, check, answers: state.answers, boost: rv?.source === 'ai' ? rv.stageBoost : null });
  let acc = d.completeness;
  if (!state.clients) acc -= 10;
  if (!state.check) acc -= 10;
  if (!rv || rv.count < 5) acc -= 10;
  return { niche, clients, check, rv, d, accuracy: Math.max(10, acc) };
}

function srcLinks(ids = []) {
  const list = ids.map(id => SOURCES[id]).filter(Boolean);
  if (!list.length) return '';
  return `<p class="src">Откуда цифры: ${list.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.short)}</a>`).join(' · ')}</p>`;
}

function viewReport() {
  const { niche, clients, check, rv, d, accuracy } = compute();
  const main = d.top[0];
  const biz = state.business || 'ваш бизнес';
  // Советуем только то, где ответ показал проблему: не предлагаем онлайн-запись тем, у кого она есть.
  const fixesFor = st => {
    const all = pickFixes(st.id, d.picked, niche, state.business);
    const needed = all.filter(f => (d.picked[f.id]?.leak || 0) > 0);
    return (needed.length ? needed : all.slice(0, 1)).slice(0, 2);
  };
  const stageSources = id => [...new Set(QUESTIONS.filter(q => q.stage === id).flatMap(q => q.sources || []))];

  return `
  <section class="report">
    <div class="r-head">
      <p class="eyebrow">Экспресс-диагностика · ${esc(niche.name)}</p>
      <h1>${esc(biz[0].toUpperCase() + biz.slice(1))}: путь клиента на <span class="idx ${scoreClass(d.index)}">${d.index}</span> из 100</h1>
      <div class="kpis">
        <div class="kpi"><span class="kpi-v">${d.total ? `${fmtRub(d.realistic[0])} – ${fmtRub(d.realistic[1])}` : '—'}</span><span class="kpi-l">реально вернуть за год, если внедрить исправления</span></div>
        <div class="kpi"><span class="kpi-v">${fmtRub(d.total)}</span><span class="kpi-l">разрыв с лучшей практикой в год, ${revShare(d.total, clients, check)} вашей выручки</span></div>
      </div>
      <p class="muted small">Главная точка потерь: <b>${main ? esc(main.name) : 'нет'}</b>. Полнота данных ${accuracy}%${accuracyNote(rv)}. Считали от ${clients.toLocaleString('ru-RU')} визитов в месяц и чека ${check.toLocaleString('ru-RU')} ₽${state.clients && state.check ? '' : ' (часть цифр типичная для сферы, вы ответили «не знаю»)'}.</p>
      <p class="muted small">Это оценка порядка величин для выбора приоритетов, а не бухгалтерский расчёт. Разрыв — сколько вы недополучаете против лучшей практики. Целиком его не закрывает никто, поэтому реалистичная цель — ${REALISTIC[0] * 100}–${REALISTIC[1] * 100}% разрыва за год (наше допущение).</p>
    </div>

    <div class="card">
      <h2>Карта пути клиента</h2>
      ${journeySvg(d.stages)}
      <div class="stages">
        ${d.stages.map(s => `
        <details class="stage ${scoreClass(s.score)}">
          <summary><span class="s-name">${esc(s.name)}</span><span class="s-bar" aria-hidden="true"><i style="width:${s.score}%"></i></span><span class="s-score">${s.score}</span><span class="s-money">${s.money ? 'разрыв ' + fmtRub(s.money) : 'без потерь'}</span></summary>
          <div class="s-body">
            <p>${esc(s.short)}. ${s.money ? 'Как посчитано: ' + esc(s.formula) + ' ≈ ' + fmtRub(s.money) + ' в год.' : 'По вашим ответам здесь всё хорошо.'}</p>
            ${QUESTIONS.filter(q => q.stage === s.id).map(q => questionFor(q, niche.id)).map(q => `<p class="ans"><span>${esc(q.text)}</span> <b>${esc(d.picked[q.id].label)}</b>${d.picked[q.id].leak > 0 ? `<br><i>Почему это важно: ${esc(q.why)}</i>` : ''}</p>`).join('')}
            ${srcLinks(stageSources(s.id))}
          </div>
        </details>`).join('')}
      </div>
    </div>

    ${rv && rv.count ? viewReviewInsights(rv) : ''}

    <div class="card ai" id="ai">${viewAi()}</div>

    ${main ? `
    <div class="card focus">
      <p class="eyebrow">Начните отсюда</p>
      <h2>${esc(main.name)}: разрыв ${fmtRub(main.money)} в год</h2>
      ${fixesFor(main).map(fixCard).join('')}
    </div>` : ''}

    ${d.top.slice(1).map(s => `
    <div class="card">
      <p class="eyebrow">Дальше</p>
      <h2>${esc(s.name)}: разрыв ${fmtRub(s.money)} в год</h2>
      ${fixesFor(s).slice(0, 1).map(fixCard).join('')}
    </div>`).join('')}

    ${main ? `
    <div class="card tools">
      <h2>Чтобы закрыть «${esc(main.name)}» системно, а не разово</h2>
      <p class="muted">Инструменты студии «Бизнес пА-новому» для этого этапа (описания с сайта студии):</p>
      <ul>${(STUDIO_TOOLS[main.id] || []).map(t => `<li><b>${esc(t.name)}</b> — ${esc(t.what)}</li>`).join('')}</ul>
    </div>` : ''}

    <div class="card cta" id="lead">
      ${state.lead ? viewLeadDone() : viewLeadForm(main)}
    </div>

    <div class="card share">
      <h2>Знаете владельца, которому это пригодится?</h2>
      <p class="muted">Перешлите ссылку: диагностика бесплатная, без регистрации, ответы не уходят никуда.</p>
      <div class="row wrap">
        <button class="btn primary" data-act="share">Переслать коллеге</button>
        <button class="btn ghost" data-act="card">Скачать карточку результата</button>
        <button class="btn ghost" data-act="copy-report">Скопировать отчёт текстом</button>
      </div>
    </div>

    <div class="card sources">
      <h2>Откуда цифры</h2>
      <p class="muted small">Коэффициенты взяты по нижней границе исследований, чтобы не преувеличивать потери. Часть исследований зарубежные, где есть российские данные, опираемся на них. Где цифры нет в исследованиях, это наше допущение, и оно помечено в пояснении к вопросу. Частота визитов по нишам и доля новых клиентов тоже допущения: открытых российских данных нет, точнее посчитает ваша CRM.</p>
      <ol>${Object.values(SOURCES).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>${s.note ? ` — ${esc(s.note)}` : ''}</li>`).join('')}</ol>
    </div>
  </section>`;
}

function revShare(total, clients, check) {
  const p = total / (clients * check * 12) * 100;
  return p < 1 ? 'меньше 1%' : `≈${Math.round(p)}%`;
}

function accuracyNote(rv) {
  const miss = [];
  if (!state.clients || !state.check) miss.push('нет точных визитов или чека');
  if (Object.keys(state.answers).length < QUESTIONS.length || QUESTIONS.some(q => q.options[state.answers[q.id]]?.unknown)) miss.push('есть «не знаю»');
  if (!rv || rv.count < 5) miss.push('нет отзывов');
  return miss.length ? `: ${miss.join(', ')}` : ': ответы, цифры и отзывы учтены';
}

function viewReviewInsights(rv) {
  usedQuotes.clear();
  const quote = q => q ? `<blockquote>«${esc(q)}»</blockquote>` : '';
  return `
  <div class="card">
    <h2>Что говорят клиенты</h2>
    <p class="muted">Разобрали ${rv.count} отзывов: ${rv.positive} тёплых, ${rv.negative} с претензией. ${rv.source === 'ai' ? 'Каждый отзыв разметила нейросеть, частые жалобы учтены в потерях этапов.' : 'Это черновая разметка по ключевым словам без нейросети: она может ошибаться, поэтому на рубли не влияет.'}</p>
    <div class="two">
      <div><h3>Хвалят</h3>${rv.praises.length ? rv.praises.map(t => `<div class="topic"><b>${esc(t.name)}</b> <span class="muted">${plural(t.pos)}</span>${quote(pickQuote(t.quotes.pos))}</div>`).join('') : '<p class="muted">Явных тем похвалы не нашли.</p>'}</div>
      <div><h3>Жалуются</h3>${rv.complaints.length ? rv.complaints.map(t => `<div class="topic neg"><b>${esc(t.name)}</b> <span class="muted">${plural(t.neg)} · этап «${esc(STAGES.find(s => s.id === t.stage).name)}»</span>${quote(pickQuote(t.quotes.neg))}</div>`).join('') : '<p class="muted">Жалоб почти нет, отлично.</p>'}</div>
    </div>
    ${rv.praises[0] ? `<p class="tip">Используйте сильную сторону: «${esc(rv.praises[0].name.toLowerCase())}» — то, за что вас выбирают. Вынесите это в первую строку описания карточки и в ответы на отзывы.</p>` : ''}
  </div>`;
}

function viewAi() {
  const a = state.ai;
  if (a?.ok) return `
    <p class="eyebrow">Разбор нейросети по вашим ответам${state.reviews ? ' и отзывам' : ''}</p>
    <h2>Что видно со стороны</h2>
    <ol class="ai-list">${a.insights.map(i => `<li>${esc(i)}</li>`).join('')}</ol>
    ${a.first_step ? `<p class="tip"><b>Первый шаг завтра:</b> ${esc(a.first_step)}</p>` : ''}
    ${a.reply ? `<div class="ready"><p class="muted small">Ответ на самый тяжёлый отзыв</p><p>${esc(a.reply)}</p><button class="btn ghost small" data-copy="${esc(a.reply)}">Скопировать ответ</button></div>` : ''}`;
  return `
    <p class="eyebrow">Нейросеть</p>
    <h2>Личный разбор от ИИ</h2>
    <p class="muted">Нейросеть прочитает ваши ответы${state.reviews ? ' и отзывы' : ''}, напишет 3 вывода про ваш бизнес, первый шаг на завтра и ответ на самый тяжёлый отзыв. Имя и контакты ей не передаются.</p>
    <button class="btn primary" data-act="ai" ${a?.loading ? 'disabled' : ''}>${a?.loading ? 'Нейросеть думает, до 30 секунд…' : 'Получить разбор'}</button>
    ${a?.error ? `<p class="muted small" role="alert">${esc(a.error)}</p>` : ''}`;
}

async function runAi() {
  state.ai = { loading: true }; renderAi();
  try {
    const r = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary: summaryText(), reviews: state.reviews || '' }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) state.ai = j;
    else state.ai = { error: r.status === 503 || r.status === 404 ? 'ИИ-разбор ещё не подключён на этом сайте. Остальной отчёт посчитан по правилам и исследованиям из списка ниже.' : (j.error || 'Нейросеть не ответила, попробуйте ещё раз.') };
  } catch { state.ai = { error: 'Нет связи с сервером, попробуйте ещё раз.' }; }
  save(); renderAi();
}

function renderAi() { const el = document.getElementById('ai'); if (el) el.innerHTML = viewAi(); }

function fixCard(f) {
  return `
  <div class="fix">
    <h3>${esc(f.title)}</h3>
    <ol>${f.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    <div class="ready"><p>${esc(f.text)}</p><button class="btn ghost small" data-copy="${esc(f.text)}">Скопировать текст</button></div>
  </div>`;
}

function viewLeadForm(main) {
  return `
  <h2>Разобрать ваш бизнес лично</h2>
  <p class="muted">Эксперт студии посмотрит этот разбор и в Telegram подскажет, какой шаг даст результат первым${main ? `, начиная с этапа «${esc(main.name)}»` : ''}. Бесплатно, без обязательств.</p>
  <form id="lead-form" novalidate>
    <label class="field"><span>Как к вам обращаться?</span><input name="name" required maxlength="60" autocomplete="name"></label>
    <label class="field"><span>Telegram или телефон</span><input name="contact" required maxlength="60" placeholder="@username или +7…" autocomplete="tel"></label>
    <label class="check"><input type="checkbox" name="consent" required> <span>Согласен на обработку персональных данных для обратной связи</span></label>
    <button class="btn primary big" type="submit">Отправить разбор эксперту</button>
    <p class="muted small" id="lead-err" role="alert"></p>
  </form>`;
}

function viewLeadDone() {
  const l = state.lead;
  return `
  <h2>Готово, разбор у эксперта</h2>
  <p class="muted">${l.demo ? 'Сейчас включён демо-режим: заявка сформирована, но никуда не отправлена. Ниже то, что увидит менеджер в Telegram или CRM.' : 'Эксперт напишет вам в Telegram. Чтобы не ждать, напишите первым, разбор уже у него.'}</p>
  ${CONFIG.telegram ? `<a class="btn primary" href="https://t.me/${esc(CONFIG.telegram)}" target="_blank" rel="noopener">Написать в Telegram</a>` : ''}
  <details class="mgr" ${l.demo ? 'open' : ''}><summary>Что получает менеджер</summary><pre>${esc(l.text)}</pre></details>`;
}

// ---------- текст заявки и отчёта ----------

function leadText(name, contact) {
  const { niche, clients, check, rv, d, accuracy } = compute();
  const lines = [
    `Новая заявка с экспресс-диагностики`,
    `${name}, ${contact}`,
    `Бизнес: ${state.business || 'не указан'} · ${niche.name}`,
    `Визитов в месяц: ${clients} · чек: ${check} ₽${state.clients && state.check ? '' : ' (часть по умолчанию)'}`,
    `Индекс пути: ${d.index}/100 · разрыв ≈ ${fmtRub(d.total)} в год (${revShare(d.total, clients, check)} выручки), реально вернуть ${fmtRub(d.realistic[0])}–${fmtRub(d.realistic[1])} · полнота данных ${accuracy}%`,
    ``,
    `Этапы (балл, потери в год):`,
    ...d.stages.map(s => `· ${s.name}: ${s.score} · ${s.money ? fmtRub(s.money) : 'ок'}`),
    ``,
    `Слабые ответы:`,
    ...QUESTIONS.filter(q => d.picked[q.id].leak > 0).map(q => `· [${STAGES.find(s => s.id === q.stage).name}] ${q.text} — ${d.picked[q.id].label}`),
  ];
  if (rv && rv.count) {
    lines.push('', `Отзывы: ${rv.count} шт., жалобы: ${rv.complaints.map(t => `${t.name} (${t.neg})`).join(', ') || 'нет'}`);
  }
  if (d.top[0]) lines.push('', `Что предложить первым: ${(STUDIO_TOOLS[d.top[0].id] || []).map(t => t.name).join(' или ')}`);
  return lines.join('\n');
}

function summaryText() {
  return leadText('', '').split('\n').filter((l, i) => i !== 1).join('\n');
}

function reportText() {
  const { d } = compute();
  return [`Мой путь клиента: ${d.index}/100, потери ≈ ${fmtRub(d.total)} в год.`, ...d.stages.map(s => `${s.name}: ${s.score}/100${s.money ? ', −' + fmtRub(s.money) : ''}`), '', `Проверить свой бизнес: ${location.origin}${location.pathname}`].join('\n');
}

// ---------- карточка для пересылки ----------

function drawCard() {
  const { d } = compute();
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
  const g = c.getContext('2d');
  g.fillStyle = '#15100d'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#ff8a2a'; g.font = '600 34px Manrope, sans-serif'; g.fillText('ПУТЬ КЛИЕНТА · ЭКСПРЕСС-ДИАГНОСТИКА', 80, 120);
  g.fillStyle = '#f3ece4'; g.font = '600 92px "Cormorant Garamond", serif';
  g.fillText('Мой бизнес теряет', 80, 260); g.fillText('клиентов здесь:', 80, 360);
  d.stages.forEach((s, i) => {
    const y = 460 + i * 80;
    g.fillStyle = '#b5a798'; g.font = '500 34px Manrope, sans-serif'; g.fillText(s.name, 80, y + 30);
    g.fillStyle = '#2a211b'; g.fillRect(470, y, 420, 36);
    g.fillStyle = s.score >= 75 ? '#9fb98a' : s.score >= 45 ? '#d9b27c' : '#ff8a2a';
    g.fillRect(470, y, 420 * s.score / 100, 36);
    g.fillStyle = '#f3ece4'; g.fillText(String(s.score), 920, y + 30);
  });
  g.fillStyle = '#f3ece4'; g.font = '600 40px Manrope, sans-serif'; g.fillText(`Индекс ${d.index}/100 · проверь свой за 3 минуты`, 80, 1000);
  const a = document.createElement('a'); a.download = 'put-klienta.png'; a.href = c.toDataURL('image/png'); a.click();
}

// ---------- рендер и события ----------

function render() {
  document.getElementById('restart').hidden = state.step === 'start';
  const views = { start: viewStart, profile: viewProfile, stage: viewStage, reviews: viewReviews, analyzing: viewAnalyzing, report: viewReport };
  app.innerHTML = (views[state.step] || viewStart)();
  if (state.step === 'reviews') updateCount();
}

function updateCount() {
  const el = document.getElementById('rv-count');
  const ta = document.getElementById('reviews');
  if (!el || !ta) return;
  const n = ta.value.trim() ? analyzeReviews(ta.value).count : 0;
  el.textContent = n ? `Нашли отзывов: ${n}` : '';
}

document.addEventListener('input', e => {
  if (e.target.id === 'business') { state.business = e.target.value.trim(); save(); }
  if (e.target.id === 'reviews') { state.reviews = e.target.value; save(); updateCount(); }
});

document.addEventListener('click', async e => {
  const b = e.target.closest('button, a[data-go]');
  if (!b) return;
  if (b.dataset.go) { e.preventDefault(); if (b.dataset.go === 'start') { Object.assign(state, fresh()); } go('start'); return; }
  if (b.dataset.copy) return copy(b.dataset.copy);
  if (b.dataset.niche) { state.niche = b.dataset.niche; save(); render(); return; }
  if (b.dataset.clients !== undefined) { state.clients = +b.dataset.clients; save(); render(); return; }
  if (b.dataset.check !== undefined) { state.check = +b.dataset.check; save(); render(); return; }
  if (b.dataset.q) {
    state.answers[b.dataset.q] = +b.dataset.i; save(); render();
    const next = document.querySelector('[data-act="stage-next"]:not([disabled])');
    if (next) next.focus({ preventScroll: true });
    return;
  }
  switch (b.dataset.act) {
    case 'begin': return go('profile');
    case 'demo': return demo();
    case 'profile-next': state.stageIdx = 0; return go('stage');
    case 'stage-back': if (state.stageIdx === 0) return go('profile'); state.stageIdx--; return go('stage');
    case 'stage-next': if (state.stageIdx === 5) return go('reviews'); state.stageIdx++; return go('stage');
    case 'reviews-back': state.stageIdx = 5; return go('stage');
    case 'reviews-skip': state.reviews = ''; state.ai = null; state.lead = null; return go('report');
    case 'reviews-next': state.ai = null; state.lead = null; return analyzeAndReport();
    case 'reviews-demo': state.reviews = DEMO_REVIEWS; save(); render(); return;
    case 'share': return share();
    case 'card': return drawCard();
    case 'copy-report': return copy(reportText());
    case 'ai': return runAi();
  }
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'lead-form') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const name = String(f.get('name') || '').trim(), contact = String(f.get('contact') || '').trim();
  const err = document.getElementById('lead-err');
  if (!name || !contact) { err.textContent = 'Заполните имя и контакт.'; return; }
  if (!f.get('consent')) { err.textContent = 'Нужно согласие на обработку данных.'; return; }
  const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Отправляем…';
  const text = leadText(name, contact);
  let demoMode = true;
  try {
    const r = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, contact, text, index: compute().d.index }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) demoMode = !!j.demo;
    else if (!r.ok && r.status !== 404) throw new Error(j.error || 'Ошибка отправки');
  } catch (x) {
    if (!/Failed to fetch|NetworkError|404/.test(String(x))) { err.textContent = 'Не получилось отправить. Попробуйте ещё раз.'; btn.disabled = false; btn.textContent = 'Отправить разбор эксперту'; return; }
  }
  state.lead = { demo: demoMode, text }; save(); render();
  document.getElementById('lead')?.scrollIntoView({ block: 'start' });
});

async function share() {
  const url = location.origin + location.pathname;
  const text = 'Нашёл диагностику: за 3 минуты показывает, на каком этапе бизнес теряет клиентов и сколько это в рублях, с готовыми текстами. Бесплатно и без регистрации.';
  if (navigator.share) { try { await navigator.share({ title: 'Путь клиента', text, url }); return; } catch {} }
  copy(`${text}\n${url}`);
}

function demo() {
  Object.assign(state, fresh(), {
    niche: 'beauty', business: 'Студия «Лён»', clients: 270, check: 2000,
    answers: { rating: 1, replies: 1, speed: 2, booking: 0, upsell: 1, packs: 2, after: 2, lost: 2, ask: 1, friend: 2, signature: 1, complaint: 1 },
    reviews: DEMO_REVIEWS,
  });
  analyzeAndReport();
}

render();
