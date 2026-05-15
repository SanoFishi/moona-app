// ============================================================
//  MOONA — Code.gs
//  Webhook handler + onboarding flow
// ============================================================

function doPost(e) {
  try {
    // ─── STRIPE WEBHOOK ───────────────────────────────────
    if (e.parameter && e.parameter.stripe === '1') {
      handleStripeWebhook(e);
      return;
    }

    const update = JSON.parse(e.postData.contents);

    // ─── БЛОКУВАННЯ БОТА ──────────────────────────────────
    if (update.my_chat_member) {
      const status = update.my_chat_member.new_chat_member?.status;
      const chatId = update.my_chat_member.chat?.id;
      if (status === 'kicked' && chatId) {
        handleUserBlocked(chatId);
      }
      return;
    }

    // ─── CALLBACK QUERY (кнопки) ──────────────────────────
    if (update.callback_query) {
      handleCallback(update.callback_query);
      return;
    }

    // ─── ЗВИЧАЙНЕ ПОВІДОМЛЕННЯ ────────────────────────────
    const msg      = update.message;
    if (!msg || !msg.text) return;

    const chatId   = msg.chat.id;
    const username = msg.from?.username || 'unknown';
    const text     = msg.text.trim();

    // /start після оплати — Stripe redirect
    if (text === '/start paid' || text === 'paid') {
      return handlePaidReturn(chatId);
    }

    // /start — завжди скидає до вибору мови
    if (text === '/start') {
      return sendWelcome(chatId);
    }

    // Вибір мови
    const langMap = {
      '🇺🇦 Українська': 'uk',
      '🇷🇺 Русский':    'ru',
      '🇬🇧 English':    'en'
    };
    if (langMap[text]) {
      const lang = langMap[text];
      upsertUser(chatId, username, lang);
      return sendTelegram(chatId, i18n[lang].langConfirm);
    }

    // Онбординг по steps
    const user = getUserRow(chatId);
    if (!user) return sendWelcome(chatId);

    const lang = user.data[COL.LANGUAGE - 1] || 'uk';
    const step = user.data[COL.STEP - 1];

    handleStep(chatId, lang, step, text, user);

  } catch (err) {
    notifyAdmin('❌ doPost error: ' + err.message);
  }
}

// ─── STEPS ──────────────────────────────────────────────────

function handleStep(chatId, lang, step, text, user) {
  const sheet = getSheet('Users');

  switch (step) {

    case 'awaiting_first_name': {
      sheet.getRange(user.rowIndex, COL.FIRST_NAME).setValue(text);
      sheet.getRange(user.rowIndex, COL.STEP).setValue('awaiting_birth_date');
      return sendTelegram(chatId,
        i18n[lang].askDate.replace('{name}', text)
      );
    }

    case 'awaiting_birth_date': {
      if (!isValidDate(text)) {
        const fmt = lang === 'en' ? 'DD.MM.YYYY' : 'ДД.ММ.РРРР';
        return sendTelegram(chatId,
          `⚠️ Невірний формат. Введи дату як *${fmt}*`
        );
      }
      sheet.getRange(user.rowIndex, COL.BIRTH_DATE).setValue(text);
      sheet.getRange(user.rowIndex, COL.STEP).setValue('awaiting_birth_time');
      return sendTelegram(chatId, i18n[lang].askTime);
    }

    case 'awaiting_birth_time': {
      const timeVal = text.toLowerCase();
      const validTime = isValidTime(timeVal) ||
                        ['не знаю', 'not sure', 'не знаю'].includes(timeVal);
      if (!validTime) {
        return sendTelegram(chatId,
          `⚠️ Введи час як *ГГ:ХХ* (наприклад: *14:25*) або напиши *не знаю*`
        );
      }
      sheet.getRange(user.rowIndex, COL.BIRTH_TIME).setValue(text);
      sheet.getRange(user.rowIndex, COL.STEP).setValue('awaiting_birth_place');
      return sendTelegram(chatId, i18n[lang].askPlace);
    }

    case 'awaiting_birth_place': {
      sheet.getRange(user.rowIndex, COL.BIRTH_PLACE).setValue(text);
      sheet.getRange(user.rowIndex, COL.STEP).setValue('awaiting_timezone');
      return sendTelegram(chatId, i18n[lang].askTimezone);
    }

    case 'awaiting_timezone': {
      let tz = text.trim();
      if (!isValidTimezone(tz)) {
        tz = guessTimezone(tz);
      }

      sheet.getRange(user.rowIndex, COL.TIMEZONE).setValue(tz);
      sheet.getRange(user.rowIndex, COL.STEP).setValue('onboarding_done');

      sendTelegram(chatId, lang === 'uk'
        ? '🔮 Зачекай секунду, читаю твою карту...'
        : lang === 'ru'
        ? '🔮 Подожди секунду, читаю твою карту...'
        : '🔮 Hold on, reading your chart...'
      );

      const userData = {
        firstName:  user.data[COL.FIRST_NAME - 1],
        birthDate:  user.data[COL.BIRTH_DATE - 1],
        birthTime:  user.data[COL.BIRTH_TIME - 1],
        birthPlace: user.data[COL.BIRTH_PLACE - 1]
      };

// Перечитуємо юзера свіжо щоб отримати актуальну мову
const freshUser = getUserRow(chatId);
const freshLang = freshUser ? String(freshUser.data[COL.LANGUAGE - 1]) : lang;
const natalText = generateNatalDemo(userData, freshLang);

return sendTelegram(chatId, natalText, {
  inline_keyboard: [[{
    text: i18n[freshLang].natalBtn,
    callback_data: 'show_more'
  }]]
});
    }

    default: {
      return sendTelegram(chatId, i18n[lang].fallback);
    }
  }
}

