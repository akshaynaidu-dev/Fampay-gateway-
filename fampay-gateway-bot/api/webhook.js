import { Bot, InlineKeyboard, Keyboard, InputFile, webhookCallback } from 'grammy';
import { ImapFlow } from 'imapflow';
import { db, Timestamp } from '../lib/firebase.js';
import {
  encryptSecret,
  hashApiKey,
  generateMerchantId,
  generateApiKey,
  safeEqual,
} from '../lib/crypto.js';
import { createOrderRecord } from '../lib/orders.js';

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const APP_PASSWORD_REGEX = /^[a-zA-Z0-9]{16}$/;

function mainMenuKeyboard() {
  return new Keyboard()
    .text('Get API Key')
    .text('My API Key')
    .row()
    .text('Documentation')
    .text('Support & Help')
    .row()
    .text('Cancel')
    .resized()
    .persistent();
}

function accountInlineKeyboard() {
  return new InlineKeyboard()
    .text('Test QR (/pay 10)', 'action_test_qr_10')
    .text('Stats', 'action_stats')
    .row()
    .text('Documentation', 'action_docs')
    .text('Delete API', 'action_delete_api');
}

function imapFailureKeyboard() {
  return new InlineKeyboard()
    .text('Save Anyway (Test Mode)', 'onboard_save_test_mode')
    .row()
    .text('Re-enter App Password', 'onboard_reenter_password')
    .text('Cancel', 'onboard_cancel');
}

function docsText() {
  const baseUrl = (process.env.PUBLIC_BASE_URL || 'https://your-deployment.vercel.app').replace(/\/$/, '');
  return [
    'FamPay Gateway API Documentation',
    '',
    '1) Create Order',
    `POST ${baseUrl}/api/v1/order/create`,
    'Header: X-API-Key: fam_live_...',
    'Body: { "amount": <number>, "order_id": "<ORDER_ID>", "direction": "up" }',
    'Returns: unique payable amount, upi_intent, qr_data_url, expires_at',
    '',
    '2) Check Order Status',
    `POST ${baseUrl}/api/v1/order/status`,
    'Header: X-API-Key: fam_live_...',
    'Body: { "order_id": "<ORDER_ID>" }',
    'Returns: { order_id, amount, status, utr, paid_at }',
    '',
    '3) Confirm Payment Webhook (for Gmail / SMS worker)',
    `POST ${baseUrl}/api/v1/confirm-webhook`,
    'Header: X-Webhook-Secret: <WEBHOOK_SECRET>',
    'Body: { "upi_id": "<UPI_ID>", "amount": <number>, "utr": "<UTR>", "transaction_id": "<TX_ID>" }',
    '',
    'Commands:',
    '/start - Open menu',
    '/pay 10 - Generate a live ₹10 test QR code',
  ].join('\n');
}

function appPasswordInstructions() {
  return [
    'Step 5/5: Send your 16-character Google App Password.',
    '',
    'How to generate it:',
    '1. Open myaccount.google.com',
    '2. Go to Security',
    '3. Enable 2-Step Verification (if not already on)',
    '4. Search "App passwords", create one named "FamPay Gateway", and paste the 16-letter code here.',
    '',
    'Spaces are stripped automatically. Your password is encrypted with AES-256-GCM before saving.',
  ].join('\n');
}

async function testImapLogin(gmail, appPassword) {
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || 'imap.gmail.com',
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    logger: false,
    auth: {
      user: gmail,
      pass: appPassword,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
  });

  try {
    await client.connect();
    await client.logout();
    return { ok: true };
  } catch (err) {
    try {
      client.close();
    } catch {
      // ignore close errors
    }
    return {
      ok: false,
      error: err?.responseText || err?.message || 'IMAP authentication failed.',
    };
  }
}

function getSessionRef(chatId) {
  return db.collection('bot_sessions').doc(String(chatId));
}

