import { STAGES, NICHES, QUESTIONS, CLIENT_RANGES, NEW_RANGES, CHECK_RANGES, STUDIO_TOOLS, questionFor, questionsFor, CHECK_LEGEND } from './src/data.js';
import { diagnose, nicheById, fmtRub } from './src/score.js';
import { analyzeReviews, splitReviews, aggregate } from './src/reviews.js';
import { pickFixes } from './src/fixes.js';
import { SOURCES } from './src/sources.js';
import { DEMO_REVIEWS } from './src/demo.js';
import { CONFIG } from './src/config.js';
import { anonymize } from './src/privacy.js';
import { forQuestion, byId, TYPE_LABEL } from './src/knowledge.js';
import { KIND_LABEL } from './src/priorities.js';

const app = document.getElementById('app');
const KEY = 'put-klienta-v2';
const state = load() || fresh();
if (state.ai?.loading) state.ai = null;
let leadMode = null; // demo | live | unavailable — спрашиваем у сервера, не угадываем

function fresh() {
  return { step: 'start', demo: false, niche: null, business: '', visits: null, newClients: null, check: null, answers: {}, stageIdx: 0, reviews: '', rvAi: null, ai: null, lead: null, showMgr: false };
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
    <h1>Короткая самопроверка: <em>где теряются клиенты</em> на пути к вам</h1>
    <p class="lead">12–14 вопросов по шести этапам пути клиента, с вопросами под вашу нишу. На выходе одно действие на завтра с готовым текстом, слабые этапы и, если вы знаете свои цифры, оценка в рублях с видимым расчётом. Это разминка перед «Анализом клиентского пути», который студия делает вместе с вами.</p>
    <div class="hero-actions">
      <button class="btn primary big" data-act="begin">Пройти за 3 минуты</button>
      <button class="btn ghost" data-act="demo">Пример на выдуманном салоне</button>
    </div>
    <ul class="facts">
      <li><b>Без регистрации</b>ответы хранятся только в вашем браузере</li>
      <li><b>Можно «не знаю»</b>тогда этап не считаем в рублях и говорим, что узнать</li>
      <li><b>Без натяжек</b>что измерено в исследованиях, а что допущение, помечено</li>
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
    return `<g class="jdot ${cls}"><circle cx="${p.x}" cy="${p.y}" r="9"/><text x="${p.x}" y="${p.y + (p.i % 2 ? -22 : 34)}" text-anchor="middle">${esc(p.s.name)}</text>${st ? `<text class="jval" x="${p.x}" y="${p.y + (p.i % 2 ? -40 : 52)}" text-anchor="middle">${st.score ?? '?'}</text>` : ''}</g>`;
  };
  return `<svg class="journey" viewBox="0 0 ${w} ${h}" role="img" aria-label="Путь клиента: ${STAGES.map(s => s.name).join(', ')}">
    <path d="${path}" class="jline"/>${pts.map(dot).join('')}</svg>`;
}

function scoreClass(v) { return v === null || v === undefined ? 'none' : v >= 75 ? 'good' : v >= 45 ? 'mid' : 'bad'; }

function viewProfile() {
  const chips = (name, list, cur) => list.map(o => `<button class="chip" role="radio" aria-checked="${cur === o.value}" data-${name}="${o.value}">${esc(o.label)}</button>`).join('')
    + `<button class="chip soft" role="radio" aria-checked="${cur === 0}" data-${name}="0">не знаю</button>`;
  const ready = state.niche && state.visits !== null && state.newClients !== null && state.check !== null;
  return `
  <section class="card step">
    ${progress(0)}
    <h2>Расскажите о бизнесе</h2>
    <p class="muted">Цифры нужны только для оценки в рублях. Не знаете — выберите «не знаю»: подставлять «типичные» числа мы не будем, просто скажем, что посчитать.</p>
    <fieldset><legend>Сфера</legend><div class="chips wrap" role="radiogroup">
      ${NICHES.map(x => `<button class="chip" role="radio" aria-checked="${state.niche === x.id}" data-niche="${x.id}">${esc(x.name)}</button>`).join('')}
    </div></fieldset>
    <fieldset><legend>Сколько визитов (чеков) в месяц, всего?</legend><div class="chips" role="radiogroup">${chips('visits', CLIENT_RANGES, state.visits)}</div></fieldset>
    <fieldset><legend>Из них сколько новых клиентов (пришли впервые)?</legend><div class="chips" role="radiogroup">${chips('new', NEW_RANGES, state.newClients)}</div></fieldset>
    <fieldset><legend>${esc(CHECK_LEGEND[state.niche] || 'Средний чек одного визита?')}</legend><div class="chips" role="radiogroup">${chips('check', CHECK_RANGES, state.check)}</div></fieldset>
    <label class="field"><span>Название бизнеса <i>(по желанию, только для текстов на этой странице, никуда не отправляется)</i></span>
      <input id="business" maxlength="60" value="${esc(state.business)}" placeholder="например, Студия «Лён»"></label>
    <div class="row end">
      <button class="btn primary" data-act="profile-next" ${ready ? '' : 'disabled'}>Дальше</button>
    </div>
  </section>`;
}