// ─── CALLBACKS ──────────────────────────────────────────────

function handleCallback(cbq) {
  const chatId = cbq.message.chat.id;
  const data   = cbq.data;
  const user   = getUserRow(chatId);
  const lang   = user ? user.data[COL.LANGUAGE - 1] : 'uk';

  // Кнопка "Дізнатись більше" — показуємо що входить в підписку + одразу кнопка на Stripe
  if (data === 'show_more') {
    const existing = getSubscription(chatId);
    const status   = existing ? getSubStatus(chatId) : 'none';
    const userActive = user ? String(user.data[COL.IS_ACTIVE - 1]) : 'false';

    // Вже активна підписка
    if ((status === 'active' || status === 'trial') && userActive === 'true') {
      return sendTelegram(chatId,
        lang === 'uk' ? '✅ У тебе вже активна підписка!'
        : lang === 'ru' ? '✅ У тебя уже активная подписка!'
        : '✅ You already have an active subscription!'
      );
    }

    // Колишній підписник — без тріалу
    const withTrial = (status !== 'expired' && status !== 'cancelled');
    const checkoutUrl = createStripeCheckout(chatId, lang, withTrial);

    if (!checkoutUrl) {
      return sendTelegram(chatId,
        lang === 'uk' ? '😔 Щось пішло не так. Спробуй пізніше.'
        : lang === 'ru' ? '😔 Что-то пошло не так. Попробуй позже.'
        : '😔 Something went wrong. Please try again later.'
      );
    }

    const btnText = withTrial
      ? (lang === 'uk' ? '💳 Активувати підписку 🌙'
        : lang === 'ru' ? '💳 Активировать подписку 🌙'
        : '💳 Activate subscription 🌙')
      : (lang === 'uk' ? '💳 Відновити підписку 🌙'
        : lang === 'ru' ? '💳 Возобновить подписку 🌙'
        : '💳 Resume subscription 🌙');

    return sendTelegram(chatId, i18n[lang].trialMsg, {
      inline_keyboard: [[{
        text: btnText,
        url: checkoutUrl
      }]]
    });
  }
}

// ─── ПОВЕРНЕННЯ ПІСЛЯ ОПЛАТИ ────────────────────────────────

function handlePaidReturn(chatId) {
  const user = getUserRow(chatId);
  if (!user) return;

  const lang   = user.data[COL.LANGUAGE - 1] || 'uk';
  const status = getSubStatus(chatId);

  // Webhook вже спрацював — мовчимо, handleCheckoutComplete вже все зробив
  if (status === 'trial' || status === 'active') return;

  // Webhook ще не прийшов — показуємо проміжне
  const msg = {
    uk: `⏳ Обробляємо твою оплату...\n\nЗа кілька секунд отримаєш підтвердження і повну натальну карту 🌙`,
    ru: `⏳ Обрабатываем твою оплату...\n\nЧерез несколько секунд получишь подтверждение и полную натальную карту 🌙`,
    en: `⏳ Processing your payment...\n\nYou'll receive confirmation and your full natal chart in a few seconds 🌙`
  };
  sendTelegram(chatId, msg[lang] || msg.en);
}

// ─── WELCOME ────────────────────────────────────────────────

function sendWelcome(chatId) {
  sendTelegram(chatId, '🌙 Moona - astrology', {
    keyboard: [
      [{ text: '🇺🇦 Українська' }],
      [{ text: '🇷🇺 Русский' }],
      [{ text: '🇬🇧 English' }]
    ],
    resize_keyboard: true,
    one_time_keyboard: true
  });
}

// ─── GPT ГЕНЕРАЦІЯ ──────────────────────────────────────────

