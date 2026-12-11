// Проверка ответа нейросети до того, как его увидит владелец.
// Модель отдаёт три разных вида утверждений, и каждый проверяется отдельно:
//   facts      — факт из анкеты, обязательно со ссылкой на вопрос (ref), который есть во входных данных;
//                по желанию principle — id записи базы «Как это делают лучшие», только из присланного списка;
//   quotes     — цитата из отзыва, обязана дословно встречаться в отправленных отзывах;
//   hypotheses — догадка, показывается с пометкой «гипотеза».
// Запрещено обещать деньги и результат, а в ответе клиенту — придумывать бонусы и уже сделанные действия.
// Если после проверки не осталось ни одного подтверждённого факта, ответ считается неподтверждённым.

const MONEY = /(\d[\d\s.,]*\s*(₽|руб|тыс|млн|%))|(рубл)|(закро\w* .*разрыв)|(вернёт|принесёт|даст)\s+(вам\s+)?(\d|до\s+\d)/i;
const REPLY_PROMISE = /(бонус|скидк|подар|компенс|бесплатн|за наш сч|верн[её]м деньги|возврат денег|уже\s+(разобрал|разобрались|разбира|провел|поговорил|наказ|уволил|исправил|принял)|разбираемся|провели беседу|приняли меры|сотрудник\w* (наказан|уволен))/i;

export const SAFE_REPLY = 'Здравствуйте! Спасибо, что написали, нам жаль, что визит оставил такое впечатление. Пожалуйста, напишите нам в личные сообщения или позвоните: хотим узнать подробности и предложить решение.';

const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"“”„]/g, '').replace(/\s+/g, ' ').trim();
const clip = (s, n = 400) => String(s || '').slice(0, n).trim();

export function guardAnswer(data, { answerIds = [], reviews = [], principleIds = [] } = {}) {
  const flags = [];
  const ids = new Set(answerIds);
  const corpus = reviews.map(norm);
  const pids = new Set(principleIds);

  const facts = [];
  for (const f of Array.isArray(data?.facts) ? data.facts : []) {
    const text = clip(f?.text), ref = String(f?.ref || '');
    if (!text) continue;
    if (!ids.has(ref)) { flags.push(`факт без ссылки на ответ анкеты: «${text.slice(0, 60)}»`); continue; }
    if (MONEY.test(text)) { flags.push('факт с рублями или процентами убран'); continue; }
    let principle = String(f?.principle || '');
    if (principle && !pids.has(principle)) { flags.push(`ссылка на принцип, которого нет в базе: ${principle.slice(0, 40)}`); principle = ''; }
    facts.push(principle ? { text, ref, principle } : { text, ref });
  }

  const quotes = [];
  for (const q of Array.isArray(data?.quotes) ? data.quotes : []) {
    const text = clip(q?.text, 300);
    if (!text) continue;
    if (text.length < 8 || !corpus.some(r => r.includes(norm(text)))) { flags.push(`цитаты нет в отзывах: «${text.slice(0, 60)}»`); continue; }
    quotes.push({ text, note: clip(q?.note, 200) });
  }

  const hypotheses = [];
  for (const h of Array.isArray(data?.hypotheses) ? data.hypotheses : []) {
    const text = clip(typeof h === 'string' ? h : h?.text);
    if (!text) continue;
    if (MONEY.test(text)) { flags.push('гипотеза с рублями или процентами убрана'); continue; }
    hypotheses.push(text);
  }

  let first_step = clip(data?.first_step, 300);
  if (first_step && MONEY.test(first_step)) { flags.push('первый шаг обещал деньги, заменён'); first_step = ''; }

  let reply = clip(data?.reply, 900);
  let replySafe = false;
  if (reviews.length && (!reply || REPLY_PROMISE.test(reply) || MONEY.test(reply))) {
    if (reply) flags.push('ответ клиенту обещал то, чего бизнес не делал, заменён шаблоном');
    reply = SAFE_REPLY; replySafe = true;
  }
  if (!reviews.length) reply = '';

  const verified = facts.length > 0;
  if (!verified) flags.push('нет ни одного факта со ссылкой на анкету');
  return { verified, facts: facts.slice(0, 3), quotes: quotes.slice(0, 3), hypotheses: hypotheses.slice(0, 2), first_step, reply, replySafe, flags };
}
