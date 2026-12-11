// База «Как это делают лучшие»: исследования, практики сильных компаний и подходы экспертов.
// Данные — в knowledgeData.js, здесь отрасль каждой записи и выборка.
// type: research — исследование; practice — практика компании; expert — подход эксперта.
//
// Правило выдачи: запись из своей отрасли идёт первой; общая для всех местных услуг — второй;
// запись из чужой отрасли (стоматология, фитнес, банк, приложения) показывается только как
// явно помеченный контекст и никогда не служит основным доказательством для ниши.
import { KNOWLEDGE } from './knowledgeData.js';

export { KNOWLEDGE };

export const TYPE_LABEL = { research: 'Исследование', practice: 'Как делает компания', expert: 'Подход эксперта' };

// Где измерено: подпись и ниши анкеты, к которым запись относится напрямую. 'all' — все местные услуги.
export const INDUSTRY = {
  luca_yelp_rating_revenue: ['рестораны, США', ['food']],
  brightlocal_consumer_review_survey_2026: ['местный бизнес, опрос в США', ['all']],
  proserpio_zervas_management_responses: ['отели', []],
  wu_ye_chu_positive_vs_negative_replies: ['отели', []],
  oldroyd_short_life_of_leads: ['заявки B2B-компаний, США', []],
  ceb_gartner_customer_effort: ['клиентский сервис крупных компаний', []],
  zocdoc_after_hours_booking: ['медицина, США', ['clinic', 'dental']],
  yandex_good_place_rating: ['все услуги на Яндекс Картах, Россия', ['all']],
  '2gis_blue_check_replies': ['все услуги в 2ГИС, Россия', ['all']],
  airbnb_response_rate_standard: ['аренда жилья', []],
  yandex_maps_online_booking_button: ['все услуги на Яндекс Картах, Россия', ['all']],
  meyer_guidara_service_recovery: ['рестораны', ['food']],
  ehrenberg_bass_physical_availability: ['маркетинг брендов', []],
  cialdini_social_proof_reviews: ['психология выбора', []],
  upsell_cashier_verbal_prompt: ['ресторан самообслуживания, Нидерланды', ['food']],
  best_option_first_order: ['цифровые сервисы', []],
  simon_kucher_tiers: ['ценообразование, консалтинг', []],
  prepaid_usage_drives_renewal: ['фитнес-клубы', ['fitness']],
  amazon_subscribe_and_save: ['интернет-магазин', []],
  dentist_reminder_postcard: ['стоматология', ['dental']],
  first_visit_reward_repurchase: ['розничные товары, США', []],
  duolingo_streak: ['мобильное приложение', []],
  starbucks_rewards_2026: ['сеть кофеен, США', ['food']],
  retention_profit_reichheld: ['финансовые услуги', []],
  comeback_bonus_megastudy: ['фитнес-клубы', ['fitness']],
  early_warning_visit_drop: ['фитнес-студии', ['fitness']],
  duolingo_user_states: ['мобильное приложение', []],
  referred_clients_more_valuable: ['банк', []],
  referral_contagion_reminder: ['онлайн-сервисы', []],
  referral_reward_design_friend_guaranteed: ['телеком-оператор', []],
  dropbox_two_sided_referral: ['онлайн-сервис', []],
  ask_everyone_for_review_brightlocal_2026: ['местный бизнес, опрос в США', ['all']],
  '2gis_confirmed_reviews_reply': ['все услуги в 2ГИС, Россия', ['all']],
  peak_end_rule_colonoscopy: ['медицина', ['clinic']],
  service_recovery_paradox_learning: ['эксперименты с покупателями', []],
  wharton_recovery_new_peak: ['гостеприимство', []],
  heath_power_of_moments_popsicle: ['отель', []],
  guidara_unreasonable_hospitality: ['ресторан высокой кухни', ['food']],
};

const CONF = { high: 0, medium: 1, low: 2 };

// Насколько запись подходит нише: niche — измерена в ней; all — общая для местных услуг; context — чужая отрасль.
export function fitFor(k, nicheId) {
  const [label, niches] = INDUSTRY[k.id] || ['отрасль не указана', []];
  const fit = niches.includes(nicheId) ? 'niche' : niches.includes('all') ? 'all' : 'context';
  return { fit, industry: label };
}

const FIT_ORDER = { niche: 0, all: 1, context: 2 };

// Записи к вопросу с учётом ниши. Каждая запись возвращается с полями fit и industry.
export function forQuestion(qid, n = 2, nicheId = 'other') {
  return KNOWLEDGE.filter(k => k.questions.includes(qid))
    .map(k => ({ ...k, ...fitFor(k, nicheId) }))
    .sort((a, b) => FIT_ORDER[a.fit] - FIT_ORDER[b.fit] || (CONF[a.confidence] ?? 3) - (CONF[b.confidence] ?? 3))
    .slice(0, n);
}

export function byId(id) {
  return KNOWLEDGE.find(k => k.id === id) || null;
}
