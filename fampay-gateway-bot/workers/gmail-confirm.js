import { ImapFlow } from 'imapflow';
import { db } from '../lib/firebase.js';
import { decryptSecret } from '../lib/crypto.js';
import { parseFamPayAlertEmail } from '../lib/fampay-parser.js';
import { confirmPaymentByUtr } from '../lib/orders.js';

const POLL_INTERVAL_MS = Math.max(5000, Number(process.env.POLL_INTERVAL_MS || 15000));
const IMAP_HOST = process.env.IMAP_HOST || 'imap.gmail.com';
const IMAP_PORT = Number(process.env.IMAP_PORT || 993);

function extractPlainTextFromRawSource(buffer) {
  if (!buffer) return '';
  const raw = buffer.toString('utf8');
  const decodedQuotedPrintable = raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isNaN(code) ? '' : String.fromCharCode(code);
    });
  return decodedQuotedPrintable;
}

async function pollMerchantInbox(merchant) {
  let appPassword;
  try {
    appPassword = decryptSecret(merchant.encrypted_app_password);
  } catch (err) {
    console.error(`[${merchant.merchant_id}] Failed to decrypt app password: ${err.message}`);
    return;
  }

  const client = new ImapFlow({
    host: IMAP_HOST,
    port: IMAP_PORT,
    secure: true,
    logger: false,
    auth: {
      user: merchant.gmail,
      pass: appPassword,
    },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');

    try {
      const uids = await client.search({ seen: false }, { uid: true });
      if (!uids || uids.length === 0) {
        return;
      }

      for await (const message of client.fetch(uids, { uid: true, envelope: true, source: true })) {
        const subject = String(message.envelope?.subject || '');
        const fromAddress = (message.envelope?.from || [])
          .map((addr) => `${addr.name || ''} ${addr.address || ''}`)
          .join(' ')
          .toLowerCase();

        const isCandidate =
          subject.toLowerCase().includes('fampay') ||
          subject.toLowerCase().includes('received') ||
          fromAddress.includes('fampay') ||
          fromAddress.includes('famapp');

        if (!isCandidate) {
          continue;
        }

        const bodyText = extractPlainTextFromRawSource(message.source);
        const parsed = parseFamPayAlertEmail(bodyText);

        if (!parsed) {
          continue;
        }

        const result = await confirmPaymentByUtr({
          upiId: merchant.upi_id,
          amount: parsed.amount,
          utr: parsed.utr,
          transactionId: parsed.transaction_id,
          senderUpi: parsed.sender_upi,
          source: 'imap_worker',
        });

        if (result.success) {
          console.log(
            `[${merchant.merchant_id}] PAID ${result.order_id} | ₹${result.amount.toFixed(2)} | UTR ${result.utr}`
          );
          await client.messageFlagsAdd(message.uid, ['\\Seen'], { uid: true });
        } else if (result.duplicate) {
          console.log(`[${merchant.merchant_id}] Duplicate UTR skipped: ${parsed.utr}`);
          await client.messageFlagsAdd(message.uid, ['\\Seen'], { uid: true });
        } else {
          console.log(
            `[${merchant.merchant_id}] No matching PENDING order for ₹${parsed.amount.toFixed(2)} (UTR ${parsed.utr})`
          );
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();
  } catch (err) {
    console.error(`[${merchant.merchant_id}] IMAP poll error: ${err.message}`);
    try {
      client.close();
    } catch {
      // ignore close errors
    }
  }
}

async function runSweep() {
  const snapshot = await db
    .collection('merchants')
    .where('active', '==', true)
    .get();

  const eligible = [];
  snapshot.forEach((doc) => {
    const data = doc.data();
    if (!data.test_mode && data.gmail && data.encrypted_app_password && data.upi_id) {
      eligible.push({ tg_id: doc.id, ...data });
    }
  });

  if (eligible.length === 0) {
    console.log('No active live merchants found to poll.');
    return;
  }

  for (const merchant of eligible) {
    await pollMerchantInbox(merchant);
  }
}

async function startWorker() {
  console.log(`Starting multi-tenant FamPay IMAP worker (interval: ${POLL_INTERVAL_MS}ms)`);
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runSweep();
    } catch (err) {
      console.error('Worker sweep error:', err.message);
    } finally {
      running = false;
    }
  };

  await tick();
  setInterval(tick, POLL_INTERVAL_MS);
}

startWorker().catch((err) => {
  console.error('Fatal worker startup error:', err);
  process.exit(1);
});
