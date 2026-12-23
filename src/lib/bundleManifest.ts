import packageJsonRaw from '../../fampay-gateway-bot/package.json?raw';
import vercelJsonRaw from '../../fampay-gateway-bot/vercel.json?raw';
import envExampleRaw from '../../fampay-gateway-bot/.env.example?raw';
import gitignoreRaw from '../../fampay-gateway-bot/.gitignore?raw';
import readmeRaw from '../../fampay-gateway-bot/README.md?raw';
import firebaseJsRaw from '../../fampay-gateway-bot/lib/firebase.js?raw';
import cryptoJsRaw from '../../fampay-gateway-bot/lib/crypto.js?raw';
import allocatorJsRaw from '../../fampay-gateway-bot/lib/amount-allocator.js?raw';
import parserJsRaw from '../../fampay-gateway-bot/lib/fampay-parser.js?raw';
import ordersJsRaw from '../../fampay-gateway-bot/lib/orders.js?raw';
import webhookJsRaw from '../../fampay-gateway-bot/api/webhook.js?raw';
import orderCreateJsRaw from '../../fampay-gateway-bot/api/v1/order/create.js?raw';
import orderStatusJsRaw from '../../fampay-gateway-bot/api/v1/order/status.js?raw';
import confirmWebhookJsRaw from '../../fampay-gateway-bot/api/v1/confirm-webhook.js?raw';
import workerJsRaw from '../../fampay-gateway-bot/workers/gmail-confirm.js?raw';

export interface BundleFileEntry {
  path: string;
  group: 'Config' | 'Core Library' | 'Serverless API' | 'Worker' | 'Docs';
  language: string;
  summary: string;
  content: string;
}

export const BUNDLE_FILES: BundleFileEntry[] = [
  {
    path: 'package.json',
    group: 'Config',
    language: 'json',
    summary: 'ESM module setup (Node >= 22) with firebase-admin, grammy, qrcode, and imapflow.',
    content: packageJsonRaw,
  },
  {
    path: 'vercel.json',
    group: 'Config',
    language: 'json',
    summary: 'Vercel rewrites for /api/webhook and /api/v1/* endpoints with function durations.',
    content: vercelJsonRaw,
  },
  {
    path: '.env.example',
    group: 'Config',
    language: 'env',
    summary: 'Required environment variables for Telegram, Firestore, webhook auth, and AES-256-GCM encryption.',
    content: envExampleRaw,
  },
  {
    path: '.gitignore',
    group: 'Config',
    language: 'text',
    summary: 'Excludes node_modules, local .env files, and Vercel artifacts.',
    content: gitignoreRaw,
  },
  {
    path: 'lib/firebase.js',
    group: 'Core Library',
    language: 'javascript',
    summary: 'Singleton Firebase Admin SDK initialization exporting db, FieldValue, and Timestamp.',
    content: firebaseJsRaw,
  },
  {
    path: 'lib/crypto.js',
    group: 'Core Library',
    language: 'javascript',
    summary: 'AES-256-GCM app password encryption, SHA-256 API key hashing, and timing-safe comparisons.',
    content: cryptoJsRaw,
  },
  {
    path: 'lib/amount-allocator.js',
    group: 'Core Library',
    language: 'javascript',
    summary: 'Transactional 99-paise collision-avoidance allocator with 5-minute lock expiry and lock release.',
    content: allocatorJsRaw,
  },
  {
    path: 'lib/fampay-parser.js',
    group: 'Core Library',
    language: 'javascript',
    summary: 'Safe linear-time regex parser extracting amount, sender_upi, transaction_id, utr, and date_text.',
    content: parserJsRaw,
  },
  {
    path: 'lib/orders.js',
    group: 'Core Library',
    language: 'javascript',
    summary: 'Shared transactional order creation, API key validation, and UTR settlement helpers.',
    content: ordersJsRaw,
  },
  {
    path: 'api/webhook.js',
    group: 'Serverless API',
    language: 'javascript',
    summary: 'Grammy Telegram bot webhook with 5-step onboarding, IMAP verification, and /pay QR command.',
    content: webhookJsRaw,
  },
  {
    path: 'api/v1/order/create.js',
    group: 'Serverless API',
    language: 'javascript',
    summary: 'POST endpoint authenticated via X-API-Key returning unique payable amount and QR data URL.',
    content: orderCreateJsRaw,
  },
  {
    path: 'api/v1/order/status.js',
    group: 'Serverless API',
    language: 'javascript',
    summary: 'POST endpoint authenticated via X-API-Key returning status, exact amount, UTR, and paid_at.',
    content: orderStatusJsRaw,
  },
  {
    path: 'api/v1/confirm-webhook.js',
    group: 'Serverless API',
    language: 'javascript',
    summary: 'Secret-protected confirmation endpoint deduplicating via used_utrs/{utr} in a transaction.',
    content: confirmWebhookJsRaw,
  },
  {
    path: 'workers/gmail-confirm.js',
    group: 'Worker',
    language: 'javascript',
    summary: 'Standalone multi-tenant IMAP poller for VPS/Termux scanning all active Firestore merchants.',
    content: workerJsRaw,
  },
  {
    path: 'README.md',
    group: 'Docs',
    language: 'markdown',
    summary: 'Step-by-step GitHub, Vercel, environment variable, setWebhook curl, and worker deployment guide.',
    content: readmeRaw,
  },
];
