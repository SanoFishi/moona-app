// ============================================================
//  MOONA — Broadcast.gs
//  Daily horoscope broadcast + weekly Tarot reading
// ============================================================

// ─── MAIN TRIGGER ───────────────────────────────────────────
// Runs every 10 minutes via time-based trigger.
// Checks each active user's local time and sends
// their horoscope at 08:00 or Tarot at Sunday 19:00.

function broadcastDaily() {
  const users = getAllUsers();
  if (!users.length) return;

  users.forEach(userData => {
    try {
      const chatId   = String(userData[COL.CHAT_ID - 1]);
      const isActive = String(userData[COL.IS_ACTIVE - 1]);
      const tz       = String(userData[COL.TIMEZONE - 1]);
      const lang     = String(userData[COL.LANGUAGE - 1]) || 'uk';

      // Skip inactive users
      if (isActive !== 'true') return;
      if (!tz || tz === '') return;

      // Skip if subscription is not active or trial
      const subStatus = getSubStatus(chatId);
      if (subStatus !== 'active' && subStatus !== 'trial') return;

      const localHour = getLocalHour(tz);
      const localDay  = getLocalDay(tz);

      // Sunday 19:00 — weekly Tarot reading
      if (localDay === TAROT_DAY && localHour === TAROT_HOUR) {
        if (!alreadySentToday(chatId, 'tarot')) {
          sendTarot(chatId, userData, lang);
        }
        return;
      }

      // Every day 08:00 — daily horoscope
      if (localHour === BROADCAST_HOUR) {
        if (!alreadySentToday(chatId, 'daily')) {
          sendDailyHoroscope(chatId, userData, lang);
        }
      }

    } catch (err) {
      notifyAdmin('❌ broadcastDaily error for ' + userData[0] + ': ' + err.message);
    }
  });
}

// ─── DAILY HOROSCOPE ────────────────────────────────────────

function sendDailyHoroscope(chatId, userData, lang) {
  const user = {
    firstName:  String(userData[COL.FIRST_NAME - 1]),
    birthDate:  String(userData[COL.BIRTH_DATE - 1]),
    birthTime:  String(userData[COL.BIRTH_TIME - 1]),
    birthPlace: String(userData[COL.BIRTH_PLACE - 1]),
    sunSign:    String(userData[COL.SUN_SIGN - 1]),
    moonSign:   String(userData[COL.MOON_SIGN - 1]),
    tz:         String(userData[COL.TIMEZONE - 1])
  };

  const today     = Utilities.formatDate(new Date(), user.tz, 'dd.MM.yyyy');
  const dayOfWeek = getDayName(user.tz, lang);

  // Fetch last 7 horoscope previews to avoid repeating themes
  const recentPreviews = getRecentPreviews(chatId, 'daily', 7);
  const avoidBlock = recentPreviews.length > 0
    ? (lang === 'uk'
        ? `\n\nВАЖЛИВО: не повторюй теми, символи, ритуали та емоції які вже були використані нещодавно:\n${recentPreviews.join('\n')}`
        : lang === 'ru'
        ? `\n\nВАЖНО: не повторяй темы, символы, ритуалы и эмоции которые уже использовались недавно:\n${recentPreviews.join('\n')}`
        : `\n\nIMPORTANT: do not repeat themes, symbols, rituals or emotions that were already used recently:\n${recentPreviews.join('\n')}`)
    : '';

  const prompts = {
    uk: `Ти — астролог Moona 🌙. Сьогодні *${dayOfWeek}, ${today}*.

Створи персональний щоденний прогноз для:
- Ім'я: ${user.firstName}
- Дата народження: ${user.birthDate}
- Знак: ${user.sunSign || 'визнач за датою'}
- Місяць: ${user.moonSign || 'визнач за датою'}

Структура (кожен блок з нового рядка):

🌟 *Гороскоп дня*
2-3 речення персонального прогнозу на сьогодні.

🌚 *Емоція дня*
Одне слово + 1 речення пояснення.

🪬 *Символ дня*
Назва символу + 1 речення що він означає для ${user.firstName} сьогодні.

🔮 *Ритуал дня*
Конкретна проста дія яку можна зробити сьогодні (1-2 речення).

Стиль: особистий, теплий, магічний. Звертайся на "ти" по імені мінімум 1 раз.
ВАЖЛИВО: завжди звертайся до людини на "ти", ніколи не говори про неї в третій особі.${avoidBlock}`,

    ru: `Ты — астролог Moona 🌙. Сегодня *${dayOfWeek}, ${today}*.

Создай персональный ежедневный прогноз для:
- Имя: ${user.firstName}
- Дата рождения: ${user.birthDate}
- Знак: ${user.sunSign || 'определи по дате'}
- Луна: ${user.moonSign || 'определи по дате'}

Структура (каждый блок с новой строки):

🌟 *Гороскоп дня*
2-3 предложения персонального прогноза на сегодня.

🌚 *Эмоция дня*
Одно слово + 1 предложение объяснения.

🪬 *Символ дня*
Название символа + 1 предложение что он означает для ${user.firstName} сегодня.

🔮 *Ритуал дня*
Конкретное простое действие на сегодня (1-2 предложения).

Стиль: личный, тёплый, магический. Обращайся на "ты" по имени минимум 1 раз.
ВАЖНО: всегда обращайся к человеку на "ты", никогда не говори о нём в третьем лице.${avoidBlock}`,

    en: `You are Moona 🌙 astrologer. Today is *${dayOfWeek}, ${today}*.

Create a personalized daily forecast for:
- Name: ${user.firstName}
- Birth date: ${user.birthDate}
- Sun sign: ${user.sunSign || 'determine from date'}
- Moon sign: ${user.moonSign || 'determine from date'}

Structure (each block on new line):

🌟 *Horoscope of the day*
2-3 sentences of personal forecast for today.

🌚 *Emotion of the day*
One word + 1 sentence explanation.

🪬 *Symbol of the day*
Symbol name + 1 sentence what it means for ${user.firstName} today.

🔮 *Ritual of the day*
One specific simple action for today (1-2 sentences).

Style: personal, warm, magical. Address by name at least once.
IMPORTANT: always address the person directly as "you", never refer to them in third person.${avoidBlock}`
  };

  const result = callGPT(
    'You are Moona astrologer. You write personalized daily horoscopes.',
    prompts[lang] || prompts.uk,
    0.88
  );

  if (!result) {
    logSend(chatId, 'daily', '', 0, 'failed', 'GPT returned null');
    return;
  }

  sendTelegram(chatId, result.text);
  logSend(chatId, 'daily', result.text, result.tokens, 'sent', '');
  setUserCell(chatId, COL.LAST_SENT_AT, new Date());
}

