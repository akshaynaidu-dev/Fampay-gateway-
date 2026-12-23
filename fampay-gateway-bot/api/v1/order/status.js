import { db } from '../../../lib/firebase.js';
import { validateMerchantApiKey, isValidOrderId } from '../../../lib/orders.js';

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

    const orderId = String(body.order_id || '').trim();
    if (!isValidOrderId(orderId)) {
      return res.status(400).json({ success: false, error: 'Valid "order_id" is required.' });
    }

    const orderSnap = await db.collection('orders').doc(orderId).get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: 'Order not found.' });
    }

    const order = orderSnap.data();
    if (order.merchant_id !== merchant.merchant_id) {
      return res.status(403).json({ success: false, error: 'Order does not belong to this API key.' });
    }

    let status = order.status;
    if (status === 'PENDING' && order.expires_at_iso && Date.parse(order.expires_at_iso) < Date.now()) {
      status = 'EXPIRED';
    }

    return res.status(200).json({
      order_id: order.order_id,
      amount: order.amount,
      status,
      utr: order.utr || null,
      paid_at: order.paid_at_iso || null,
    });
  } catch (err) {
    console.error('Order status error:', err.message);
    return res.status(500).json({ success: false, error: 'Unable to fetch order status.' });
  }
}