function getMerchantRef(tgId) {
  return db.collection('merchants').doc(String(tgId));
}

async function finalizeMerchantOnboarding(ctx, chatId, draft, appPassword, testMode) {
  const merchantId = generateMerchantId();
  const rawApiKey = generateApiKey();
  const apiKeyHash = hashApiKey(rawApiKey);
  const apiKeyPrefix = `${rawApiKey.slice(0, 14)}...${rawApiKey.slice(-4)}`;
  const encryptedAppPassword = appPassword ? encryptSecret(appPassword) : null;
  const nowMs = Date.now();

  const merchantRecord = {
    merchant_id: merchantId,
    tg_id: String(chatId),
    store_name: draft.store_name,
    mobile: draft.mobile,
    upi_id: draft.upi_id.toLowerCase(),
    gmail: draft.gmail.toLowerCase(),
    encrypted_app_password: encryptedAppPassword,
    api_key_hash: apiKeyHash,
    api_key_prefix: apiKeyPrefix,
    test_mode: Boolean(testMode),
    active: true,
    created_at: Timestamp.fromMillis(nowMs),
    created_at_iso: new Date(nowMs).toISOString(),
    updated_at: Timestamp.fromMillis(nowMs),
  };

  await getMerchantRef(chatId).set(merchantRecord);
  await getSessionRef(chatId).delete();

  const card = [
    'Merchant Account Ready',
    '',
    `Store: ${merchantRecord.store_name}`,
    `Merchant ID: ${merchantRecord.merchant_id}`,
    `UPI ID: ${merchantRecord.upi_id}`,
    `Gmail: ${merchantRecord.gmail}`,
    `Mode: ${merchantRecord.test_mode ? 'Test Mode (IMAP not verified)' : 'Live (IMAP verified)'}`,
    '',
    'Your API Key (shown once — save it securely):',
    rawApiKey,
    '',
    'Send /pay 10 anytime to generate a live test QR.',
  ].join('\n');

  await ctx.reply(card, {
    reply_markup: accountInlineKeyboard(),
  });
}

async function sendTestQr(ctx, tgId, amount) {
  const merchantSnap = await getMerchantRef(tgId).get();
  if (!merchantSnap.exists || !merchantSnap.data()?.active) {
    await ctx.reply('No active merchant profile found. Tap "Get API Key" to complete setup first.', {
      reply_markup: mainMenuKeyboard(),
    });
    return;
  }

  const merchant = { tg_id: merchantSnap.id, ...merchantSnap.data() };
  const order = await createOrderRecord({
    merchant,
    amount,
    direction: 'up',
    source: 'telegram_test',
  });

  const base64Data = order.qr_data_url.replace(/^data:image\/png;base64,/, '');
  const pngBuffer = Buffer.from(base64Data, 'base64');

  const caption = [
    `Test Payment QR`,
    `Order ID: ${order.order_id}`,
    `Base Amount: ₹${order.base_amount.toFixed(2)}`,
    `Exact Payable: ₹${order.amount.toFixed(2)} (offset ${order.offset_paise >= 0 ? '+' : ''}${order.offset_paise}p)`,
    `UPI ID: ${merchant.upi_id}`,
    `Expires: ${new Date(order.expires_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST`,
  ].join('\n');

  await ctx.replyWithPhoto(new InputFile(pngBuffer, `${order.order_id}.png`), {
    caption,
  });
}

