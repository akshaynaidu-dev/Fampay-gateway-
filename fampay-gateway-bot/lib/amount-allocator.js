import { db, Timestamp } from './firebase.js';

export const LOCK_TTL_MS = 5 * 60 * 1000;
export const MAX_OFFSET_PAISE = 99;

export function sanitizeUpiId(upiId) {
  return String(upiId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._-]/g, '')
    .replace(/[^a-z0-9]/g, '_');
}

export function toPaise(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Amount must be a positive finite number.');
  }
  return Math.round(num * 100);
}

export function fromPaise(paise) {
  return Number((paise / 100).toFixed(2));
}

export function lockDocId(upiId, paise) {
  return `${sanitizeUpiId(upiId)}_${paise}`;
}

/**
 * Reserves a unique payable amount per UPI ID for 5 minutes using a Firestore transaction.
 * Scans up to 99 paise offsets in the requested direction ("up" default, or "down").
 *
 * @param {object} params
 * @param {string} params.upiId
 * @param {number} params.baseAmount
 * @param {string} params.orderId
 * @param {'up'|'down'} [params.direction='up']
 * @returns {Promise<{ base_amount: number, amount: number, paise: number, offset_paise: number, direction: 'up'|'down', expires_at: string, lock_id: string }>}
 */
export async function allocateUniqueAmount({
  upiId,
  baseAmount,
  orderId,
  direction = 'up',
}) {
  const cleanUpi = String(upiId || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,256}@[a-z]{2,64}$/.test(cleanUpi)) {
    throw new Error('Invalid UPI ID format.');
  }

  const resolvedDirection = direction === 'down' ? 'down' : 'up';
  const basePaise = toPaise(baseAmount);
  const step = resolvedDirection === 'down' ? -1 : 1;

  const candidatePaiseList = [];
  for (let offset = 0; offset <= MAX_OFFSET_PAISE; offset++) {
    const candidate = basePaise + offset * step;
    if (candidate >= 1) {
      candidatePaiseList.push({ candidate, offset: offset * step });
    }
  }

  if (candidatePaiseList.length === 0) {
    throw new Error('No valid payable amounts available for this base amount.');
  }

  const result = await db.runTransaction(async (tx) => {
    const nowMs = Date.now();
    const expiresAtMs = nowMs + LOCK_TTL_MS;
    const expiresTimestamp = Timestamp.fromMillis(expiresAtMs);

    const refs = candidatePaiseList.map(({ candidate }) =>
      db.collection('active_amounts').doc(lockDocId(cleanUpi, candidate))
    );

    const snapshots = await tx.getAll(...refs);

    for (let i = 0; i < snapshots.length; i++) {
      const snap = snapshots[i];
      const { candidate, offset } = candidatePaiseList[i];
      const data = snap.exists ? snap.data() : null;
      const existingExpiryMs =
        data?.expires_at && typeof data.expires_at.toMillis === 'function'
          ? data.expires_at.toMillis()
          : Number(data?.expires_at_ms || 0);

      const isAvailable = !snap.exists || existingExpiryMs <= nowMs;

      if (isAvailable) {
        const lockId = lockDocId(cleanUpi, candidate);
        tx.set(refs[i], {
          lock_id: lockId,
          upi_id: cleanUpi,
          order_id: orderId,
          paise: candidate,
          amount: fromPaise(candidate),
          base_amount: fromPaise(basePaise),
          offset_paise: offset,
          direction: resolvedDirection,
          created_at: Timestamp.fromMillis(nowMs),
          expires_at: expiresTimestamp,
          expires_at_ms: expiresAtMs,
        });

        return {
          lock_id: lockId,
          base_amount: fromPaise(basePaise),
          amount: fromPaise(candidate),
          paise: candidate,
          offset_paise: offset,
          direction: resolvedDirection,
          expires_at: new Date(expiresAtMs).toISOString(),
        };
      }
    }

    throw new Error(
      `All ${MAX_OFFSET_PAISE + 1} micro-paise slots around ₹${fromPaise(basePaise).toFixed(2)} (${resolvedDirection}) are currently locked. Please retry shortly.`
    );
  });

  return result;
}

/**
 * Releases an active amount lock immediately once paid or expired.
 *
 * @param {string} upiId
 * @param {number} paise
 */
export async function releaseAmountLock(upiId, paise) {
  const cleanPaise = Number(paise);
  if (!Number.isInteger(cleanPaise) || cleanPaise < 1) {
    return { released: false };
  }
  const ref = db.collection('active_amounts').doc(lockDocId(upiId, cleanPaise));
  await ref.delete();
  return { released: true, lock_id: ref.id };
}