// ─── WEEKLY TAROT READING ───────────────────────────────────

function sendTarot(chatId, userData, lang) {
  const user = {
    firstName:  String(userData[COL.FIRST_NAME - 1]),
    birthDate:  String(userData[COL.BIRTH_DATE - 1]),
    sunSign:    String(userData[COL.SUN_SIGN - 1]),
    moonSign:   String(userData[COL.MOON_SIGN - 1]),
    tz:         String(userData[COL.TIMEZONE - 1])
  };

  // Pick 4 random cards from the full deck
  const cards   = getTarotCards();
  const shuffle = cards.sort(() => Math.random() - 0.5).slice(0, 4);
  const week    = getWeekDates(user.tz, lang);
  const cardList = shuffle.map((c, i) => `${i + 1}. ${c}`).join('\n');

  const prompts = {
    uk: `Ти — містичний таролог Moona 🌙. Зроби персональний розклад Таро на тиждень ${week}.

Юзер:
- Ім'я: ${user.firstName}
- Знак: ${user.sunSign || 'визнач за датою ' + user.birthDate}
- Місяць: ${user.moonSign || ''}

Карти (в порядку позицій):
${cardList}

Позиції:
1️⃣ *Енергія тижня* — загальна атмосфера
2️⃣ *Виклик* — що потребує уваги
3️⃣ *Підказка* — що допоможе
4️⃣ *Результат* — до чого йдеш

Для кожної карти: назва, 2-3 речення тлумачення особисто для ${user.firstName}.
Завершення: 1 речення-побажання на тиждень.
Стиль: містичний, теплий, персональний.`,

    ru: `Ты — мистический таролог Moona 🌙. Сделай персональный расклад Таро на неделю ${week}.

Пользователь:
- Имя: ${user.firstName}
- Знак: ${user.sunSign || 'определи по дате ' + user.birthDate}
- Луна: ${user.moonSign || ''}

Карты (по порядку позиций):
${cardList}

Позиции:
1️⃣ *Энергия недели* — общая атмосфера
2️⃣ *Вызов* — что требует внимания
3️⃣ *Подсказка* — что поможет
4️⃣ *Результат* — к чему идёшь

Для каждой карты: название, 2-3 предложения толкования лично для ${user.firstName}.
Завершение: 1 предложение-пожелание на неделю.
Стиль: мистический, тёплый, персональный.`,

    en: `You are Moona 🌙 tarot reader. Do a personalized weekly Tarot spread for ${week}.

User:
- Name: ${user.firstName}
- Sign: ${user.sunSign || 'determine from date ' + user.birthDate}
- Moon: ${user.moonSign || ''}

Cards (in position order):
${cardList}

Positions:
1️⃣ *Energy of the week* — general atmosphere
2️⃣ *Challenge* — what needs attention
3️⃣ *Hint* — what will help
4️⃣ *Outcome* — where you're heading

For each card: card name, 2-3 sentences of interpretation personally for ${user.firstName}.
Closing: 1 sentence wish for the week.
Style: mystical, warm, personal.`
  };

  const result = callGPT(
    'You are Moona tarot reader. You do personalized weekly Tarot spreads.',
    prompts[lang] || prompts.uk,
    0.9
  );

  if (!result) {
    logSend(chatId, 'tarot', '', 0, 'failed', 'GPT returned null');
    return;
  }

  const header = {
    uk: `🃏 *Твій Таро-розклад на тиждень ${week}*\n\n`,
    ru: `🃏 *Твой расклад Таро на неделю ${week}*\n\n`,
    en: `🃏 *Your Tarot reading for the week ${week}*\n\n`
  };

  sendTelegram(chatId, (header[lang] || header.en) + result.text);
  logSend(chatId, 'tarot', result.text, result.tokens, 'sent', '');
  setUserCell(chatId, COL.LAST_SENT_AT, new Date());
}

