import QRCode from 'qrcode';

export const LOCK_TTL_MS = 5 * 60 * 1000;
export const MAX_OFFSET_PAISE = 99;

export function buildSampleFamPayEmail(amount = '5.00'): string {
  const numAmount = Number.parseFloat(amount);
  const formatted = Number.isFinite(numAmount) && numAmount > 0 ? numAmount.toFixed(2) : '5.00';
  const randTx = randomHex(5).toUpperCase();
  const randUtr = String(Math.floor(100000000000 + Math.random() * 899999999999));
  const now = new Date();
  const datePart = now.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const timePart = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `You have successfully received ₹${formatted} from sender@upi Transaction ID: FMP${randTx} Date: ${timePart} IST, ${datePart} Updated Balance: ₹${(Number.parseFloat(formatted) + 100).toFixed(2)} UTR: ${randUtr}`;
}

export type OrderStatus = 'PENDING' | 'PAID' | 'EXPIRED';
export type AllocationDirection = 'up' | 'down';

export interface SandboxMerchant {
  merchant_id: string;
  tg_id: string;
  store_name: string;
  mobile: string;
  upi_id: string;
  gmail: string;
  api_key_hash: string;
  api_key_prefix: string;
  /** Held strictly in browser sandbox memory/localStorage so API Explorer can test live headers */
  sandbox_raw_api_key?: string;
  test_mode: boolean;
  active: boolean;
  created_at_iso: string;
}

export interface ActiveAmountLock {
  lock_id: string;
  upi_id: string;
  order_id: string;
  paise: number;
  amount: number;
  base_amount: number;
  offset_paise: number;
  direction: AllocationDirection;
  created_at_ms: number;
  expires_at_ms: number;
  expires_at: string;
}

export interface SandboxOrder {
  order_id: string;
  merchant_id: string;
  store_name: string;
  upi_id: string;
  base_amount: number;
  amount: number;
  paise: number;
  offset_paise: number;
  direction: AllocationDirection;
  lock_id: string;
  upi_intent: string;
  qr_data_url: string;
  status: OrderStatus;
  utr: string | null;
  transaction_id: string | null;
  sender_upi: string | null;
  source: 'api' | 'allocator_lab' | 'telegram_test' | 'seed';
  created_at_iso: string;
  expires_at_ms: number;
  expires_at_iso: string;
  paid_at_iso: string | null;
}

export interface UsedUtrRecord {
  utr: string;
  order_id: string;
  upi_id: string;
  amount: number;
  transaction_id: string | null;
  recorded_at_iso: string;
  source: string;
}

export interface ParsedFamPayEmail {
  amount: number;
  sender_upi: string;
  transaction_id: string;
  utr: string;
  date_text: string;
}

export interface SandboxState {
  merchants: SandboxMerchant[];
  orders: SandboxOrder[];
  activeLocks: Record<string, ActiveAmountLock>;
  usedUtrs: Record<string, UsedUtrRecord>;
  webhookSecret: string;
}

const MAX_EMAIL_TEXT_LENGTH = 20000;

export function parseFamPayAlertEmail(rawText: string): ParsedFamPayEmail | null {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return null;
  }

  const normalized = rawText
    .slice(0, MAX_EMAIL_TEXT_LENGTH)
    .replace(/<[^>]{0,256}>/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const receivedMatch = normalized.match(
    /successfully\s+received\s+(?:₹|INR|Rs\.?)\s*(\d{1,7}(?:\.\d{1,2})?)\s+from\s+([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+)/i
  );

  if (!receivedMatch) {
    return null;
  }

  const amount = Number.parseFloat(receivedMatch[1]);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  const txMatch = normalized.match(/Transaction\s+ID\s*:\s*([A-Za-z0-9_-]{4,64})/i);
  const utrMatch = normalized.match(/\bUTR\s*:\s*([A-Za-z0-9]{6,32})/i);
  const dateMatch = normalized.match(
    /Date\s*:\s*([^\r\n]{6,80}?)(?=\s+Updated\s+Balance\s*:|\s+UTR\s*:|$)/i
  );

  const utr = utrMatch ? utrMatch[1].trim() : '';
  if (!utr) {
    return null;
  }

  return {
    amount: Math.round(amount * 100) / 100,
    sender_upi: receivedMatch[2].trim(),
    transaction_id: txMatch ? txMatch[1].trim() : '',
    utr,
    date_text: dateMatch ? dateMatch[1].trim() : '',
  };
}

export function sanitizeUpiId(upiId: string): string {
  return String(upiId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._-]/g, '')
    .replace(/[^a-z0-9]/g, '_');
}