async function sendStats(ctx, tgId) {
  const merchantSnap = await getMerchantRef(tgId).get();
  if (!merchantSnap.exists) {
    await ctx.reply('No merchant profile found yet. Tap "Get API Key" to start.');
    return;
  }
  const merchantId = merchantSnap.data().merchant_id;
  const ordersSnap = await db
    .collection('orders')
    .where('merchant_id', '==', merchantId)
    .limit(500)
    .get();

  let paidCount = 0;
  let pendingCount = 0;
  let totalVolume = 0;
  ordersSnap.forEach((doc) => {
    const o = doc.data();
    if (o.status === 'PAID') {
      paidCount += 1;
      totalVolume += Number(o.amount || 0);
    } else if (o.status === 'PENDING') {
      pendingCount += 1;
    }
  });

  await ctx.reply(
    [
      'Merchant Statistics (recent 500 orders)',
      '',
      `Paid Orders: ${paidCount}`,
      `Pending Orders: ${pendingCount}`,
      `Confirmed Volume: ₹${totalVolume.toFixed(2)}`,
    ].join('\n')
  );
}

function createBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error('Missing TELEGRAM_BOT_TOKEN environment variable.');
  }

  const bot = new Bot(token);

  bot.command('start', async (ctx) => {
    await ctx.reply(
      [
        'Welcome to FamPay Gateway Bot.',
        'Set up your UPI gateway in 5 quick steps and get an instant API key for your websites.',
        '',
        'Use the menu below to get started.',
      ].join('\n'),
      { reply_markup: mainMenuKeyboard() }
    );
  });

  bot.command('pay', async (ctx) => {
    const rawArg = (ctx.match || '').trim();
    const amount = Number.parseFloat(rawArg);
    if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
      await ctx.reply('Usage: /pay <amount> (between 1 and 100000). Example: /pay 10');
      return;
    }
    try {
      await sendTestQr(ctx, ctx.from.id, amount);
    } catch (err) {
      await ctx.reply(`Could not generate QR: ${err.message}`);
    }
  });

  bot.hears('Cancel', async (ctx) => {
    await getSessionRef(ctx.chat.id).delete();
    await ctx.reply('Cancelled. Choose an option from the menu whenever you are ready.', {
      reply_markup: mainMenuKeyboard(),
    });
  });

  bot.hears('Documentation', async (ctx) => {
    await ctx.reply(docsText(), { reply_markup: mainMenuKeyboard() });
  });

  bot.hears('Support & Help', async (ctx) => {
    await ctx.reply(
      [
        'Support & Help',
        '',
        'Common questions:',
        '• IMAP login failed? Verify 2-Step Verification is enabled and you used a 16-letter Google App Password (not your regular Gmail password).',
        '• Payment not confirming? Ensure the standalone workers/gmail-confirm.js script is running on a persistent host (VPS/Termux) with the same FIREBASE_SERVICE_ACCOUNT and ENCRYPTION_KEY.',
        '• Duplicate or lost API key? Use "Delete API" on your account card, then tap "Get API Key" to rotate cleanly.',
      ].join('\n'),
      { reply_markup: mainMenuKeyboard() }
    );
  });

  bot.hears('Get API Key', async (ctx) => {
    await getSessionRef(ctx.chat.id).set({
      step: 1,
      draft: {},
      updated_at: Timestamp.now(),
    });
    await ctx.reply('Step 1/5: Enter your Store or Merchant Name:', {
      reply_markup: mainMenuKeyboard(),
    });
  });

  bot.hears('My API Key', async (ctx) => {
    const snap = await getMerchantRef(ctx.from.id).get();
    if (!snap.exists || !snap.data()?.active) {
      await ctx.reply('You do not have an API key yet. Tap "Get API Key" to create one.', {
        reply_markup: mainMenuKeyboard(),
      });
      return;
    }
    const m = snap.data();
    await ctx.reply(
      [
        'Your Merchant Account',
        '',
        `Store: ${m.store_name}`,
        `Merchant ID: ${m.merchant_id}`,
        `UPI ID: ${m.upi_id}`,
        `Gmail: ${m.gmail}`,
        `API Key Prefix: ${m.api_key_prefix}`,
        `Mode: ${m.test_mode ? 'Test Mode' : 'Live (IMAP verified)'}`,
        '',
        'For security, only the key hash is stored. To rotate keys, tap "Delete API" and re-register.',
      ].join('\n'),
      { reply_markup: accountInlineKeyboard() }
    );
  });

  bot.callbackQuery('use_default_fam_upi', async (ctx) => {
    await ctx.answerCallbackQuery();
    const sessionRef = getSessionRef(ctx.chat.id);
    const snap = await sessionRef.get();
    if (!snap.exists || snap.data().step !== 3 || !snap.data().draft?.mobile) {
      await ctx.reply('Session expired. Tap "Get API Key" to start again.');
      return;
    }
    const defaultUpi = `${snap.data().draft.mobile}@fam`;
    const draft = { ...snap.data().draft, upi_id: defaultUpi };
    await sessionRef.set({
      step: 4,
      draft,
      updated_at: Timestamp.now(),
    });
    await ctx.reply(
      `UPI ID set to ${defaultUpi}\n\nStep 4/5: Send your Gmail address (where FamPay payment alert emails arrive):`
    );
  });

  bot.callbackQuery('onboard_save_test_mode', async (ctx) => {
    await ctx.answerCallbackQuery();
    const snap = await getSessionRef(ctx.chat.id).get();
    if (!snap.exists || !snap.data().draft?.gmail) {
      await ctx.reply('Session expired. Tap "Get API Key" to start over.');
      return;
    }
    const { draft, pending_app_password: pendingPassword } = snap.data();
    await finalizeMerchantOnboarding(ctx, ctx.chat.id, draft, pendingPassword || null, true);
  });

  bot.callbackQuery('onboard_reenter_password', async (ctx) => {
    await ctx.answerCallbackQuery();
    const sessionRef = getSessionRef(ctx.chat.id);
    const snap = await sessionRef.get();
    if (!snap.exists) {
      await ctx.reply('Session expired. Tap "Get API Key" to start again.');
      return;
    }
    await sessionRef.update({
      step: 5,
      pending_app_password: null,
      updated_at: Timestamp.now(),
    });
    await ctx.reply(appPasswordInstructions());
  });

  bot.callbackQuery('onboard_cancel', async (ctx) => {
    await ctx.answerCallbackQuery('Cancelled');
    await getSessionRef(ctx.chat.id).delete();
    await ctx.reply('Onboarding cancelled.', { reply_markup: mainMenuKeyboard() });
  });

  bot.callbackQuery('action_test_qr_10', async (ctx) => {
    await ctx.answerCallbackQuery('Generating ₹10 test QR...');
    try {
      await sendTestQr(ctx, ctx.from.id, 10);
    } catch (err) {
      await ctx.reply(`Could not generate QR: ${err.message}`);
    }
  });

  bot.callbackQuery('action_stats', async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendStats(ctx, ctx.from.id);
  });

  bot.callbackQuery('action_docs', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(docsText());
  });

  bot.callbackQuery('action_delete_api', async (ctx) => {
    await ctx.answerCallbackQuery();
    const confirmKb = new InlineKeyboard()
      .text('Confirm Delete', 'action_delete_api_confirm')
      .text('Keep Account', 'action_delete_api_cancel');
    await ctx.reply(
      'Are you sure you want to delete your API key? Storefronts using it will stop working immediately.',
      { reply_markup: confirmKb }
    );
  });

  bot.callbackQuery('action_delete_api_confirm', async (ctx) => {
    await ctx.answerCallbackQuery('Deleted');
    await getMerchantRef(ctx.from.id).delete();
    await ctx.reply('Your API key and merchant credentials have been deleted.', {
      reply_markup: mainMenuKeyboard(),
    });
  });

  bot.callbackQuery('action_delete_api_cancel', async (ctx) => {
    await ctx.answerCallbackQuery('Kept');
    await ctx.reply('Account kept active.');
  });

  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) {
      return;
    }

    const sessionRef = getSessionRef(ctx.chat.id);
    const snap = await sessionRef.get();
    if (!snap.exists) {
      await ctx.reply('Tap "Get API Key" to set up your FamPay gateway.', {
        reply_markup: mainMenuKeyboard(),
      });
      return;
    }

    const session = snap.data();
    const draft = { ...(session.draft || {}) };

    if (session.step === 1) {
      if (text.length < 2 || text.length > 60) {
        await ctx.reply('Please enter a valid Store / Merchant Name (2 to 60 characters).');
        return;
      }
      draft.store_name = text;
      await sessionRef.set({ step: 2, draft, updated_at: Timestamp.now() });
      await ctx.reply('Step 2/5: Enter your 10-digit FamPay Mobile Number:');
      return;
    }

    if (session.step === 2) {
      const digits = text.replace(/\D/g, '').slice(-10);
      if (!MOBILE_REGEX.test(digits)) {
        await ctx.reply('Please enter a valid 10-digit Indian mobile number starting with 6-9.');
        return;
      }
      draft.mobile = digits;
      await sessionRef.set({ step: 3, draft, updated_at: Timestamp.now() });
      const quickUpi = `${digits}@fam`;
      await ctx.reply(
        `Step 3/5: Enter your FamPay UPI ID, or tap the quick button below to use ${quickUpi}:`,
        {
          reply_markup: new InlineKeyboard().text(`Use ${quickUpi}`, 'use_default_fam_upi'),
        }
      );
      return;
    }

    if (session.step === 3) {
      const upi = text.toLowerCase();
      if (!UPI_REGEX.test(upi)) {
        await ctx.reply('Invalid UPI ID format. Use <handle>@<provider>.');
        return;
      }
      draft.upi_id = upi;
      await sessionRef.set({ step: 4, draft, updated_at: Timestamp.now() });
      await ctx.reply('Step 4/5: Send your Gmail address (for FamPay payment alert emails):');
      return;
    }

    if (session.step === 4) {
      const gmail = text.toLowerCase();
      if (!EMAIL_REGEX.test(gmail)) {
        await ctx.reply('Please enter a valid Gmail address.');
        return;
      }
      draft.gmail = gmail;
      await sessionRef.set({ step: 5, draft, updated_at: Timestamp.now() });
      await ctx.reply(appPasswordInstructions());
      return;
    }

    if (session.step === 5) {
      const stripped = text.replace(/\s+/g, '');
      if (!APP_PASSWORD_REGEX.test(stripped)) {
        await ctx.reply(
          'That does not look like a 16-character Google App Password. Spaces are stripped automatically—please paste the 16 characters again.'
        );
        return;
      }

      await ctx.reply('Verifying IMAP login with Gmail...');
      const check = await testImapLogin(draft.gmail, stripped);

      if (check.ok) {
        await finalizeMerchantOnboarding(ctx, ctx.chat.id, draft, stripped, false);
        return;
      }

      await sessionRef.set({
        step: 5,
        draft,
        pending_app_password: stripped,
        updated_at: Timestamp.now(),
      });

      await ctx.reply(
        `IMAP verification failed: ${check.error}\n\nYou can double-check your App Password or save in Test Mode for now.`,
        { reply_markup: imapFailureKeyboard() }
      );
    }
  });

  return bot;
}

let cachedHandler = null;

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'fampay-gateway-bot-webhook' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (expectedSecret) {
    const providedSecret = req.headers['x-telegram-bot-api-secret-token'];
    if (typeof providedSecret !== 'string' || !safeEqual(providedSecret, expectedSecret)) {
      return res.status(401).json({ error: 'Invalid Telegram webhook secret token' });
    }
  }

  try {
    if (!cachedHandler) {
      const bot = createBot();
      cachedHandler = webhookCallback(bot, 'http');
    }
    return await cachedHandler(req, res);
  } catch (err) {
    console.error('Telegram webhook error:', err.message);
    return res.status(500).json({ error: 'Webhook handler error' });
  }
}
