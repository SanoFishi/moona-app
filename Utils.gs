// ============================================================
//  MOONA — Utils.gs
//  Helper functions: Telegram, Sheets, GPT, timezone
// ============================================================

// ─── TELEGRAM ───────────────────────────────────────────────

function sendTelegram(chatId, text, keyboard = null) {
  const payload = { chat_id: chatId, text: text, parse_mode: 'Markdown' };
  if (keyboard) payload.reply_markup = JSON.stringify(keyboard);

  try {
    const res = UrlFetchApp.fetch(TELEGRAM_URL, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      Logger.log('Telegram error: ' + res.getContentText());
    }
  } catch (e) {
    Logger.log('sendTelegram exception: ' + e.message);
  }
}

function notifyAdmin(msg) {
  sendTelegram(ADMIN_CHAT_ID, '🔧 ' + msg);
}

// ─── SHEETS ─────────────────────────────────────────────────

function getSheet(name) {
  return SpreadsheetApp.openById(SHEET_ID).getSheetByName(name);
}

function getAllUsers() {
  const sheet = getSheet('Users');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, 16).getValues();
}

function getUserRow(chatId) {
  const sheet = getSheet('Users');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const data = sheet.getRange(2, 1, lastRow - 1, 16).getValues();
  const idx = data.findIndex(r => String(r[COL.CHAT_ID - 1]) === String(chatId));
  if (idx === -1) return null;
  return { rowIndex: idx + 2, data: data[idx] };
}

function setUserCell(chatId, col, value) {
  const user = getUserRow(chatId);
  if (!user) return;
  getSheet('Users').getRange(user.rowIndex, col).setValue(value);
}

function upsertUser(chatId, username, lang) {
  const user = getUserRow(chatId);
  if (user) {
    const sheet = getSheet('Users');
    sheet.getRange(user.rowIndex, COL.LANGUAGE).setValue(lang);
    sheet.getRange(user.rowIndex, COL.STEP).setValue('awaiting_first_name');
  } else {
    getSheet('Users').appendRow([
      chatId, username, lang, new Date(),
      '', '', '', '',
      'awaiting_first_name',
      '', '', '', '', '', '', 'false'
    ]);
  }
}

function getSubscription(chatId) {
  const sheet = getSheet('Subscriptions');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const data = sheet.getRange(2, 1, lastRow - 1, 11).getValues();
  const idx = data.findIndex(r => String(r[SUB.CHAT_ID - 1]) === String(chatId));
  if (idx === -1) return null;
  return { rowIndex: idx + 2, data: data[idx] };
}

function getSubStatus(chatId) {
  const sub = getSubscription(chatId);
  if (!sub) return 'none';
  const status = String(sub.data[SUB.STATUS - 1]);
  if (status === 'active') return 'active';
  if (status === 'trial') {
    return new Date() < new Date(sub.data[SUB.TRIAL_END - 1]) ? 'trial' : 'expired';
  }
  return status;
}

// ─── DAILY LOGS ─────────────────────────────────────────────

function logSend(chatId, type, preview, tokens, status, error) {
  getSheet('DailyLogs').appendRow([
    chatId, new Date(), type,
    preview ? preview.substring(0, 100) : '',
    tokens || 0, status, error || ''
  ]);
}

function alreadySentToday(chatId, type) {
  const sheet = getSheet('DailyLogs');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const data = sheet.getRange(2, 1, lastRow - 1, 3).getValues();
  const today = new Date().toDateString();
  return data.some(r =>
    String(r[0]) === String(chatId) &&
    String(r[2]) === type &&
    new Date(r[1]).toDateString() === today
  );
}

function getRecentPreviews(chatId, type, days) {
  try {
    const sheet = getSheet('DailyLogs');
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
    const data   = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    return data
      .filter(r =>
        String(r[0]) === String(chatId) &&
        String(r[2]) === type &&
        String(r[5]) === 'sent' &&
        new Date(r[1]) > cutoff
      )
      .map(r => String(r[3]).substring(0, 80))
      .slice(-7);
  } catch (e) { return []; }
}

// ─── GPT ────────────────────────────────────────────────────

function callGPT(systemPrompt, userPrompt, temperature) {
  const API_KEY = PropertiesService.getScriptProperties().getProperty('OPENAI_KEY');
  if (!API_KEY) {
    notifyAdmin('❌ OPENAI_KEY not found in Script Properties');
    return null;
  }

  try {
    const res = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
      method: 'post',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + API_KEY
      },
      payload: JSON.stringify({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: userPrompt }
        ],
        temperature: temperature || 0.9,
        max_tokens: 800
      }),
      muteHttpExceptions: true
    });

    const body = JSON.parse(res.getContentText());
    if (res.getResponseCode() !== 200) {
      notifyAdmin('❌ GPT error: ' + JSON.stringify(body));
      return null;
    }

    return {
      text:   body.choices?.[0]?.message?.content?.trim() || null,
      tokens: body.usage?.total_tokens || 0
    };
  } catch (e) {
    notifyAdmin('❌ callGPT exception: ' + e.message);
    return null;
  }
}

// ─── TIMEZONE HELPERS ───────────────────────────────────────

function guessTimezone(cityText) {
  const result = callGPT(
    'You are a timezone resolver. Return ONLY a valid IANA timezone string like "America/Toronto". Nothing else.',
    'IANA timezone for: ' + cityText,
    0.1
  );
  if (!result?.text) return 'UTC';
  const tz = result.text.trim().replace(/['"]/g, '');
  return isValidTimezone(tz) ? tz : 'UTC';
}

function isValidTimezone(tz) {
  try { Utilities.formatDate(new Date(), tz, 'HH'); return true; }
  catch (e) { return false; }
}

function getLocalHour(tz) {
  try { return parseInt(Utilities.formatDate(new Date(), tz, 'H'), 10); }
  catch (e) { return -1; }
}

function getLocalDay(tz) {
  try { return parseInt(Utilities.formatDate(new Date(), tz, 'u'), 10) % 7; }
  catch (e) { return -1; }
}