function progress(idx) {
  const steps = ['О бизнесе', ...STAGES.map(s => s.name), 'Отзывы'];
  return `<ol class="progress" aria-label="Шаги">${steps.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}" ${i === idx ? 'aria-current="step"' : ''}><span>${esc(s)}</span></li>`).join('')}</ol>`;
}

function viewStage() {
  const stage = STAGES[state.stageIdx];
  const qs = questionsFor(state.niche).filter(q => q.stage === stage.id);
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
          ${q.options.some(o => o.unknown) ? '' : `<button class="opt" role="radio" aria-checked="${state.answers[q.id] === -1}" data-q="${q.id}" data-i="-1">не знаю</button>`}
        </div>
      </fieldset>`).join('')}
    <div class="row between">
      <button class="btn ghost" data-act="stage-back">Назад</button>
      <button class="btn primary" data-act="stage-next" ${done ? '' : 'disabled'}>${state.stageIdx === 5 ? 'К отзывам' : 'Дальше'}</button>
    </div>
  </section>`;
}

function anonReviews() {
  return splitReviews(state.reviews || '').slice(0, 60).map(t => anonymize(t).slice(0, 500));
}

function viewReviews() {
  const sample = state.reviews ? anonReviews().slice(0, 3) : [];
  return `
  <section class="card step">
    ${progress(7)}
    <p class="eyebrow">По желанию</p>
    <h2>Вставьте отзывы о себе</h2>
    <p class="muted">Откройте свою карточку на Яндекс Картах или в 2ГИС, выделите отзывы и скопируйте сюда как есть. Покажем, за что вас хвалят и на что жалуются.</p>
    <label class="field"><span class="sr">Текст отзывов</span>
      <textarea id="reviews" rows="9" placeholder="Вставьте сюда 10–50 отзывов">${esc(state.reviews)}</textarea></label>
    <div class="row between wrap">
      ${['beauty', 'other'].includes(state.niche) ? '<button class="btn ghost small" data-act="reviews-demo">Вставить выдуманные отзывы салона</button>' : '<span></span>'}
      <span class="muted small" id="rv-count"></span>
    </div>
    <div class="tip small">
      <b>Что уйдёт нейросети, если нажать «Разобрать нейросетью».</b> Только текст отзывов. До отправки браузер убирает имена, телефоны, почту, ники и ссылки. Название бизнеса и ваши цифры не отправляются. Ничего не хранится.
      ${sample.length ? `<details><summary>Посмотреть, как это выглядит</summary><ol>${sample.map(t => `<li>${esc(t)}</li>`).join('')}</ol></details>` : ''}
    </div>
    <div class="row between wrap">
      <button class="btn ghost" data-act="reviews-back">Назад</button>
      <div class="row wrap">
        <button class="btn ghost" data-act="reviews-skip">Пропустить</button>
        <button class="btn ghost" data-act="reviews-rules">Без нейросети</button>
        <button class="btn primary" data-act="reviews-ai">Разобрать нейросетью</button>
      </div>
    </div>
  </section>`;
}

function viewAnalyzing() {
  return `<section class="card step"><p class="eyebrow">Почти готово</p><h2>Нейросеть читает ваши отзывы</h2><p class="muted">Размечаем каждый отзыв: похвала или жалоба и о чём именно. Обычно это 10–20 секунд.</p></section>`;
}

async function analyzeAndReport(useAi) {
  state.rvAi = null; state.ai = null; state.lead = null; state.showMgr = false;
  const list = anonReviews();
  if (!list.length || !useAi) return go('report');
  go('analyzing');
  try {
    const r = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'reviews', reviews: list }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok && Array.isArray(j.marks)) state.rvAi = { marks: splitReviews(state.reviews).map((_, i) => j.marks[i] || null) };
    else state.rvAi = { failed: true };
  } catch { state.rvAi = { failed: true }; }
  save(); go('report');
}

const usedQuotes = new Set();
function pickQuote(list = []) {
  const q = list.find(x => !usedQuotes.has(x));
  if (q) usedQuotes.add(q);
  return q;
}
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  return `${n} ${m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many}`;
}

function compute() {
  const niche = nicheById(state.niche || 'other');
  const answers = Object.fromEntries(Object.entries(state.answers).filter(([, v]) => v >= 0));
  let rv = null;
  if (state.reviews) {
    const list = splitReviews(state.reviews);
    rv = state.rvAi?.marks?.length === list.length ? aggregate(list, state.rvAi.marks, 'ai') : analyzeReviews(state.reviews);
  }
  const d = diagnose({ niche: niche.id, visits: state.visits || null, newClients: state.newClients || null, check: state.check || null, answers, reviews: rv });
  return { niche, rv, d };
}

// Исправления этапа: только по вопросам, где ответ показал проблему.
function fixesFor(st, d, niche) {
  return pickFixes(st.id, d.picked, niche, state.business).filter(f => (d.picked[f.id]?.leak || 0) > 0);
}

function evidence(ids = []) {
  const list = ids.map(id => SOURCES[id]).filter(Boolean);
  if (!list.length) return '';
  const measured = list.filter(s => s.measured);
  return `${measured.length ? `<ul class="src">${measured.map(s => `<li>Что измерили: ${esc(s.measured)} · где: ${esc(s.where)} · <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.short)}</a></li>`).join('')}</ul>` : ''}
    <p class="src">Источники: ${list.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.short)}</a>`).join(' · ')}</p>`;
}

// Карточка записи базы: кто, что доказано, как делают лучшие, что сделать вам.
function bestCard(k, compact = false) {
  return `<div class="best">
    <p class="best-h"><span class="best-type">${esc(TYPE_LABEL[k.type] || '')}</span> ${esc(k.who)}, ${esc(k.year)}</p>
    ${k.fit === 'context' ? `<p class="ctx">Контекст из другой отрасли (${esc(k.industry)}): объясняет механизм, но не доказывает, что у вас будет так же.</p>` : k.industry ? `<p class="muted small">Где измерено: ${esc(k.industry)}</p>` : ''}
    <p><b>${esc(k.principle)}</b></p>
    ${compact ? '' : `<p class="muted small">Где и как проверено: ${esc(k.evidence)}</p>`}
    <p><i>Как делают лучшие:</i> ${esc(k.how_best_do_it)}</p>
    <p><i>Что сделать вам:</i> ${esc(k.action)}</p>
    <p class="src"><a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.title)}</a>${k.recent_url ? ` · <a href="${esc(k.recent_url)}" target="_blank" rel="noopener">подтверждение ${esc(k.recent_year)}</a>` : ''}</p>
  </div>`;
}

