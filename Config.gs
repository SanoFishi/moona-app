// ============================================================
//  MOONA — Config.gs
//  All constants and configuration.
//  Sensitive values stored in Script Properties:
//  Extensions → Apps Script → Project Settings → Script Properties
// ============================================================

// ─── TELEGRAM ───────────────────────────────────────────────
// Store as Script Property: TELEGRAM_TOKEN
const TOKEN        = PropertiesService.getScriptProperties().getProperty('TELEGRAM_TOKEN');
const TELEGRAM_URL = `https://api.telegram.org/bot${TOKEN}/sendMessage`;

// ─── GOOGLE SHEETS ──────────────────────────────────────────
// Store as Script Property: SHEET_ID
const SHEET_ID = PropertiesService.getScriptProperties().getProperty('SHEET_ID');

// ─── ADMIN ──────────────────────────────────────────────────
// Your Telegram chat_id for admin notifications
const ADMIN_CHAT_ID = PropertiesService.getScriptProperties().getProperty('ADMIN_CHAT_ID');

// ─── STRIPE ─────────────────────────────────────────────────
const STRIPE_SECRET_KEY     = PropertiesService.getScriptProperties().getProperty('STRIPE_SECRET_KEY');
const STRIPE_WEBHOOK_SECRET = PropertiesService.getScriptProperties().getProperty('STRIPE_WEBHOOK_SECRET');
const PRICE_ID              = PropertiesService.getScriptProperties().getProperty('STRIPE_PRICE_ID');

// ─── OPENAI ─────────────────────────────────────────────────
// Store as Script Property: OPENAI_KEY
// Used in Utils.gs → callGPT()

// ─── SUBSCRIPTION SETTINGS ──────────────────────────────────
const TRIAL_DAYS = 3;          // Free trial period in days
const PRICE_USD  = 4.99;       // Monthly subscription price

// ─── BROADCAST SCHEDULE ─────────────────────────────────────
const BROADCAST_HOUR   = 8;    // Daily horoscope at 08:00 user local time
const BROADCAST_MINUTE = 0;
const TAROT_DAY        = 0;    // Sunday = 0
const TAROT_HOUR       = 19;   // Weekly tarot at 19:00 user local time

// ─── COLUMN INDEXES: Users sheet (1-based) ──────────────────
const COL = {
  CHAT_ID:      1,
  USERNAME:     2,
  LANGUAGE:     3,
  CREATED_AT:   4,
  FIRST_NAME:   5,
  BIRTH_DATE:   6,
  BIRTH_TIME:   7,
  BIRTH_PLACE:  8,
  STEP:         9,
  TIMEZONE:     10,
  SUN_SIGN:     11,
  MOON_SIGN:    12,
  RISING_SIGN:  13,
  NATAL_TEXT:   14,
  LAST_SENT_AT: 15,
  IS_ACTIVE:    16
};

// ─── COLUMN INDEXES: Subscriptions sheet (1-based) ──────────
const SUB = {
  CHAT_ID:         1,
  STATUS:          2,   // trial | active | expired | cancelled
  TRIAL_START:     3,
  TRIAL_END:       4,
  PAID_AT:         5,
  NEXT_BILLING:    6,
  STRIPE_CUSTOMER: 7,
  STRIPE_SUB_ID:   8,
  AMOUNT_USD:      9,
  CANCEL_AT:       10,
  NOTES:           11
};

// ─── COLUMN INDEXES: DailyLogs sheet (1-based) ──────────────
const LOG = {
  CHAT_ID:   1,
  SENT_DATE: 2,
  TYPE:      3,   // daily | tarot | natal
  PREVIEW:   4,
  TOKENS:    5,
  STATUS:    6,   // sent | failed | skipped
  ERROR:     7
};

// ─── i18n: All bot text in 3 languages ──────────────────────
const i18n = {
  uk: {
    langConfirm: "🇺🇦 Привіт! Я *Moona* — твій особистий астролог 🌙\n\nДля початку — як тебе звати? 👇",
    askDate:     "✨ Яке гарне ім'я, *{name}*!\n\nВведи *дату народження* у форматі: *ДД.ММ.РРРР*",
    askTime:     "🌙 А ти знаєш *час свого народження*?\n\nФормат: *ГГ:ХХ* або напиши *не знаю* 🤍",
    askPlace:    "🌍 Місце народження? Напиши *місто і країну*",
    askTimezone: "🌐 Де ти зараз живеш? Напиши місто 🔮",
    natalBtn:    "Дізнатись більше ✨",
    trialMsg:    "🎁 *Перші 3 дні — безкоштовно!*\n\nЩодня отримуватимеш:\n🌟 Персональний гороскоп\n🌚 Емоцію дня\n🪬 Символ дня\n🔮 Ритуал дня\n🃏 Таро-розклад щонеділі",
    gptFail:     "🌙 Зірки примхливі сьогодні... Спробуй ще раз!",
    fallback:    "🌙 Напиши */start* щоб почати"
  },
  ru: {
    langConfirm: "🇷🇺 Привет! Я *Moona* — твой личный астролог 🌙\n\nКак тебя зовут? 👇",
    askDate:     "✨ Какое красивое имя, *{name}*!\n\nВведи *дату рождения* в формате: *ДД.ММ.ГГГГ*",
    askTime:     "🌙 Знаешь *время своего рождения*?\n\nФормат: *ЧЧ:ММ* или напиши *не знаю* 🤍",
    askPlace:    "🌍 Место рождения? Напиши *город и страну*",
    askTimezone: "🌐 Где сейчас живёшь? Напиши город 🔮",
    natalBtn:    "Узнать больше ✨",
    trialMsg:    "🎁 *Первые 3 дня — бесплатно!*\n\nКаждый день:\n🌟 Персональный гороскоп\n🌚 Эмоция дня\n🪬 Символ дня\n🔮 Ритуал дня\n🃏 Расклад Таро каждое воскресенье",
    gptFail:     "🌙 Звёзды капризничают... Попробуй ещё раз!",
    fallback:    "🌙 Напиши */start* чтобы начать"
  },
  en: {
    langConfirm: "🇬🇧 Hey! I'm *Moona* — your personal astrologer 🌙\n\nWhat's your name? 👇",
    askDate:     "✨ What a beautiful name, *{name}*!\n\nEnter your *date of birth*: *DD.MM.YYYY*",
    askTime:     "🌙 Do you know your *birth time*?\n\nFormat: *HH:MM* or type *not sure* 🤍",
    askPlace:    "🌍 Where were you born? Type your *city and country*",
    askTimezone: "🌐 Where do you live now? Type your city 🔮",
    natalBtn:    "Learn more ✨",
    trialMsg:    "🎁 *First 3 days — completely free!*\n\nEvery day you'll receive:\n🌟 Personalized horoscope\n🌚 Emotion of the day\n🪬 Symbol of the day\n🔮 Ritual of the day\n🃏 Tarot reading every Sunday",
    gptFail:     "🌙 The stars are moody today... Try again!",
    fallback:    "🌙 Type */start* to begin"
  }
};
