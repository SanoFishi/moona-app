// ============================================================
//  MOONA — Payments.gs
//  Stripe subscription flow:
//  Trial (3 days) → Auto-charge → Renewal → Cancellation
//
//  NOTE: Core payment logic is simplified for portfolio purposes.
//  Full implementation handles webhooks, retries, and edge cases.
// ============================================================

// ─── CREATE STRIPE CHECKOUT SESSION ─────────────────────────
// Generates a Stripe Checkout URL for the user.
// withTrial=true → 3-day free trial before first charge
// withTrial=false → immediate charge (returning subscriber)

function createStripeCheckout(chatId, lang, withTrial = true) {
  const API_KEY  = PropertiesService.getScriptProperties().getProperty('STRIPE_SECRET_KEY');
  const PRICE_ID = PropertiesService.getScriptProperties().getProperty('STRIPE_PRICE_ID');

  if (!API_KEY || !PRICE_ID) {
    notifyAdmin('❌ Stripe keys not found in Script Properties');
    return null;
  }

  // Build Stripe Checkout params
  const params = [
    'mode=subscription',
    'payment_method_collection=always',
    ...(withTrial
      ? [encodeURIComponent('subscription_data[trial_period_days]') + '=3']
      : []
    ),
    encodeURIComponent('line_items[0][price]') + '=' + encodeURIComponent(PRICE_ID),
    encodeURIComponent('line_items[0][quantity]') + '=1',
    // Redirect back to bot after payment
    encodeURIComponent('success_url') + '=' + encodeURIComponent('https://t.me/your_bot?start=paid'),
    encodeURIComponent('cancel_url')  + '=' + encodeURIComponent('https://t.me/your_bot'),
    // Pass chatId through metadata so webhook can identify the user
    encodeURIComponent('metadata[chat_id]') + '=' + chatId,
    encodeURIComponent('metadata[lang]')    + '=' + lang,
  ].join('&');

  try {
    const res  = UrlFetchApp.fetch('https://api.stripe.com/v1/checkout/sessions', {
      method:  'post',
      headers: {
        'Authorization': 'Bearer ' + API_KEY,
        'Content-Type':  'application/x-www-form-urlencoded'
      },
      payload:          params,
      muteHttpExceptions: true
    });

    const body = JSON.parse(res.getContentText());
    if (res.getResponseCode() !== 200) {
      notifyAdmin('❌ Stripe error: ' + JSON.stringify(body));
      return null;
    }

    // Save checkout session ID for tracking
    _saveCheckoutSession(chatId, body.id);
    return body.url;

  } catch (err) {
    notifyAdmin('❌ createStripeCheckout: ' + err.message);
    return null;
  }
}

// ─── STRIPE WEBHOOK HANDLER ─────────────────────────────────
// Called from doPost() when Stripe sends an event.
// Handles the full subscription lifecycle.

function handleStripeWebhook(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const type = body.type;
    const obj  = body.data?.object;

    Logger.log('Stripe event: ' + type);

    switch (type) {

      // User completed checkout → activate trial
      case 'checkout.session.completed':
        _handleCheckoutComplete(
          obj.metadata?.chat_id,
          obj.customer,
          obj.subscription
        );
        break;

      // Recurring payment succeeded → keep subscription active
      case 'invoice.payment_succeeded':
        if (Number(obj.amount_paid) > 0) {
          _handlePaymentSuccess(obj.customer, obj.subscription);
        }
        break;

      // Payment failed → notify user, deactivate
      case 'invoice.payment_failed':
        _handlePaymentFailed(obj.customer);
        break;

      // Subscription cancelled → deactivate at period end
      case 'customer.subscription.deleted':
        _handleSubscriptionCancelled(obj.customer);
        break;
    }

  } catch (err) {
    notifyAdmin('❌ Stripe webhook error: ' + err.message);
  }
}

// ─── INTERNAL HANDLERS ──────────────────────────────────────