function evidenceLine(e) {
  return `<li><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.publisher || e.title)}, ${esc(e.year)}</a> · ${esc(e.country)} · ${esc(KIND_LABEL[e.kind] || e.kind)}${e.sample ? ` · ${esc(e.sample)}` : ''}${e.period ? `, ${esc(e.period)}` : ''}. ${esc(e.measured)}${e.transfer ? ` <i class="muted">Переносимость: ${esc(e.transfer)}</i>` : ''}</li>`;
}

function seenBlock(p) {
  const lines = p.seen.map(x => `<li>${esc(x.question)} — <b>${esc(x.answer)}</b>${x.gap === 2 ? ' · большой разрыв' : x.gap === 1 ? ' · частичный разрыв' : x.gap === 0 ? ' · в порядке' : ' · нет данных'}</li>`);
  if (p.reviews?.neg) lines.push(`<li>В отзывах: ${plural(p.reviews.neg, 'жалоба', 'жалобы', 'жалоб')} на тему «${esc(p.reviews.names.join('», «'))}» из ${p.reviews.count}${p.reviews.quote ? `: «${esc(p.reviews.quote)}»` : ''}${p.gapFrom === 'reviews' ? ' — по ответам всё в порядке, но отзывы говорят другое' : ''}</li>`);
  return `<ul class="seen">${lines.join('')}</ul>`;
}

function priorityCard(p, i, pr) {
  const imp = p.importance === 'high' ? 'высокая важность для клиентов ниши' : p.importance === 'medium' ? 'средняя важность для клиентов ниши' : p.importance === 'hypothesis' ? 'гипотеза' : 'общая самопроверка';
  const sup = p.support === 'data' ? '<p class="sup ok">Подтверждено данными по вашей нише</p>' : p.support === 'hypothesis' ? '<p class="sup hyp">Гипотеза: прямых данных по вашей нише нет, проверьте на своих цифрах</p>' : '';
  return `
  <article class="prio ${p.status}">
    <p class="eyebrow">Приоритет ${i + 1} · ${p.status === 'measure' ? 'сначала измерить' : p.gap === 2 ? 'большой разрыв' : 'частичный разрыв'} · ${esc(imp)}</p>
    <h3>${esc(p.title)}</h3>
    ${sup}
    <dl class="flow">
      <dt>Чего ждут клиенты</dt><dd>${esc(p.client_view || p.title)}</dd>
      <dt>Что видно у вас</dt><dd>${seenBlock(p)}${p.status === 'measure' ? '<p class="muted small">Вы ответили «не знаю». Это не штраф: сначала узнайте, как на самом деле.</p>' : ''}</dd>
      <dt>Что сделать</dt><dd>${esc(p.action)}${p.text ? `<div class="ready"><p>${esc(p.text)}</p><button class="btn ghost small" data-copy="${esc(p.text)}">Скопировать текст</button></div>` : ''}</dd>
      <dt>Как измерить через неделю</dt><dd>${esc(p.metric || '')}</dd>
    </dl>
    ${p.evidence.length || p.importance_basis ? `<details class="why"><summary>На чём это держится</summary>
      ${p.importance_basis ? `<p class="small">${esc(p.importance_basis)}</p>` : ''}
      ${p.evidence.length ? `<ul class="src">${p.evidence.map(evidenceLine).join('')}</ul>` : ''}
      ${p.context_note ? `<p class="ctx">Контекст из других отраслей, не доказательство: ${esc(p.context_note)}</p>` : ''}
      ${p.context.length ? p.context.map(k => bestCard(k, true)).join('') : ''}
    </details>` : p.context.length ? `<details class="why"><summary>На чём это держится</summary>${p.context.map(k => bestCard(k, true)).join('')}</details>` : ''}
  </article>`;
}

// Источник для строки «почему это первое»: российский, если есть, иначе самый надёжный по типу данных.
const KIND_ORDER = ['behavior', 'survey', 'company', 'mechanism', 'other_industry'];
function keySource(list = []) {
  return [...list].sort((a, b) => (/Россия/.test(b.country) ? 1 : 0) - (/Россия/.test(a.country) ? 1 : 0) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))[0];
}

