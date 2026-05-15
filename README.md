# Moona 🌙 — AI Astrology SaaS Bot

A multilingual AI-powered Telegram subscription bot that generates personalized daily horoscopes, natal charts, and weekly Tarot readings based on each user's birth data.

**Live product with paying subscribers.**

---

## What It Does

Users interact with the bot through a guided onboarding flow — entering their name, birth date, time, and location. The bot then:

- Generates a personalized **natal chart preview** using GPT-4o
- Offers a **3-day free trial** with Stripe card pre-authorization
- Sends a **daily horoscope** at 8:00 AM in the user's local timezone
- Sends a **weekly Tarot reading** every Sunday at 19:00 local time
- Manages the full **subscription lifecycle** (trial → active → renewal → cancellation)

---

## Architecture

```
Telegram User
     │
     ▼
doPost() — Webhook handler (Code.gs)
     │
     ├── /start → Language selection → Onboarding steps
     │   └── handleStep(): name → birth date → time → place → timezone
     │         └── GPT-4o generates natal chart preview
     │               └── "Learn more" button → Stripe Checkout
     │
     ├── Stripe Webhook → handleStripeWebhook() (Payments.gs)
     │   ├── checkout.session.completed → activate trial
     │   ├── invoice.payment_succeeded  → renew subscription
     │   ├── invoice.payment_failed     → deactivate + notify
     │   └── subscription.deleted       → cancel at period end
     │
     └── Time Triggers (every 10 min)
         └── broadcastDaily() (Broadcast.gs)
             ├── 08:00 local time → sendDailyHoroscope()
             └── Sunday 19:00     → sendTarot()
```

---

## Files

| File | Description |
|------|-------------|
| `Config.gs` | All constants, column indexes, i18n strings (3 languages) |
| `Code.gs` | Webhook entry point, onboarding flow, step handler |
| `Utils.gs` | Telegram API, Sheets helpers, GPT caller, timezone utils |
| `Broadcast.gs` | Daily horoscope + weekly Tarot broadcast logic |
| `Payments.gs` | Stripe checkout, webhook handling, subscription lifecycle |

---

## Tech Stack

- **AI:** GPT-4o (OpenAI) — personalized horoscope and natal chart generation
- **Bot:** Telegram Bot API via webhook (Google Apps Script `doPost`)
- **Payments:** Stripe Checkout + Webhooks (subscription with 3-day trial)
- **Database:** Google Sheets (Users, Subscriptions, DailyLogs)
- **Hosting:** Google Apps Script (serverless, always-on)
- **Languages:** Ukrainian, Russian, English

---

## Key Features

### Personalization
Every horoscope is generated fresh daily using the user's birth data, sun/moon signs, and recent message history (to avoid repetition). No two users receive the same content.

### Timezone-aware delivery
The broadcast trigger runs every 10 minutes and checks each user's local hour using their stored IANA timezone. If it's 08:00 locally and they haven't received today's horoscope — it sends. Timezone is resolved automatically from city name via GPT.

### Human-in-the-loop subscription management
- Trial starts immediately on card pre-auth (no charge for 3 days)
- Stripe handles all recurring billing automatically
- Failed payments trigger user notification with renewal link
- Bot block detection automatically cancels Stripe subscription

### Repeat prevention
The last 7 sent horoscope previews are stored in DailyLogs. Before each generation, GPT is instructed to avoid repeating themes, symbols, rituals, or emotions from recent sends.

---

## Setup

### Script Properties (Extensions → Apps Script → Project Settings)

| Key | Value |
|-----|-------|
| `TELEGRAM_TOKEN` | Your bot token from @BotFather |
| `SHEET_ID` | Your Google Sheets document ID |
| `ADMIN_CHAT_ID` | Your Telegram chat ID for error notifications |
| `OPENAI_KEY` | OpenAI API key |
| `STRIPE_SECRET_KEY` | Stripe secret key |
| `STRIPE_PRICE_ID` | Stripe recurring price ID |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |

### Triggers (run once manually)
```javascript
setupAllTriggers(); // Sets up broadcast (every 10 min) + expiry check (every 6h)
```

### Webhook
```
POST https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
```
Register this URL in Telegram:
```
https://api.telegram.org/botYOUR_TOKEN/setWebhook?url=YOUR_DEPLOYMENT_URL
```

---

## Business Model

- **Price:** $4.99/month
- **Trial:** 3 days free (card required upfront)
- **Billing:** Automatic monthly via Stripe
- **Status:** Live with paying subscribers