function _handleCheckoutComplete(chatId, stripeCustomerId, stripeSubId) {
  if (!chatId) return;

  const now      = new Date();
  const trialEnd = new Date(now.getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);

  // Update or create subscription record
  _upsertSubscription(chatId, {
    status:          'trial',
    trialStart:      now,
    trialEnd:        trialEnd,
    stripeCustomer:  stripeCustomerId,
    stripeSubId:     stripeSubId,
  });

  // Activate user
  setUserCell(chatId, COL.IS_ACTIVE, 'true');

  // Notify user and send full natal chart as welcome gift
  const user = getUserRow(chatId);
  const lang = user ? user.data[COL.LANGUAGE - 1] : 'uk';

  const msg = {
    uk: `🌙 Підписка активована! Тріал *3 дні* почався.\n\nГотую твою натальну карту...`,
    ru: `🌙 Подписка активирована! Триал *3 дня* начался.\n\nГотовлю натальную карту...`,
    en: `🌙 Subscription activated! Your *3-day trial* has started.\n\nPreparing your natal chart...`
  };
  sendTelegram(chatId, msg[lang] || msg.en);

  if (user) {
    const fullNatal = generateFullNatal({
      firstName:  user.data[COL.FIRST_NAME - 1],
      birthDate:  user.data[COL.BIRTH_DATE - 1],
      birthTime:  user.data[COL.BIRTH_TIME - 1],
      birthPlace: user.data[COL.BIRTH_PLACE - 1],
    }, lang);
    sendTelegram(chatId, fullNatal);
  }

  notifyAdmin('🆕 New trial: chatId ' + chatId);
}

function _handlePaymentSuccess(stripeCustomerId) {
  const sub = _findSubByStripeCustomer(stripeCustomerId);
  if (!sub) return;

  const now      = new Date();
  const nextBill = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  _upsertSubscription(sub.chatId, {
    status:      'active',
    paidAt:      now,
    nextBilling: nextBill,
  });

  setUserCell(sub.chatId, COL.IS_ACTIVE, 'true');
  notifyAdmin('💰 Payment received: chatId ' + sub.chatId);
}

function _handlePaymentFailed(stripeCustomerId) {
  const sub = _findSubByStripeCustomer(stripeCustomerId);
  if (!sub) return;

  _upsertSubscription(sub.chatId, { status: 'expired' });
  setUserCell(sub.chatId, COL.IS_ACTIVE, 'false');

  const user = getUserRow(sub.chatId);
  const lang = user ? user.data[COL.LANGUAGE - 1] : 'uk';

  const msg = {
    uk: `😔 Не вдалось списати оплату.\n\nОнови платіжні дані щоб продовжити отримувати гороскопи 🌙`,
    ru: `😔 Не удалось списать оплату.\n\nОбнови платёжные данные чтобы продолжить получать гороскопы 🌙`,
    en: `😔 Payment failed.\n\nPlease update your payment details to continue receiving horoscopes 🌙`
  };
  sendTelegram(sub.chatId, msg[lang] || msg.en);
}

function _handleSubscriptionCancelled(stripeCustomerId) {
  const sub = _findSubByStripeCustomer(stripeCustomerId);
  if (!sub) return;

  _upsertSubscription(sub.chatId, {
    status:   'cancelled',
    cancelAt: new Date(),
  });
  // IS_ACTIVE stays true until next_billing date (checked by checkExpiredTrials)

  notifyAdmin('❌ Subscription cancelled: chatId ' + sub.chatId);
}

// ─── EXPIRY CHECKER ─────────────────────────────────────────
// Runs every 6 hours via time trigger.
// Deactivates users whose trial or paid period has ended.

