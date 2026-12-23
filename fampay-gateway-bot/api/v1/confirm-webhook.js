import { safeEqual } from '../../lib/crypto.js';
import { confirmPaymentByUtr } from '../../lib/orders.js';

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
  }

  const expectedSecret = process.env.WEBHOOK_SECRET;
  if (!expectedSecret) {
    return res.status(500).json({
      success: false,
      error: 'WEBHOOK_SECRET is not configured on the server.',
    });
  }

  const providedSecret = req.headers['x-webhook-secret'];
  if (typeof providedSecret !== 'string' || !safeEqual(providedSecret, expectedSecret)) {
    return res.status(401).json({ success: false, error: 'Invalid X-Webhook-Secret header.' });
  }

  const body = parseBody(req);
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid JSON request body.' });
  }

  const {
    upi_id: upiId,
    amount,
    utr,
    transaction_id: transactionId = '',
    sender_upi: senderUpi = '',
  } = body;

  if (!upiId || amount === undefined || amount === null || !utr) {
    return res.status(400).json({
      success: false,
      error: 'Fields "upi_id", "amount", and "utr" are required.',
    });
  }

  try {
    const result = await confirmPaymentByUtr({
      upiId,
      amount,
      utr,
      transactionId,
      senderUpi,
      source: 'confirm_webhook',
    });

    if (result.duplicate) {
      return res.status(409).json(result);
    }

    if (result.matched === false) {
      return res.status(404).json(result);
    }

    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ success: false, error: err?.message || 'Confirmation failed.' });
  }
}
