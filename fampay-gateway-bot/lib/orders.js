import QRCode from 'qrcode';
import { db, Timestamp } from './firebase.js';
import { hashApiKey, generateOrderId } from './crypto.js';
import {
  allocateUniqueAmount,
  lockDocId,
  toPaise,
  fromPaise,
} from './amount-allocator.js';

const SAFE_ORDER_ID_REGEX = /^[A-Za-z0-9_-]{3,80}$/;

export function isValidOrderId(orderId) {
  return typeof orderId === 'string' && SAFE_ORDER_ID_REGEX.test(orderId);
}

export function buildUpiIntent({ upiId, storeName, amount, orderId }) {
  const formattedAmount = Number(amount).toFixed(2);
  const params = new URLSearchParams({
    pa: upiId,
    pn: storeName || 'Merchant',
    am: formattedAmount,
    cu: 'INR',
    tn: `Order ${orderId}`,
  });
  return `upi://pay?${params.toString()}`;
}

export async function validateMerchantApiKey(rawApiKey) {
  if (typeof rawApiKey !== 'string' || !rawApiKey.startsWith('fam_live_')) {
    return null;
  }

  const keyHash = hashApiKey(rawApiKey.trim());
  const snapshot = await db
    .collection('merchants')
    .where('api_key_hash', '==', keyHash)
    .where('active', '==', true)
    .limit(1)
    .get();

  if (snapshot.empty) {
    return null;
  }

  const doc = snapshot.docs[0];
  return { tg_id: doc.id, ...doc.data() };
}

export async function createOrderRecord({
  merchant,
  amount,
  orderId,
  direction = 'up',
  source = 'api',
}) {
  const numericAmount = Number(amount);
  if (
    !Number.isFinite(numericAmount) ||
    numericAmount < 1 ||
    numericAmount > 100000
  ) {
    throw new Error('Amount must be between ₹1.00 and ₹100,000.00.');
  }

  const finalOrderId = orderId ? String(orderId).trim() : generateOrderId();
  if (!isValidOrderId(finalOrderId)) {
    throw new Error(
      'Invalid order_id. Use 3-80 characters containing letters, numbers, underscores, or hyphens.'
    );
  }

  const orderRef = db.collection('orders').doc(finalOrderId);
  const existing = await orderRef.get();
  if (existing.exists) {
    throw new Error(`Order ID "${finalOrderId}" already exists.`);
  }

  const allocation = await allocateUniqueAmount({
    upiId: merchant.upi_id,
    baseAmount: numericAmount,
    orderId: finalOrderId,
    direction: direction === 'down' ? 'down' : 'up',
  });

  const upiIntent = buildUpiIntent({
    upiId: merchant.upi_id,
    storeName: merchant.store_name,
    amount: allocation.amount,
    orderId: finalOrderId,
  });

  const qrDataUrl = await QRCode.toDataURL(upiIntent, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
  });

  const nowMs = Date.now();
  const orderDoc = {
    order_id: finalOrderId,
    merchant_id: merchant.merchant_id,
    merchant_tg_id: String(merchant.tg_id || ''),
    store_name: merchant.store_name,
    upi_id: String(merchant.upi_id).trim().toLowerCase(),
    base_amount: allocation.base_amount,
    amount: allocation.amount,
    paise: allocation.paise,
    offset_paise: allocation.offset_paise,
    direction: allocation.direction,
    lock_id: allocation.lock_id,
    upi_intent: upiIntent,
    status: 'PENDING',
    utr: null,
    transaction_id: null,
    sender_upi: null,
    source,
    created_at: Timestamp.fromMillis(nowMs),
    created_at_iso: new Date(nowMs).toISOString(),
    expires_at: Timestamp.fromMillis(Date.parse(allocation.expires_at)),
    expires_at_iso: allocation.expires_at,
    paid_at: null,
    paid_at_iso: null,
  };

  await orderRef.set(orderDoc);

  return {
    success: true,
    order_id: finalOrderId,
    base_amount: allocation.base_amount,
    amount: allocation.amount,
    offset_paise: allocation.offset_paise,
    direction: allocation.direction,
    upi_intent: upiIntent,
    qr_data_url: qrDataUrl,
    expires_at: allocation.expires_at,
    status: 'PENDING',
  };
}