function checkExpiredTrials() {
  const sheet   = getSheet('Subscriptions');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const data = sheet.getRange(2, 1, lastRow - 1, 11).getValues();
  const now  = new Date();

  data.forEach((row, i) => {
    const status   = String(row[SUB.STATUS - 1]);
    const chatId   = String(row[SUB.CHAT_ID - 1]);
    const rowIndex = i + 2;

    if (status === 'cancelled') {
      const nextBilling = new Date(row[SUB.NEXT_BILLING - 1]);
      if (now > nextBilling) {
        sheet.getRange(rowIndex, SUB.STATUS).setValue('expired');
        setUserCell(chatId, COL.IS_ACTIVE, 'false');
      }
      return;
    }

    if (status === 'trial') {
      const trialEnd = new Date(row[SUB.TRIAL_END - 1]);
      if (now <= trialEnd) return;

      sheet.getRange(rowIndex, SUB.STATUS).setValue('expired');
      setUserCell(chatId, COL.IS_ACTIVE, 'false');

      const user = getUserRow(chatId);
      const lang = user ? user.data[COL.LANGUAGE - 1] : 'uk';

      const msg = {
        uk: `⏰ Тріал закінчився.\n\n✨ Продовжи за *$4.99/міс*:\n👉 /start`,
        ru: `⏰ Триал закончился.\n\n✨ Продолжи за *$4.99/мес*:\n👉 /start`,
        en: `⏰ Your trial has ended.\n\n✨ Continue for *$4.99/month*:\n👉 /start`
      };
      sendTelegram(chatId, msg[lang] || msg.en);
    }
  });
}

// ─── HELPERS ────────────────────────────────────────────────

function _saveCheckoutSession(chatId, sessionId) {
  const sub = getSubscription(chatId);
  const sheet = getSheet('Subscriptions');
  if (sub) {
    sheet.getRange(sub.rowIndex, SUB.NOTES).setValue('checkout:' + sessionId);
  } else {
    sheet.appendRow([chatId, 'pending', '', '', '', '', '', '', PRICE_USD, '', 'checkout:' + sessionId]);
  }
}

function _upsertSubscription(chatId, fields) {
  const sheet = getSheet('Subscriptions');
  const sub   = getSubscription(chatId);

  if (!sub) {
    sheet.appendRow([chatId, fields.status || '', '', '', '', '', '', '', PRICE_USD, '', '']);
    return;
  }

  const row = sub.rowIndex;
  if (fields.status)         sheet.getRange(row, SUB.STATUS).setValue(fields.status);
  if (fields.trialStart)     sheet.getRange(row, SUB.TRIAL_START).setValue(fields.trialStart);
  if (fields.trialEnd)       sheet.getRange(row, SUB.TRIAL_END).setValue(fields.trialEnd);
  if (fields.paidAt)         sheet.getRange(row, SUB.PAID_AT).setValue(fields.paidAt);
  if (fields.nextBilling)    sheet.getRange(row, SUB.NEXT_BILLING).setValue(fields.nextBilling);
  if (fields.stripeCustomer) sheet.getRange(row, SUB.STRIPE_CUSTOMER).setValue(fields.stripeCustomer);
  if (fields.stripeSubId)    sheet.getRange(row, SUB.STRIPE_SUB_ID).setValue(fields.stripeSubId);
  if (fields.cancelAt)       sheet.getRange(row, SUB.CANCEL_AT).setValue(fields.cancelAt);
}

function _findSubByStripeCustomer(stripeCustomerId) {
  const sheet   = getSheet('Subscriptions');
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;

  const data = sheet.getRange(2, 1, lastRow - 1, 11).getValues();
  const idx  = data.findIndex(r =>
    String(r[SUB.STRIPE_CUSTOMER - 1]) === String(stripeCustomerId)
  );
  if (idx === -1) return null;
  return {
    rowIndex: idx + 2,
    chatId:   String(data[idx][SUB.CHAT_ID - 1]),
    data:     data[idx]
  };
}

// ─── TRIGGER SETUP ──────────────────────────────────────────
// Run once manually to install triggers

function setupPaymentTriggers() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'checkExpiredTrials')
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger('checkExpiredTrials')
    .timeBased()
    .everyHours(6)
    .create();

  Logger.log('✅ Payment triggers set up');
}