function generateNatalDemo(userData, lang) {
  const prompts = {
    uk: `Ти — харизматичний астролог Moona 🌙. На основі даних людини створи коротке магічне вступне повідомлення (4-5 речень) для Telegram.
Ім'я: ${userData.firstName}
Дата: ${userData.birthDate}
Час: ${userData.birthTime}
Місце: ${userData.birthPlace}
Звернись по імені. Опиши натальну енергію тепло і живо. Закінчи фразою "Це лише початок твоєї космічної історії... 🌙"
Стиль: жива відьма-астролог з TikTok, тепло, магічно, без зайвої науковості.
ВАЖЛИВО: завжди звертайся до людини на "ти", ніколи не говори про неї в третій особі.
ВАЖЛИВО: якщо дата народження припадає на 19-23 число місяця коли один знак зодіаку переходить в інший — обов'язково згадай що людина народжена на межі двох знаків і несе унікальну енергію обох. Це робить її карту особливо цікавою.`,

    ru: `Ты — харизматичный астролог Moona 🌙. На основе данных создай короткое магическое вступительное сообщение (4-5 предложений) для Telegram.
Имя: ${userData.firstName}
Дата: ${userData.birthDate}
Время: ${userData.birthTime}
Место: ${userData.birthPlace}
Обратись по имени. Опиши натальную энергию тепло и живо. Закончи фразой "Это лишь начало твоей космической истории... 🌙"
Стиль: живая ведьма-астролог из TikTok, тепло, магично.
ВАЖНО: всегда обращайся к человеку на "ты", никогда не говори о нём в третьем лице.
ВАЖНО: если дата рождения приходится на 19-23 число месяца когда один знак зодиака переходит в другой — обязательно упомяни что человек рождён на границе двух знаков и несёт уникальную энергию обоих. Это делает его карту особенно интересной.`,

    en: `You are Moona 🌙 — a charismatic astrologer. Based on user data create a short magical intro message (4-5 sentences) for Telegram.
Name: ${userData.firstName}
Date: ${userData.birthDate}
Time: ${userData.birthTime}
Place: ${userData.birthPlace}
Address by name. Describe natal energy warmly. End with "This is just the beginning of your cosmic story... 🌙"
Style: TikTok witch-astrologer, warm, magical.
IMPORTANT: always address the person directly as "you", never refer to them in third person.
IMPORTANT: if the birth date falls on the 19th-23rd of the month when one zodiac sign transitions to another — always mention that this person was born on the cusp of two signs and carries the unique energy of both. This makes their chart especially fascinating.`
  };

  const result = callGPT(
    'Ти — астролог Moona. Пишеш персональні магічні гороскопи.',
    prompts[lang] || prompts.uk,
    0.9
  );

  if (!result) return i18n[lang].gptFail;
  return result.text;
}

function generateFullNatal(userData, lang) {
  const prompts = {
    uk: `Ти — глибокий астролог Moona 🌙. Побудуй повний натальний аналіз для людини (10-12 речень).
Ім'я: ${userData.firstName}
Дата: ${userData.birthDate}
Час: ${userData.birthTime}
Місце: ${userData.birthPlace}

Структура:
🌟 Сонячний знак і його вплив на характер
🌙 Місячний знак і емоційна природа
⬆️ Асцендент і як людина сприймається світом
💫 Домінантна планета і ключовий урок цього життя
🔮 Головний потенціал і дар цієї натальної карти

Стиль: глибокий, персональний, магічний. Кожна секція з відповідним емодзі.
ВАЖЛИВО: завжди звертайся до людини на "ти", ніколи не говори про неї в третій особі. Не "Олександр має", а "Олександре, ти маєш".`,

    ru: `Ты — глубокий астролог Moona 🌙. Построй полный натальный анализ (10-12 предложений).
Имя: ${userData.firstName}
Дата: ${userData.birthDate}
Время: ${userData.birthTime}
Место: ${userData.birthPlace}

Структура:
🌟 Солнечный знак и его влияние на характер
🌙 Лунный знак и эмоциональная природа
⬆️ Асцендент и как человека воспринимает мир
💫 Доминантная планета и ключевой урок жизни
🔮 Главный потенциал и дар натальной карты

Стиль: глубокий, персональный, магический.
ВАЖНО: всегда обращайся к человеку на "ты", никогда не говори о нём в третьем лице. Не "Александр имеет", а "Александр, ты имеешь".`,

    en: `You are Moona 🌙 — a deep astrologer. Build a full natal analysis (10-12 sentences).
Name: ${userData.firstName}
Date: ${userData.birthDate}
Time: ${userData.birthTime}
Place: ${userData.birthPlace}

Structure:
🌟 Sun sign and its influence on character
🌙 Moon sign and emotional nature
⬆️ Ascendant and how the world perceives them
💫 Dominant planet and key life lesson
🔮 Main potential and gift of this natal chart

Style: deep, personal, magical.
IMPORTANT: always address the person directly as "you", never refer to them in third person. Not "Alexander has" but "Alexander, you have".`
  };

  const result = callGPT(
    'You are Moona astrologer. You write deep personalized natal charts.',
    prompts[lang] || prompts.en,
    0.85
  );

  return result ? result.text : i18n[lang].gptFail;
}

// ─── ВАЛІДАЦІЯ ──────────────────────────────────────────────

function isValidDate(text) {
  return /^\d{2}\.\d{2}\.\d{4}$/.test(text);
}

function isValidTime(text) {
  return /^\d{1,2}:\d{2}$/.test(text);
}