function viewTomorrow(d) {
  const t = d.priorities.tomorrow;
  const ks = t ? keySource(t.evidence) : null;
  if (t) return `
    <div class="card focus" id="tomorrow">
      <p class="eyebrow">Действие на завтра${t.status === 'measure' ? ' · сначала измерить' : ''}</p>
      <h2>${esc(t.title)}</h2>
      <p>${esc(t.action)}</p>
      ${t.text ? `<div class="ready"><p>${esc(t.text)}</p><button class="btn ghost small" data-copy="${esc(t.text)}">Скопировать текст</button></div>` : ''}
      <p class="tip"><b>Через неделю проверьте:</b> ${esc(t.metric || '')}. Запишите цифру сегодня, чтобы было с чем сравнить.</p>
      ${t.support === 'hypothesis' ? `<p class="muted small">Почему это первое: по вашим ответам здесь ${t.status === 'gap' ? 'разрыв' : 'нет данных'}, а по подтверждённым ожиданиям ниши разрывов не видно. Это гипотеза: прямых данных, что это ожидание важно клиентам вашей ниши, нет, поэтому через неделю сверьте результат со своими цифрами.${ks ? ` Косвенно: <a href="${esc(ks.url)}" target="_blank" rel="noopener">${esc(ks.publisher || ks.title)}, ${esc(ks.year)}</a> (${esc(ks.country)}).` : ''}</p>`
      : ks ? `<p class="muted small">Почему это первое: ${t.importance === 'high' ? 'для клиентов вашей ниши это одно из главных ожиданий' : 'это ожидание клиентов вашей ниши'}${t.status === 'gap' ? ', и по вашим ответам здесь разрыв' : ', а данных у вас пока нет'}. Источник: <a href="${esc(ks.url)}" target="_blank" rel="noopener">${esc(ks.publisher || ks.title)}, ${esc(ks.year)}</a> (${esc(ks.country)}, ${esc(KIND_LABEL[ks.kind] || '')}). Остальные — в «На чём это держится».</p>` : `<p class="muted small">Почему это первое: самый большой разрыв в ваших ответах. Отраслевой базы для вашей сферы у нас нет, поэтому это общая самопроверка.</p>`}
    </div>`;
  return `
    <div class="card focus" id="tomorrow">
      <p class="eyebrow">Действие на завтра</p>
      <h2>По ответам разрывов не видно — проверьте их цифрами</h2>
      <ol>
        <li>Неделю отмечайте каждое новое сообщение и звонок: когда пришло и когда ответили.</li>
        <li>Откройте свою карточку на картах: рейтинг, сколько отзывов за 3 месяца и на сколько вы ответили.</li>
        <li>Вставьте отзывы в проверку: они часто показывают то, чего не видно изнутри.</li>
      </ol>
    </div>`;
}

function viewPriorities(d) {
  const pr = d.priorities;
  if (!pr.priorities.length) return '';
  return `
    <div class="card prios">
      <h2>${pr.priorities.length === 1 ? 'Главный приоритет' : `${pr.priorities.length} приоритета`}</h2>
      ${pr.mode === 'general' ? '<p class="tip">Для вашей сферы у нас нет проверенной отраслевой базы, поэтому это общая самопроверка: без рейтинга важности, только по разрывам в ваших ответах и отзывах.</p>' : ''}
      ${pr.priorities.map((p, i) => priorityCard(p, i, pr)).join('')}
      <details class="mgr"><summary>Как выбран порядок</summary><ol>${pr.rule.map(r => `<li>${esc(r)}</li>`).join('')}</ol>${pr.ok.length ? `<p class="small">В порядке по вашим ответам: ${esc(pr.ok.map(o => o.title).join('; '))}.</p>` : ''}</details>
    </div>`;
}

function viewStageRow(s, d, niche) {
  const qs = QUESTIONS.filter(q => q.stage === s.id).map(q => questionFor(q, niche.id));
  const ids = [...new Set(qs.flatMap(q => q.sources || []))];
  const money = s.scenario
    ? `<p><b>Сценарий, если подтянуть только этот этап: ≈ ${fmtRub(s.scenario.value)} выручки в год.</b> Как посчитано: ${esc(s.scenario.formula)}. Это потенциальная выручка, не прибыль.</p>`
    : s.missing.length ? `<p class="muted">В рублях не считаем, не хватает: ${esc(s.missing.join('; '))}.</p>`
    : '<p class="muted">По вашим ответам здесь потерь не видно.</p>';
  return `
    <details class="stage ${scoreClass(s.score)}">
      <summary><span class="s-name">${esc(s.name)}</span><span class="s-bar" aria-hidden="true"><i style="width:${s.score ?? 0}%"></i></span><span class="s-score">${s.score ?? '—'}</span><span class="s-money">${s.score === null ? 'нет данных' : s.scenario ? '≈ ' + fmtRub(s.scenario.value) : s.missing.length ? 'без рублей' : 'без потерь'}</span></summary>
      <div class="s-body">
        <p>${esc(s.short)}.</p>
        ${money}
        ${qs.map(q => {
          const opt = d.picked[q.id];
          const best = opt.leak > 0 ? forQuestion(q.id, 2, niche.id) : [];
          return `<p class="ans"><span>${esc(q.text)}</span> <b>${esc(opt.unknown ? 'не знаю' : opt.label)}</b>${opt.leak > 0 ? `<br><i>Почему это важно: ${esc(q.why)}</i><br><i class="basis">${esc(q.basis)}</i>` : ''}</p>
          ${best.length ? `<div class="bests"><p class="eyebrow">Как это делают лучшие</p>${best.map(k => bestCard(k)).join('')}</div>` : ''}`;
        }).join('')}
        ${evidence(ids)}
      </div>
    </details>`;
}

