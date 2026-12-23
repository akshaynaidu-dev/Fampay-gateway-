# fampay-gateway-bot

Open-source Node.js (ESM) FamPay UPI payment gateway built for **Vercel Serverless Functions**, **Firebase Firestore**, and a **Telegram Bot webhook (`grammy`)**. Designed for storefronts such as `birthdaygift.website` and `smartxerox.store` to accept collision-free UPI payments with automated email verification.

## Features

- **5-Step Telegram Onboarding**: Merchants register store name, 10-digit FamPay mobile number, UPI ID (`<mobile>@fam` quick button or custom VPA), Gmail address, and 16-character Google App Password (verified live via `imapflow`).
- **Dynamic Micro-Paise Collision Avoidance**: Reserves a unique payable amount per UPI ID for 5 minutes using Firestore transactions on `active_amounts/{sanitized_upi_id}_{paise}`. Supports `direction: "up"` (`+₹0.01` to `+₹0.99`, default) or `direction: "down"` (`-₹0.01` to `-₹0.99`).
- **REST API for Storefronts**: `POST /api/v1/order/create`, `POST /api/v1/order/status`, and `POST /api/v1/confirm-webhook`.
- **Encrypted Credentials & Hashed Keys**: Gmail App Passwords are encrypted at rest with **AES-256-GCM** (`ENCRYPTION_KEY`), and merchant API keys (`fam_live_...`) are stored as **SHA-256 hashes**.
- **Multi-Tenant Gmail IMAP Worker**: Standalone script (`workers/gmail-confirm.js`) for a persistent Node.js host, VPS, or Termux that polls all active merchants in Firestore, extracts amount + UTR, deduplicates via `used_utrs/{utr}`, marks orders `PAID`, and releases locks.

## Project Structure

- `package.json` — ESM configuration (`node >= 22`) and dependencies
- `vercel.json` — Vercel route rewrites for webhook and API endpoints
- `.env.example` — Required environment variables
- `lib/firebase.js` — Singleton Firebase Admin SDK initializer exporting `db`
- `lib/crypto.js` — AES-256-GCM encryption, SHA-256 key hashing, constant-time comparison
- `lib/amount-allocator.js` — Transactional 99-paise collision-avoidance allocator
- `lib/fampay-parser.js` — Safe regex parser for FamPay credit alert emails
- `lib/orders.js` — Shared order creation, API key validation, and UTR settlement transactions
- `api/webhook.js` — `grammy` Telegram bot webhook handler
- `api/v1/order/create.js` — Authenticated order creation endpoint returning QR data URL
- `api/v1/order/status.js` — Authenticated order status lookup endpoint
- `api/v1/confirm-webhook.js` — Secret-protected payment confirmation webhook
- `workers/gmail-confirm.js` — Multi-tenant IMAP polling worker

## 1. Prerequisites

1. A **Telegram Bot** created via [@BotFather](https://t.me/BotFather) (save the `TELEGRAM_BOT_TOKEN`).
2. A **Firebase Project** with **Firestore** enabled in Native mode.
   - Generate a Service Account key: **Project Settings → Service accounts → Generate new private key**.
   - Minify the JSON file to a single line for Vercel.
3. A **GitHub** account and a **Vercel** account.

## 2. Generate Secrets

Run these commands locally (Node.js 22+):

```bash
# WEBHOOK_SECRET (for external confirm-webhook callers)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# ENCRYPTION_KEY (64 hex chars / 32 bytes for AES-256-GCM app passwords)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# TELEGRAM_WEBHOOK_SECRET (optional but recommended)
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

## 3. Push to GitHub

```bash
cd fampay-gateway-bot
git init
git add .
git commit -m "Initial commit: fampay-gateway-bot"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/fampay-gateway-bot.git
git push -u origin main
```

## 4. Deploy to Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and import your `fampay-gateway-bot` repository.
2. Leave Framework Preset as **Other** and click **Deploy**.
3. Once deployed, open **Project Settings → Domains** and copy your production URL (e.g. `https://fampay-gateway-bot.vercel.app`). That is your `PUBLIC_BASE_URL`.
4. Open **Project Settings → Environment Variables** and add:
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_WEBHOOK_SECRET`
   - `FIREBASE_SERVICE_ACCOUNT` (single-line JSON string)
   - `PUBLIC_BASE_URL` (e.g. `https://fampay-gateway-bot.vercel.app`)
   - `WEBHOOK_SECRET`
   - `ENCRYPTION_KEY`
5. Go to **Deployments → Redeploy** so the new environment variables take effect.

## 5. Register the Telegram Webhook

Replace the placeholder values with your real token, Vercel domain, and webhook secret:

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<YOUR_PUBLIC_BASE_URL>/api/webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```

Verify the webhook is registered:

```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getWebhookInfo"
```

Open your bot in Telegram and send `/start`.

## 6. Run the Multi-Tenant Gmail IMAP Worker

Because Vercel serverless functions are short-lived, run the persistent IMAP poller on a VPS, Railway/Render background worker, Raspberry Pi, or Android Termux:

```bash
npm install
export FIREBASE_SERVICE_ACCOUNT='{"type":"service_account",...}'
export ENCRYPTION_KEY='<YOUR_64_HEX_ENCRYPTION_KEY>'
export POLL_INTERVAL_MS=15000
node workers/gmail-confirm.js
```

The worker queries all active, non-test-mode merchants from Firestore, decrypts each Gmail App Password strictly in memory, scans unread FamPay emails, extracts `amount` + `UTR`, deduplicates via `used_utrs/{utr}`, marks matching `PENDING` orders as `PAID`, and deletes the `active_amounts` lock.

## 7. Storefront Integration Example

```js
// Create an order on birthdaygift.website or smartxerox.store
const res = await fetch('https://your-app.vercel.app/api/v1/order/create', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': process.env.FAMPAY_API_KEY,
  },
  body: JSON.stringify({
    amount: 199,
    order_id: '<ORDER_ID>',
    direction: 'up', // or 'down'
  }),
});
const order = await res.json();
// Render order.qr_data_url or redirect mobile users to order.upi_intent
```

```js
// Poll order status
const statusRes = await fetch('https://your-app.vercel.app/api/v1/order/status', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': process.env.FAMPAY_API_KEY,
  },
  body: JSON.stringify({ order_id: '<ORDER_ID>' }),
});
const status = await statusRes.json();
```

## License

MIT
