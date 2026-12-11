// Обезличивание текста перед отправкой нейросети. Работает в браузере, до любого запроса.
// Убирает телефоны, почту, ссылки, ники и слова с большой буквы внутри предложения (обычно это имена).

const KEEP = new Set(['Яндекс', 'Яндекса', 'Яндексе', 'ВКонтакте', 'Телеграм', 'Telegram', 'WhatsApp', 'Instagram', 'VK', 'MAX', 'Москва', 'Москве', 'Петербург', 'Петербурге', 'ТО']);

export function anonymize(text) {
  let t = String(text || '');
  t = t.replace(/(https?:\/\/|www\.)\S+/gi, m => '[ссылка]' + (m.match(/[.,!?;:)]+$/)?.[0] || ''));
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[почта]');
  t = t.replace(/@[A-Za-z0-9_]{3,}/g, '[ник]');
  t = t.replace(/\+?\d[\d\s()-]{8,}\d/g, m => (m.replace(/\D/g, '').length >= 10 ? '[телефон]' : m));
  // Слова с большой буквы не в начале предложения считаем именами.
  t = t.replace(/(^|[.!?…]\s+|\n)|([А-ЯЁA-Z][а-яёa-z]+)/g, (m, start, word, off, all) => {
    if (start !== undefined) return start;
    const before = all.slice(Math.max(0, off - 3), off);
    if (off === 0 || /[.!?…«"(]\s*$/.test(before) || /^\s*$/.test(all.slice(0, off))) return word;
    return KEEP.has(word) ? word : '[имя]';
  });
  return t;
}
