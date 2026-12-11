// Обезличивание текста перед отправкой нейросети. Работает в браузере, до любого запроса.
// Убирает телефоны, почту, ссылки, ники и слова с большой буквы внутри предложения (обычно это имена).

const KEEP = new Set(['Яндекс', 'Яндекса', 'Яндексе', 'ВКонтакте', 'Телеграм', 'Telegram', 'WhatsApp', 'Instagram', 'VK', 'MAX', 'Москва', 'Москве', 'Петербург', 'Петербурге', 'ТО', 'Карты', 'Картах', 'Карт', 'Картами', 'Бизнес', 'Бизнесе', 'Директ', 'Директе', 'Авито', 'Ozon', 'Сбер', 'Т-Банк']);

export function anonymize(text) {
  let t = String(text || '');
  t = t.replace(/(https?:\/\/|www\.)\S+/gi, m => '[ссылка]' + (m.match(/[.,!?;:)]+$/)?.[0] || ''));
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[почта]');
  t = t.replace(/@[A-Za-z0-9_]{3,}/g, '[ник]');
  t = t.replace(/\+?\d[\d\s()-]{8,}\d/g, m => (m.replace(/\D/g, '').length >= 10 ? '[телефон]' : m));
  // Кириллические слова с большой буквы не в начале предложения считаем именами.
  // Латиницу не трогаем: это почти всегда бренды и мессенджеры (WhatsApp, Telegram), а не имена.
  t = t.replace(/(^|[.!?…]\s+|\n)|([A-Za-zА-ЯЁа-яё]+)/g, (m, start, word, off, all) => {
    if (start !== undefined) return start;
    if (!/^[А-ЯЁ][а-яё]+$/.test(word)) return word;
    const before = all.slice(Math.max(0, off - 3), off);
    if (off === 0 || /[.!?…«"(]\s*$/.test(before) || /^\s*$/.test(all.slice(0, off))) return word;
    return KEEP.has(word) ? word : '[имя]';
  });
  return t;
}