// ─── FULL TAROT DECK ────────────────────────────────────────

function getTarotCards() {
  return [
    'The Fool', 'The Magician', 'The High Priestess', 'The Empress',
    'The Emperor', 'The Hierophant', 'The Lovers', 'The Chariot',
    'Strength', 'The Hermit', 'Wheel of Fortune', 'Justice',
    'The Hanged Man', 'Death', 'Temperance', 'The Devil',
    'The Tower', 'The Star', 'The Moon', 'The Sun',
    'Judgement', 'The World',
    'Ace of Wands', 'Two of Wands', 'Three of Wands', 'Four of Wands',
    'Five of Wands', 'Six of Wands', 'Seven of Wands', 'Eight of Wands',
    'Nine of Wands', 'Ten of Wands', 'Page of Wands', 'Knight of Wands',
    'Queen of Wands', 'King of Wands',
    'Ace of Cups', 'Two of Cups', 'Three of Cups', 'Four of Cups',
    'Five of Cups', 'Six of Cups', 'Seven of Cups', 'Eight of Cups',
    'Nine of Cups', 'Ten of Cups', 'Page of Cups', 'Knight of Cups',
    'Queen of Cups', 'King of Cups',
    'Ace of Swords', 'Two of Swords', 'Three of Swords', 'Four of Swords',
    'Five of Swords', 'Six of Swords', 'Seven of Swords', 'Eight of Swords',
    'Nine of Swords', 'Ten of Swords', 'Page of Swords', 'Knight of Swords',
    'Queen of Swords', 'King of Swords',
    'Ace of Pentacles', 'Two of Pentacles', 'Three of Pentacles',
    'Four of Pentacles', 'Five of Pentacles', 'Six of Pentacles',
    'Seven of Pentacles', 'Eight of Pentacles', 'Nine of Pentacles',
    'Ten of Pentacles', 'Page of Pentacles', 'Knight of Pentacles',
    'Queen of Pentacles', 'King of Pentacles'
  ];
}

// ─── DATE HELPERS ───────────────────────────────────────────

function getDayName(tz, lang) {
  const days = {
    uk: ['Неділя','Понеділок','Вівторок','Середа','Четвер','Пятниця','Субота'],
    ru: ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'],
    en: ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
  };
  const dayNum = parseInt(Utilities.formatDate(new Date(), tz, 'u'), 10) % 7;
  return (days[lang] || days.en)[dayNum];
}

function getWeekDates(tz, lang) {
  const now    = new Date();
  const monday = new Date(now);
  const day    = parseInt(Utilities.formatDate(now, tz, 'u'), 10);
  const diff   = day === 7 ? 1 : day === 0 ? 1 : (8 - day) % 7 || 7;
  monday.setDate(now.getDate() + diff);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const fmt = d => Utilities.formatDate(d, tz, 'dd.MM');
  return `${fmt(monday)}–${fmt(sunday)}`;
}

// ─── TRIGGER SETUP ──────────────────────────────────────────
// Run once manually to install the broadcast trigger

function setupBroadcastTriggers() {
  // Remove existing triggers first
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'broadcastDaily')
    .forEach(t => ScriptApp.deleteTrigger(t));

  // Run every 10 minutes to catch each user's local 08:00
  ScriptApp.newTrigger('broadcastDaily')
    .timeBased()
    .everyMinutes(10)
    .create();

  Logger.log('✅ Broadcast trigger set up (every 10 min)');
}

// ─── SETUP ALL TRIGGERS ─────────────────────────────────────
// Run once to install all project triggers

function setupAllTriggers() {
  setupBroadcastTriggers();
  setupPaymentTriggers();
  Logger.log('✅ All triggers installed');
}