export function toPaise(amount: number): number {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Amount must be a positive finite number.');
  }
  return Math.round(num * 100);
}

export function fromPaise(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

export function lockDocId(upiId: string, paise: number): string {
  return `${sanitizeUpiId(upiId)}_${paise}`;
}

export function buildUpiIntent({
  upiId,
  storeName,
  amount,
  orderId,
}: {
  upiId: string;
  storeName: string;
  amount: number;
  orderId: string;
}): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: storeName || 'Merchant',
    am: Number(amount).toFixed(2),
    cu: 'INR',
    tn: `Order ${orderId}`,
  });
  return `upi://pay?${params.toString()}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateMerchantId(): string {
  return `mer_${randomHex(8)}`;
}

export function generateApiKey(): string {
  return `fam_live_${randomHex(18)}`;
}

export function generateOrderId(prefix = 'ORD'): string {
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${randomHex(2).toUpperCase()}`;
}

export async function createQrDataUrl(upiIntent: string): Promise<string> {
  return QRCode.toDataURL(upiIntent, {
    width: 300,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

export function allocateAmountInState(
  activeLocks: Record<string, ActiveAmountLock>,
  params: {
    upiId: string;
    baseAmount: number;
    orderId: string;
    direction?: AllocationDirection;
    nowMs?: number;
  }
): { lock: ActiveAmountLock; nextLocks: Record<string, ActiveAmountLock> } {
  const cleanUpi = params.upiId.trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,256}@[a-z]{2,64}$/.test(cleanUpi)) {
    throw new Error('Invalid UPI ID format. Use <handle>@<provider>.');
  }

  const direction: AllocationDirection = params.direction === 'down' ? 'down' : 'up';
  const basePaise = toPaise(params.baseAmount);
  const step = direction === 'down' ? -1 : 1;
  const nowMs = params.nowMs ?? Date.now();
  const expiresAtMs = nowMs + LOCK_TTL_MS;

  for (let offset = 0; offset <= MAX_OFFSET_PAISE; offset++) {
    const candidate = basePaise + offset * step;
    if (candidate < 1) continue;
    const id = lockDocId(cleanUpi, candidate);
    const existing = activeLocks[id];
    const isAvailable = !existing || existing.expires_at_ms <= nowMs;

    if (isAvailable) {
      const lock: ActiveAmountLock = {
        lock_id: id,
        upi_id: cleanUpi,
        order_id: params.orderId,
        paise: candidate,
        amount: fromPaise(candidate),
        base_amount: fromPaise(basePaise),
        offset_paise: offset * step,
        direction,
        created_at_ms: nowMs,
        expires_at_ms: expiresAtMs,
        expires_at: new Date(expiresAtMs).toISOString(),
      };

      return {
        lock,
        nextLocks: {
          ...activeLocks,
          [id]: lock,
        },
      };
    }
  }

  throw new Error(
    `All ${MAX_OFFSET_PAISE + 1} micro-paise slots around ₹${fromPaise(basePaise).toFixed(2)} (${direction}) are currently locked.`
  );
}

export function createInitialSandboxState(): SandboxState {
  return {
    merchants: [],
    orders: [],
    activeLocks: {},
    usedUtrs: {},
    webhookSecret: '',
  };
}