function viewReport() {
  const { niche, rv, d } = compute();
  const biz = state.business || 'Ваш бизнес';
  const main = d.main;
  const unknownCount = questionsFor(niche.id).filter(q => !(state.answers[q.id] >= 0) || q.options[state.answers[q.id]]?.unknown).length;
  return `
  <section class="report">
    <div class="r-head">
      <p class="eyebrow">Самопроверка · ${esc(niche.name)}${state.demo ? ' · <b>пример: салон и цифры выдуманы</b>' : ''}</p>
      <h1>${esc(biz)}: ${d.index !== null ? `путь клиента на <span class="idx ${scoreClass(d.index)}">${d.index}</span> из 100` : 'индекс не посчитан, мало ответов'}</h1>
      <p class="muted small">Индекс — среднее по этапам, где есть ответы (${d.knownStages} из 6). Это не оценка выручки, а то, насколько ваши ответы близки к лучшей практике.${unknownCount ? ` Ответов «не знаю»: ${unknownCount}.` : ''}</p>
    </div>

    ${viewTomorrow(d)}

    ${viewPriorities(d)}

    <div class="card">
      <h2>Шесть этапов пути: навигация по ответам</h2>
      ${journeySvg(d.stages)}
      <p class="muted small">Этапы — для навигации, приоритеты выше выбраны не по ним. Рубли у этапов — отдельные сценарии-допущения «что если подтянуть только его», не обещание. <b>Они не складываются</b>: этапы касаются одних и тех же людей. Это потенциальная выручка, не прибыль. Коэффициенты — допущения, опирающиеся на исследования; что именно там измерено, написано у каждого этапа.</p>
      <div class="stages">${d.stages.map(s => viewStageRow(s, d, niche)).join('')}</div>
    </div>

    ${rv && rv.count ? viewReviewInsights(rv) : ''}

    <div class="card ai" id="ai">${viewAi()}</div>

    <div class="card tools">
      <h2>Что дальше со студией</h2>
      <p class="muted">Эта проверка — короткая самодиагностика по вашим ответам. Студия «Бизнес пА-новому» проводит полный «Анализ клиентского пути»: смотрит на ваш бизнес глазами клиента, а не по анкете.${main ? ` Для первого приоритета («${esc(d.priorities.priorities[0]?.title || main.name)}», этап «${esc(main.name)}») у студии есть инструменты:` : ''}</p>
      ${main ? `<ul>${(STUDIO_TOOLS[main.id] || []).map(t => `<li><b>${esc(t.name)}</b> — ${esc(t.what)}</li>`).join('')}</ul>` : ''}
    </div>

    <div class="card cta" id="lead">${viewLead(main)}</div>

    <div class="card share">
      <h2>Знаете владельца, которому это пригодится?</h2>
      <p class="muted">Кнопка отправляет только ссылку на проверку: без ваших ответов и цифр.</p>
      <div class="row wrap">
        <button class="btn primary" data-act="share">Переслать ссылку</button>
        <button class="btn ghost" data-act="copy-report">Скопировать отчёт себе</button>
      </div>
      <p class="muted small">Хотите показать свой результат? <button class="linkish" data-act="card">Скачать карточку с баллами этапов</button> — на ней баллы, без рублей и названия.</p>
    </div>

    <div class="card sources">
      <h2>Откуда цифры</h2>
      <p class="muted small">Исследования ниже показывают, в какую сторону работает каждый этап. Почти все они сделаны в других нишах или странах, поэтому коэффициенты этапов — наши допущения по нижней границе, а не доказанный процент потерь для вашего бизнеса. Точнее посчитает ваша CRM.</p>
      <ol>${Object.values(SOURCES).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>${s.note ? ` — ${esc(s.note)}` : ''}</li>`).join('')}</ol>
    </div>
  </section>`;
}

function viewReviewInsights(rv) {
  usedQuotes.clear();
  const quote = q => q ? `<blockquote>«${esc(q)}»</blockquote>` : '';
  const how = rv.source === 'ai' ? 'Каждый отзыв разметила нейросеть.'
    : state.rvAi?.failed ? 'Нейросеть не ответила, поэтому это черновая разметка по ключевым словам: она может ошибаться.'
    : 'Это черновая разметка по ключевым словам без нейросети: она может ошибаться.';
  return `
  <div class="card">
    <h2>Что говорят клиенты</h2>
    <p class="muted">Разобрали ${plural(rv.count, 'отзыв', 'отзыва', 'отзывов')}: тёплых ${rv.positive}, с претензией ${rv.negative}. ${how} На баллы и рубли отзывы не влияют.</p>
    <div class="two">
      <div><h3>Хвалят</h3>${rv.praises.length ? rv.praises.map(t => `<div class="topic"><b>${esc(t.name)}</b> <span class="muted">${plural(t.pos, 'отзыв', 'отзыва', 'отзывов')}</span>${quote(pickQuote(t.quotes.pos))}</div>`).join('') : '<p class="muted">Явных тем похвалы не нашли.</p>'}</div>
      <div><h3>Жалуются</h3>${rv.complaints.length ? rv.complaints.map(t => `<div class="topic neg"><b>${esc(t.name)}</b> <span class="muted">${plural(t.neg, 'отзыв', 'отзыва', 'отзывов')} · этап «${esc(STAGES.find(s => s.id === t.stage).name)}»</span>${quote(pickQuote(t.quotes.neg))}</div>`).join('') : '<p class="muted">Жалоб почти нет.</p>'}</div>
    </div>
  </div>`;
}

// ---------- нейросеть ----------

function aiPayload() {
  const { niche, d } = compute();
  const answers = questionsFor(niche.id).map(q => {
    const i = state.answers[q.id], opt = i >= 0 ? q.options[i] : null;
    return { id: q.id, stage: STAGES.find(s => s.id === q.stage).name, question: q.text, answer: !opt || opt.unknown ? 'не знаю' : opt.label };
  });
  const pr = d.priorities.priorities;
  const priorities = pr.map(p => ({ id: p.id, title: p.title, status: p.status, action: p.action, hypothesis: p.support === 'hypothesis' }));
  // Принципы: доказательства приоритетов (своей ниши) и записи базы, все с id, чтобы проверка могла их сверить.
  const principles = [...new Map([
    ...pr.flatMap(p => p.evidence.map(e => [e.id, { id: e.id, who: `${e.publisher || e.title}, ${e.year}, ${e.country}`, principle: e.measured }])),
    ...pr.flatMap(p => p.context.map(k => [k.id, { id: k.id, who: k.who, principle: k.principle }])),
  ]).values()].slice(0, 15);
  return { mode: 'insights', niche: niche.name, priorities, answers, principles, reviews: anonReviews().slice(0, 30) };
}

function principleLabel(id) {
  const { d } = compute();
  for (const p of d.priorities.priorities) {
    const e = p.evidence.find(x => x.id === id);
    if (e) return `${e.publisher || e.title}, ${e.year}`;
  }
  const k = byId(id);
  return k ? `${k.who} — ${k.principle}` : '';
}

function viewAi() {
  const a = state.ai;
  if (a?.ok) return viewAiResult(a);
  const p = aiPayload();
  return `
    <p class="eyebrow">Нейросеть, по желанию</p>
    <h2>Второе мнение от ИИ</h2>
    <p class="muted">Нейросеть объяснит приоритеты выше простыми словами. Порядок она не меняет и новых цифр не добавляет: приоритеты выбраны кодом по исследованиям и вашим ответам. Отдельно она покажет факты из анкеты, цитаты из отзывов и гипотезы. Её ответ проверяет код: выводы без ссылки на ваш ответ, выдуманные цитаты, обещания денег и выдуманные бонусы в ответе клиенту отбрасываются.</p>
    <p class="small">Уйдёт: сфера, приоритеты, вопросы анкеты с вашими ответами, источники приоритетов${p.reviews.length ? `, ${plural(p.reviews.length, 'отзыв', 'отзыва', 'отзывов')} без имён и контактов` : ''}. Не уйдёт: название бизнеса, цифры визитов и чека, ваши контакты.</p>
    <details class="mgr"><summary>Показать, что именно отправится</summary><pre>${esc(JSON.stringify(p, null, 2))}</pre></details>
    <button class="btn primary" data-act="ai" ${a?.loading ? 'disabled' : ''}>${a?.loading ? 'Нейросеть думает, до 30 секунд…' : 'Отправить и получить разбор'}</button>
    ${a?.error ? `<p class="muted small" role="alert">${esc(a.error)}</p>` : ''}`;
}

function viewAiResult(a) {
  const { d } = compute();
  const label = id => { const q = questionsFor(state.niche).find(x => x.id === id); if (!q) return id; const i = state.answers[id], o = i >= 0 ? q.options[i] : null; return `${q.text} — ${!o || o.unknown ? 'не знаю' : o.label}`; };
  const prTitle = id => d.priorities.priorities.find(p => p.id === id)?.title || id;
  const flags = a.flags?.length ? `<details class="mgr"><summary>Что отфильтровала проверка (${a.flags.length})</summary><ul>${a.flags.map(f => `<li>${esc(f)}</li>`).join('')}</ul></details>` : '';
  if (!a.verified) return `
    <p class="eyebrow">Нейросеть</p>
    <h2>Ответ нейросети не прошёл проверку</h2>
    <p class="muted">Её выводы не опирались на ваши ответы анкеты, поэтому мы их не показываем. Ориентируйтесь на действие на завтра в начале отчёта — оно посчитано по вашим ответам.</p>
    ${a.reply ? `<div class="ready"><p class="muted small">Безопасный шаблон ответа на тяжёлый отзыв</p><p>${esc(a.reply)}</p><button class="btn ghost small" data-copy="${esc(a.reply)}">Скопировать</button></div>` : ''}
    ${flags}`;
  return `
    <p class="eyebrow">Нейросеть · ответ проверен</p>
    <h2>Второе мнение от ИИ</h2>
    <h3>Факты из ваших ответов</h3>
    <ul class="ai-list">${a.facts.map(f => `<li>${esc(f.text)}<br><i class="muted small">Опирается на ответ: ${esc(label(f.ref))}${f.principle && principleLabel(f.principle) ? ` · источник: ${esc(principleLabel(f.principle))}` : ''}</i></li>`).join('')}</ul>
    ${a.quotes.length ? `<h3>Цитаты из отзывов</h3>${a.quotes.map(q => `<blockquote>«${esc(q.text)}»</blockquote>${q.note ? `<p class="muted small">${esc(q.note)}</p>` : ''}`).join('')}` : ''}
    ${a.hypotheses.length ? `<h3>Гипотезы — проверьте сами</h3><ul class="ai-list">${a.hypotheses.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    ${a.explain?.length ? `<h3>Почему эти приоритеты</h3><ul class="ai-list">${a.explain.map(e => `<li><b>${esc(prTitle(e.priority))}.</b> ${esc(e.text)}</li>`).join('')}</ul>` : ''}
    ${a.reply ? `<div class="ready"><p class="muted small">${a.replySafe ? 'Ответ нейросети обещал лишнее, поэтому показываем безопасный шаблон ответа на тяжёлый отзыв' : 'Черновик ответа на самый тяжёлый отзыв — поправьте под себя'}</p><p>${esc(a.reply)}</p><button class="btn ghost small" data-copy="${esc(a.reply)}">Скопировать</button></div>` : ''}
    ${flags}`;
}