export async function confirmPaymentByUtr({
  upiId,
  amount,
  utr,
  transactionId = '',
  senderUpi = '',
  source = 'webhook',
}) {
  const cleanUpi = String(upiId || '').trim().toLowerCase();
  const cleanUtr = String(utr || '').trim().toUpperCase();
  if (!cleanUpi || !/^[A-Za-z0-9]{6,32}$/.test(cleanUtr)) {
    throw new Error('Valid upi_id and UTR (6-32 alphanumeric chars) are required.');
  }

  const exactPaise = toPaise(amount);
  const exactAmount = fromPaise(exactPaise);
  const utrRef = db.collection('used_utrs').doc(cleanUtr);
  const lockRef = db.collection('active_amounts').doc(lockDocId(cleanUpi, exactPaise));

  return db.runTransaction(async (tx) => {
    const utrSnap = await tx.get(utrRef);
    if (utrSnap.exists) {
      return {
        success: false,
        duplicate: true,
        status: 'DUPLICATE_UTR',
        message: `UTR ${cleanUtr} has already been processed.`,
        order_id: utrSnap.data()?.order_id || null,
      };
    }

    const lockSnap = await tx.get(lockRef);
    let orderSnap = null;
    let orderRef = null;

    if (lockSnap.exists && lockSnap.data()?.order_id) {
      const candidateRef = db.collection('orders').doc(lockSnap.data().order_id);
      const candidateSnap = await tx.get(candidateRef);
      if (
        candidateSnap.exists &&
        candidateSnap.data()?.status === 'PENDING' &&
        candidateSnap.data()?.upi_id === cleanUpi &&
        candidateSnap.data()?.paise === exactPaise
      ) {
        orderRef = candidateRef;
        orderSnap = candidateSnap;
      }
    }

    if (!orderSnap) {
      const fallbackQuery = db
        .collection('orders')
        .where('upi_id', '==', cleanUpi)
        .where('paise', '==', exactPaise)
        .where('status', '==', 'PENDING')
        .limit(1);
      const fallbackResult = await tx.get(fallbackQuery);
      if (!fallbackResult.empty) {
        orderSnap = fallbackResult.docs[0];
        orderRef = orderSnap.ref;
      }
    }

    if (!orderSnap || !orderRef) {
      return {
        success: false,
        matched: false,
        status: 'NO_MATCHING_ORDER',
        message: `No PENDING order found for ${cleanUpi} at ₹${exactAmount.toFixed(2)}.`,
      };
    }

    const paidAtMs = Date.now();
    const paidAtIso = new Date(paidAtMs).toISOString();
    const orderData = orderSnap.data();

    tx.set(utrRef, {
      utr: cleanUtr,
      order_id: orderData.order_id,
      merchant_id: orderData.merchant_id,
      upi_id: cleanUpi,
      amount: exactAmount,
      paise: exactPaise,
      transaction_id: String(transactionId || '').trim() || null,
      sender_upi: String(senderUpi || '').trim() || null,
      source,
      recorded_at: Timestamp.fromMillis(paidAtMs),
    });

    tx.update(orderRef, {
      status: 'PAID',
      utr: cleanUtr,
      transaction_id: String(transactionId || '').trim() || null,
      sender_upi: String(senderUpi || '').trim() || null,
      paid_at: Timestamp.fromMillis(paidAtMs),
      paid_at_iso: paidAtIso,
      confirmation_source: source,
    });

    tx.delete(lockRef);

    return {
      success: true,
      matched: true,
      order_id: orderData.order_id,
      amount: exactAmount,
      utr: cleanUtr,
      transaction_id: String(transactionId || '').trim() || null,
      status: 'PAID',
      paid_at: paidAtIso,
      lock_released: true,
    };
  });
}
