// Собирает src/expectationsData.js из data/maps/<ниша>.json — один формат для всех ниш.
// Запуск: node scripts/build-maps.mjs. Новая ниша = новый JSON-файл, код интерфейса не меняется.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = new URL('../data/maps/', import.meta.url);
const maps = {}, questions = {};
for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const id = f.replace(/\.json$/, '');
  const d = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  maps[id] = { expectations: d.expectations };
  if (d.questions?.length) questions[id] = d.questions;
}
const head = `// Сгенерировано scripts/build-maps.mjs из data/maps/*.json — правьте JSON, не этот файл.
// Каждый источник открыт, цифры взяты со страницы; у доказательства страна, выборка, период, что измерили,
// тип данных и in_niche (измерено ли именно в этой нише). Описание полей — в src/expectations.js.
`;
writeFileSync(new URL('../src/expectationsData.js', import.meta.url),
  `${head}export const NICHE_MAPS = ${JSON.stringify(maps, null, 1)};\n\nexport const NICHE_QUESTIONS = ${JSON.stringify(questions, null, 1)};\n`);
console.log('maps:', Object.keys(maps).join(', '));
