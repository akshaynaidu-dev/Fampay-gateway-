import { validateMerchantApiKey, createOrderRecord } from '../../../lib/orders.js';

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

  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey !== 'string' || !apiKey.trim()) {
    return res.status(401).json({ success: false, error: 'Missing X-API-Key header.' });
  }

  try {
    const merchant = await validateMerchantApiKey(apiKey.trim());
    if (!merchant) {
      return res.status(401).json({ success: false, error: 'Invalid or inactive API key.' });
    }

    const body = parseBody(req);
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid JSON request body.' });
    }

    const { amount, order_id: orderId, direction = 'up' } = body;
    if (amount === undefined || amount === null) {
      return res.status(400).json({ success: false, error: 'Field "amount" is required.' });
    }
    if (direction !== 'up' && direction !== 'down') {
      return res.status(400).json({
        success: false,
        error: 'Field "direction" must be either "up" or "down".',
      });
    }

    const order = await createOrderRecord({
      merchant,
      amount,
      orderId,
      direction,
      source: 'api',
    });

    return res.status(200).json(order);
  } catch (err) {
    const message = err?.message || 'Unable to create order.';
    const statusCode =
      message.includes('already exists') || message.includes('currently locked') ? 409 : 400;
    return res.status(statusCode).json({ success: false, error: message });
  }
}
