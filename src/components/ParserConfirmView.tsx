import { useState, useMemo, useEffect } from 'react';
import { CheckCircle2, AlertCircle, Send, FileText, Trash2 } from 'lucide-react';
import {
  SandboxMerchant,
  UsedUtrRecord,
  buildSampleFamPayEmail,
  parseFamPayAlertEmail,
} from '../lib/gatewayEngine';

interface ConfirmationResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

interface ParserConfirmViewProps {
  merchants: SandboxMerchant[];
  usedUtrs: Record<string, UsedUtrRecord>;
  webhookSecret: string;
  onConfirmPayment: (payload: {
    upi_id: string;
    amount: number;
    utr: string;
    transaction_id: string;
    sender_upi: string;
    source: string;
  }) => ConfirmationResult;
}

export function ParserConfirmView({
  merchants,
  usedUtrs,
  webhookSecret,
  onConfirmPayment,
}: ParserConfirmViewProps) {
  const [rawEmail, setRawEmail] = useState('');
  const [selectedUpi, setSelectedUpi] = useState(merchants[0]?.upi_id || '');
  const [lastResult, setLastResult] = useState<ConfirmationResult | null>(null);

  useEffect(() => {
    if (!selectedUpi && merchants[0]?.upi_id) {
      setSelectedUpi(merchants[0].upi_id);
    }
  }, [merchants, selectedUpi]);

  const parsed = useMemo(() => parseFamPayAlertEmail(rawEmail), [rawEmail]);
  const utrList = useMemo(
    () =>
      Object.values(usedUtrs).sort((a, b) =>
        b.recorded_at_iso.localeCompare(a.recorded_at_iso)
      ),
    [usedUtrs]
  );

  function handleLoadSample() {
    setRawEmail(buildSampleFamPayEmail('5.00'));
    setLastResult(null);
  }

  function handleClear() {
    setRawEmail('');
    setLastResult(null);
  }

  function handleConfirm() {
    if (!parsed || !selectedUpi.trim()) return;
    const result = onConfirmPayment({
      upi_id: selectedUpi.trim(),
      amount: parsed.amount,
      utr: parsed.utr,
      transaction_id: parsed.transaction_id,
      sender_upi: parsed.sender_upi,
      source: 'confirm_webhook',
    });
    setLastResult(result);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          FamPay email parser &amp; confirmation
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Paste a real FamPay credit alert email to verify regex extraction, then trigger the
          idempotent confirmation webhook to mark a matching <span className="font-mono">PENDING</span>{' '}
          order as <span className="font-mono">PAID</span> and free its lock.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Raw Email Input */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Raw credit alert email</h2>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                Load sample email
              </button>
              {rawEmail && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>
          </div>

          <textarea
            value={rawEmail}
            onChange={(e) => {
              setRawEmail(e.target.value);
              setLastResult(null);
            }}
            rows={6}
            placeholder="Paste a FamPay credit alert email here, or click 'Load sample email' above to test the parser format."
            aria-label="Raw FamPay alert email body"
            className="mt-3 w-full rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
          />

          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-700">
              Receiving Merchant UPI ID
            </label>
            {merchants.length > 0 ? (
              <select
                value={selectedUpi}
                onChange={(e) => setSelectedUpi(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              >
                {merchants.map((m) => (
                  <option key={m.merchant_id} value={m.upi_id}>
                    {m.store_name} ({m.upi_id})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={selectedUpi}
                onChange={(e) => setSelectedUpi(e.target.value)}
                placeholder="Enter receiving UPI ID (or onboard a merchant first)"
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
            )}
          </div>

          <button
            type="button"
            disabled={!parsed || !selectedUpi.trim()}
            onClick={handleConfirm}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            Run POST /api/v1/confirm-webhook
          </button>
          <p className="mt-2 text-center font-mono text-[11px] text-slate-500">
            {webhookSecret
              ? 'X-Webhook-Secret configured in workspace'
              : 'No X-Webhook-Secret set yet (configure in API Explorer)'}
          </p>
        </section>

        {/* Parsed Output + Webhook Result */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-6 space-y-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Extracted fields</h2>
              {rawEmail.trim().length === 0 ? null : parsed ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Valid FamPay alert
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  No match
                </span>
              )}
            </div>

            {rawEmail.trim().length === 0 ? (
              <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                Paste a FamPay credit alert email on the left or click “Load sample email” to
                inspect extracted fields.
              </p>
            ) : parsed ? (
              <dl className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200 bg-slate-50 text-xs">
                <div className="flex justify-between gap-4 px-3.5 py-2.5">
                  <dt className="text-slate-500">amount</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                    ₹{parsed.amount.toFixed(2)} ({parsed.amount})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 px-3.5 py-2.5">
                  <dt className="text-slate-500">sender_upi</dt>
                  <dd className="font-mono text-slate-800">{parsed.sender_upi}</dd>
                </div>
                <div className="flex justify-between gap-4 px-3.5 py-2.5">
                  <dt className="text-slate-500">transaction_id</dt>
                  <dd className="font-mono text-slate-800">{parsed.transaction_id || '—'}</dd>
                </div>
                <div className="flex justify-between gap-4 px-3.5 py-2.5">
                  <dt className="text-slate-500">utr</dt>
                  <dd className="font-mono font-medium text-slate-900">{parsed.utr}</dd>
                </div>
                <div className="flex justify-between gap-4 px-3.5 py-2.5">
                  <dt className="text-slate-500">date_text</dt>
                  <dd className="font-mono text-slate-800 text-right">
                    {parsed.date_text || '—'}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                Could not parse a FamPay credit alert. Ensure the email includes “successfully
                received ₹... from ...” and a valid “UTR: ...” field.
              </p>
            )}
          </div>

          {lastResult && (
            <div className="border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between text-xs">
                <h3 className="font-semibold text-slate-900">Webhook response</h3>
                <span
                  className={`font-mono font-semibold ${
                    lastResult.httpStatus === 200
                      ? 'text-emerald-700'
                      : lastResult.httpStatus === 409
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  HTTP {lastResult.httpStatus}
                </span>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                {JSON.stringify(lastResult.body, null, 2)}
              </pre>
            </div>
          )}
        </section>
      </div>

      {/* Used UTR Idempotency Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            <span className="font-mono text-xs">used_utrs</span> idempotency ledger
          </h2>
          <p className="text-xs text-slate-500">
            Submitting the same UTR again returns HTTP 409 Conflict to block double settlement.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="px-4 py-2.5 font-medium">UTR</th>
                <th className="px-4 py-2.5 font-medium">Order ID</th>
                <th className="px-4 py-2.5 font-medium">UPI ID</th>
                <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                <th className="px-4 py-2.5 font-medium">Transaction ID</th>
                <th className="px-4 py-2.5 font-medium">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {utrList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No UTRs recorded yet. Confirm a matching payment above to record its UTR.
                  </td>
                </tr>
              ) : (
                utrList.map((entry) => (
                  <tr key={entry.utr} className="h-10">
                    <td className="px-4 font-mono font-medium text-slate-900">{entry.utr}</td>
                    <td className="px-4 font-mono text-slate-700">{entry.order_id}</td>
                    <td className="px-4 font-mono text-slate-600">{entry.upi_id}</td>
                    <td className="px-4 text-right font-mono text-slate-900 tabular-nums">
                      ₹{entry.amount.toFixed(2)}
                    </td>
                    <td className="px-4 font-mono text-slate-600">{entry.transaction_id || '—'}</td>
                    <td className="px-4 text-slate-600">{entry.source}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