async function runAi() {
  const payload = aiPayload();
  state.ai = { loading: true }; renderAi();
  try {
    const r = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) state.ai = j;
    else state.ai = { error: r.status === 503 || r.status === 404 ? 'ИИ на этом сайте не подключён. Отчёт выше построен без него.' : (j.error || 'Нейросеть не ответила, попробуйте ещё раз.') };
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
    <p class="muted small">Через неделю проверьте: ${esc(f.metric)}.</p>
  </div>`;
}

// ---------- заявка ----------

async function fetchLeadMode() {
  try {
    const r = await fetch('/api/lead', { method: 'GET' });
    const j = await r.json().catch(() => ({}));
    leadMode = r.ok && ['demo', 'live'].includes(j.mode) ? j.mode : 'unavailable';
  } catch { leadMode = 'unavailable'; }
  const el = document.getElementById('lead');
  if (el) el.innerHTML = viewLead(compute().d.main);
}

function mgrPreview() {
  return `<details class="mgr" ${state.showMgr ? 'open' : ''}><summary data-act="toggle-mgr">Посмотреть, что получит менеджер</summary><pre>${esc(leadText('[ваше имя]', '[ваш Telegram или телефон]'))}</pre></details>`;
}

function viewLead(main) {
  const intro = `<h2>Разобрать ваш бизнес лично</h2>
    <p class="muted">Эксперт студии посмотрит этот разбор и в Telegram подскажет, с чего начать${main ? `, начиная с этапа «${esc(main.name)}»` : ''}. Бесплатно, без обязательств.</p>`;
  if (state.lead?.confirmed) return `
    <h2>Заявка принята</h2>
    <p class="muted">CRM студии подтвердила приём${state.lead.id ? ` (номер ${esc(state.lead.id)})` : ''}. Эксперт напишет вам в Telegram.</p>
    ${CONFIG.telegram ? `<a class="btn primary" href="https://t.me/${esc(CONFIG.telegram)}" target="_blank" rel="noopener">Написать первым в Telegram</a>` : ''}`;
  if (leadMode === null) return `${intro}<p class="muted small">Проверяем, принимает ли сайт заявки…</p>`;
  if (leadMode === 'demo') return `${intro}
    <p class="tip"><b>Демо-режим: заявка не отправляется.</b> Этот сайт — прототип, приём заявок к CRM студии ещё не подключён, поэтому контакты мы не спрашиваем. Ниже то, что увидел бы менеджер.</p>
    ${mgrPreview()}`;
  if (leadMode === 'unavailable') return `${intro}
    <p class="tip" role="alert"><b>Сервер заявок сейчас недоступен.</b> Заявку отправить нельзя, попробуйте позже.</p>
    ${mgrPreview()}`;
  return `${intro}
  <form id="lead-form" novalidate>
    <label class="field"><span>Как к вам обращаться?</span><input name="name" required maxlength="60" autocomplete="name"></label>
    <label class="field"><span>Telegram или телефон</span><input name="contact" required maxlength="60" placeholder="@username или +7…" autocomplete="tel"></label>
    <label class="check"><input type="checkbox" name="consent" required> <span>Согласен на обработку персональных данных для обратной связи</span></label>
    <button class="btn primary big" type="submit">Отправить разбор эксперту</button>
    <p class="muted small" id="lead-err" role="alert"></p>
  </form>
  ${mgrPreview()}`;
}

// ---------- тексты заявки и отчёта ----------

function stageLine(s) {
  return `· ${s.name}: ${s.score ?? 'нет данных'}${s.scenario ? ` · сценарий ≈ ${fmtRub(s.scenario.value)} в год` : ''}`;
}

function leadText(name, contact) {
  const { niche, rv, d } = compute();
  const qs = QUESTIONS.map(q => questionFor(q, niche.id));
  const lines = [
    `Заявка с самопроверки «Путь клиента»`,
    `${name}, ${contact}`,
    `Бизнес: ${state.business || 'не указан'} · ${niche.name}`,
    `Визитов в месяц: ${state.visits || 'не знает'} · новых: ${state.newClients || 'не знает'} · чек: ${state.check ? state.check + ' ₽' : 'не знает'}`,
    `Индекс: ${d.index ?? 'не посчитан'} (по ${d.knownStages} из 6 этапов)`,
    ``,
    `Этапы (балл, сценарий выручки; сценарии не складываются):`,
    ...d.stages.map(stageLine),
    ``,
    `Приоритеты (${d.priorities.mode === 'niche' ? 'по карте ожиданий ниши' : 'общая самопроверка, без отраслевого рейтинга'}):`,
    ...d.priorities.priorities.map((p, i) => `${i + 1}. ${p.title} — ${p.status === 'measure' ? 'не знает, сначала измерить' : p.gap === 2 ? 'большой разрыв' : 'частичный разрыв'}${p.support === 'hypothesis' ? ' (гипотеза, прямых данных по нише нет)' : ''}: ${p.seen.map(x => `${x.question} — ${x.answer}`).join('; ')}`),
    `Не знает: ${questionsFor(niche.id).filter(q => !(state.answers[q.id] >= 0) || q.options[state.answers[q.id]]?.unknown).map(q => q.text).join('; ') || 'нет'}`,
  ];
  if (rv && rv.count) lines.push('', `Отзывы: ${rv.count} шт., жалобы: ${rv.complaints.map(t => `${t.name} (${t.neg})`).join(', ') || 'нет'}`);
  if (d.main) lines.push('', `Первый приоритет на этапе «${d.main.name}». Что предложить: ${(STUDIO_TOOLS[d.main.id] || []).map(t => t.name).join(' или ')}`);
  return lines.join('\n');
}

function reportText() {
  const { d } = compute();
  return [`Мой путь клиента: ${d.index ?? '—'}/100.`, ...d.stages.map(stageLine), 'Сценарии этапов не складываются, это потенциальная выручка, не прибыль.', '', `Проверить свой бизнес: ${location.origin}${location.pathname}`].join('\n');
}

// ---------- карточка (добровольно, только баллы) ----------

function drawCard() {
  const { d } = compute();
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
  const g = c.getContext('2d');
  g.fillStyle = '#15100d'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#ff8a2a'; g.font = '600 34px Manrope, sans-serif'; g.fillText('ПУТЬ КЛИЕНТА · САМОПРОВЕРКА', 80, 120);
  g.fillStyle = '#f3ece4'; g.font = '600 92px "Cormorant Garamond", serif';
  g.fillText('Где мой бизнес', 80, 260); g.fillText('теряет клиентов:', 80, 360);
  d.stages.forEach((s, i) => {
    const y = 460 + i * 80;
    g.fillStyle = '#b5a798'; g.font = '500 34px Manrope, sans-serif'; g.fillText(s.name, 80, y + 30);
    g.fillStyle = '#2a211b'; g.fillRect(470, y, 420, 36);
    const v = s.score ?? 0;
    g.fillStyle = v >= 75 ? '#9fb98a' : v >= 45 ? '#d9b27c' : '#ff8a2a';
    g.fillRect(470, y, 420 * v / 100, 36);
    g.fillStyle = '#f3ece4'; g.fillText(s.score === null ? '—' : String(s.score), 920, y + 30);
  });
  g.fillStyle = '#f3ece4'; g.font = '600 40px Manrope, sans-serif'; g.fillText(`Индекс ${d.index ?? '—'}/100 · проверь свой за 3 минуты`, 80, 1000);
  const a = document.createElement('a'); a.download = 'put-klienta.png'; a.href = c.toDataURL('image/png'); a.click();
}

// ---------- рендер и события ----------

function render() {
  document.getElementById('restart').hidden = state.step === 'start';
  const views = { start: viewStart, profile: viewProfile, stage: viewStage, reviews: viewReviews, analyzing: viewAnalyzing, report: viewReport };
  app.innerHTML = (views[state.step] || viewStart)();
  if (state.step === 'reviews') updateCount();
  if (state.step === 'report' && leadMode === null) fetchLeadMode();
}

function updateCount() {
  const el = document.getElementById('rv-count');
  const ta = document.getElementById('reviews');
  if (!el || !ta) return;
  const n = ta.value.trim() ? splitReviews(ta.value).length : 0;
  el.textContent = n ? `Нашли отзывов: ${n}` : '';
}

document.addEventListener('input', e => {
  if (e.target.id === 'business') { state.business = e.target.value.trim(); save(); }
  if (e.target.id === 'reviews') { state.reviews = e.target.value; save(); updateCount(); }
});

document.addEventListener('click', async e => {
  const b = e.target.closest('button, a[data-go], summary[data-act]');
  if (!b) return;
  if (b.dataset.go) { e.preventDefault(); if (b.dataset.go === 'start') { Object.assign(state, fresh()); } go('start'); return; }
  if (b.dataset.copy) return copy(b.dataset.copy);
  if (b.dataset.niche) { state.niche = b.dataset.niche; save(); render(); return; }
  if (b.dataset.visits !== undefined) { state.visits = +b.dataset.visits; save(); render(); return; }
  if (b.dataset.new !== undefined) { state.newClients = +b.dataset.new; save(); render(); return; }
  if (b.dataset.check !== undefined) { state.check = +b.dataset.check; save(); render(); return; }
  if (b.dataset.q) {
    state.answers[b.dataset.q] = +b.dataset.i; save(); render();
    const next = document.querySelector('[data-act="stage-next"]:not([disabled])');
    if (next) next.focus({ preventScroll: true });
    return;
  }
  switch (b.dataset.act) {
    case 'begin': Object.assign(state, fresh()); return go('profile');
    case 'demo': return demo();
    case 'profile-next': state.stageIdx = 0; return go('stage');
    case 'stage-back': if (state.stageIdx === 0) return go('profile'); state.stageIdx--; return go('stage');
    case 'stage-next': if (state.stageIdx === 5) return go('reviews'); state.stageIdx++; return go('stage');
    case 'reviews-back': state.stageIdx = 5; return go('stage');
    case 'reviews-skip': state.reviews = ''; return analyzeAndReport(false);
    case 'reviews-rules': return analyzeAndReport(false);
    case 'reviews-ai': return analyzeAndReport(true);
    case 'reviews-demo': state.reviews = DEMO_REVIEWS; save(); render(); return;
    case 'toggle-mgr': state.showMgr = !state.showMgr; save(); return;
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
  const btn = e.target.querySelector('button[type=submit]');
  const reset = msg => { err.textContent = msg; btn.disabled = false; btn.textContent = 'Отправить разбор эксперту'; };
  btn.disabled = true; btn.textContent = 'Отправляем…';
  try {
    const r = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, contact, text: leadText(name, contact) }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok && j.confirmed) {
      state.lead = { confirmed: true, id: j.id || null }; save();
      document.getElementById('lead').innerHTML = viewLead(compute().d.main);
      return;
    }
    if (j.mode === 'demo') { leadMode = 'demo'; document.getElementById('lead').innerHTML = viewLead(compute().d.main); return; }
    reset(`Заявка не отправлена: ${j.error || 'сервер не подтвердил приём'}. Попробуйте ещё раз.`);
  } catch {
    reset('Заявка не отправлена: нет связи с сервером. Проверьте интернет и попробуйте ещё раз.');
  }
});

async function share() {
  const url = location.origin + location.pathname;
  const text = 'Короткая самопроверка для владельца бизнеса в сфере услуг: 12–14 вопросов о пути клиента, на выходе действие на завтра с готовым текстом. Бесплатно и без регистрации.';
  if (navigator.share) { try { await navigator.share({ title: 'Путь клиента', text, url }); return; } catch {} }
  copy(`${text}\n${url}`);
}

function demo() {
  Object.assign(state, fresh(), {
    demo: true, niche: 'beauty', business: 'Студия «Лён»', visits: 270, newClients: 50, check: 2000,
    answers: { rating: 1, replies: 1, speed: 2, booking: 0, upsell: 1, packs: 2, after: 2, lost: 2, ask: 1, friend: 2, signature: 1, complaint: 1, master_card: 1, price_upfront: 1 },
    reviews: DEMO_REVIEWS,
  });
  analyzeAndReport(true);
}

render();
