const MAX_EMAIL_TEXT_LENGTH = 20000;

/**
 * Parses FamPay credit alert email body text.
 * Expected format:
 * "You have successfully received ₹<amount> from <sender_upi> Transaction ID: <transaction_id> Date: <date_text> Updated Balance: ₹<balance> UTR: <utr>"
 *
 * @param {string} rawText
 * @returns {{ amount: number, sender_upi: string, transaction_id: string, utr: string, date_text: string } | null}
 */
export function parseFamPayAlertEmail(rawText) {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return null;
  }

  // Collapse whitespace safely on bounded input to prevent excessive scanning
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

  const senderUpi = receivedMatch[2].trim();

  const txMatch = normalized.match(
    /Transaction\s+ID\s*:\s*([A-Za-z0-9_-]{4,64})/i
  );
  const utrMatch = normalized.match(/\bUTR\s*:\s*([A-Za-z0-9]{6,32})/i);
  const dateMatch = normalized.match(
    /Date\s*:\s*([^\r\n]{6,80}?)(?=\s+Updated\s+Balance\s*:|\s+UTR\s*:|$)/i
  );

  const transactionId = txMatch ? txMatch[1].trim() : '';
  const utr = utrMatch ? utrMatch[1].trim() : '';
  const dateText = dateMatch ? dateMatch[1].trim() : '';

  if (!utr) {
    return null;
  }

  return {
    amount: Math.round(amount * 100) / 100,
    sender_upi: senderUpi,
    transaction_id: transactionId,
    utr,
    date_text: dateText,
  };
}
