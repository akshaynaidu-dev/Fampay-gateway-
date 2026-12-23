import { useState, useEffect } from 'react';
import { Play, Copy, Check, KeyRound } from 'lucide-react';
import {
  SandboxMerchant,
  SandboxOrder,
  AllocationDirection,
  randomHex,
} from '../lib/gatewayEngine';

type EndpointKey = 'create' | 'status' | 'confirm';

interface ApiExplorerViewProps {
  merchants: SandboxMerchant[];
  orders: SandboxOrder[];
  webhookSecret: string;
  onUpdateWebhookSecret: (secret: string) => void;
  onCreateOrderApi: (params: {
    apiKey: string;
    amount: number;
    orderId?: string;
    direction: AllocationDirection;
  }) => Promise<{ status: number; body: Record<string, unknown>; qrDataUrl?: string }>;
  onCheckStatusApi: (params: {
    apiKey: string;
    orderId: string;
  }) => { status: number; body: Record<string, unknown> };
  onConfirmWebhookApi: (params: {
    secret: string;
    upi_id: string;
    amount: number;
    utr: string;
    transaction_id: string;
  }) => { httpStatus: number; body: Record<string, unknown> };
}

export function ApiExplorerView({
  merchants,
  orders,
  webhookSecret,
  onUpdateWebhookSecret,
  onCreateOrderApi,
  onCheckStatusApi,
  onConfirmWebhookApi,
}: ApiExplorerViewProps) {
  const [endpoint, setEndpoint] = useState<EndpointKey>('create');
  const [apiKeyHeader, setApiKeyHeader] = useState(
    merchants[0]?.sandbox_raw_api_key || ''
  );
  const [secretHeader, setSecretHeader] = useState(webhookSecret);
  const [amountInput, setAmountInput] = useState('');
  const [orderIdInput, setOrderIdInput] = useState('');
  const [directionInput, setDirectionInput] = useState<AllocationDirection>('up');
  const [lookupOrderId, setLookupOrderId] = useState(orders[0]?.order_id || '');
  const [confirmUpi, setConfirmUpi] = useState(merchants[0]?.upi_id || '');
  const [confirmAmount, setConfirmAmount] = useState('');
  const [confirmUtr, setConfirmUtr] = useState('');
  const [confirmTxId, setConfirmTxId] = useState('');
  const [responseState, setResponseState] = useState<{
    status: number;
    body: Record<string, unknown>;
    qrDataUrl?: string;
  } | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  useEffect(() => {
    setSecretHeader(webhookSecret);
  }, [webhookSecret]);

  useEffect(() => {
    if (!apiKeyHeader && merchants[0]?.sandbox_raw_api_key) {
      setApiKeyHeader(merchants[0].sandbox_raw_api_key);
    }
    if (!confirmUpi && merchants[0]?.upi_id) {
      setConfirmUpi(merchants[0].upi_id);
    }
  }, [merchants, apiKeyHeader, confirmUpi]);

  const curlSnippet =
    endpoint === 'create'
      ? `curl -X POST "https://your-app.vercel.app/api/v1/order/create" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKeyHeader || '<X-API-Key>'}" \\
  -d '${JSON.stringify({
    amount: Number(amountInput) || 0,
    ...(orderIdInput.trim() ? { order_id: orderIdInput.trim() } : {}),
    direction: directionInput,
  })}'`
      : endpoint === 'status'
        ? `curl -X POST "https://your-app.vercel.app/api/v1/order/status" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKeyHeader || '<X-API-Key>'}" \\
  -d '${JSON.stringify({ order_id: lookupOrderId.trim() || '<ORDER_ID>' })}'`
        : `curl -X POST "https://your-app.vercel.app/api/v1/confirm-webhook" \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Secret: ${secretHeader || '<WEBHOOK_SECRET>'}" \\
  -d '${JSON.stringify({
    upi_id: confirmUpi || '<UPI_ID>',
    amount: Number(confirmAmount) || 0,
    utr: confirmUtr || '<UTR>',
    transaction_id: confirmTxId || '<TX_ID>',
  })}'`;

  async function executeRequest() {
    if (endpoint === 'create') {
      const res = await onCreateOrderApi({
        apiKey: apiKeyHeader.trim(),
        amount: Number(amountInput),
        orderId: orderIdInput.trim() || undefined,
        direction: directionInput,
      });
      setResponseState(res);
      if (typeof res.body.order_id === 'string') {
        setLookupOrderId(res.body.order_id);
      }
      return;
    }

    if (endpoint === 'status') {
      const res = onCheckStatusApi({
        apiKey: apiKeyHeader.trim(),
        orderId: lookupOrderId.trim(),
      });
      setResponseState(res);
      return;
    }

    const res = onConfirmWebhookApi({
      secret: secretHeader.trim(),
      upi_id: confirmUpi.trim(),
      amount: Number(confirmAmount),
      utr: confirmUtr.trim(),
      transaction_id: confirmTxId.trim(),
    });
    setResponseState({ status: res.httpStatus, body: res.body });
  }

  function handleGenerateSecret() {
    const generated = `whsec_${randomHex(20)}`;
    setSecretHeader(generated);
    onUpdateWebhookSecret(generated);
  }

  async function copyCurl() {
    try {
      await navigator.clipboard.writeText(curlSnippet);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">REST API explorer</h1>
        <p className="mt-1 text-sm text-slate-600">
          Test the storefront endpoints with real header validation and scannable UPI QR responses.
          Onboard a merchant in the Telegram Bot Simulator to obtain an <span className="font-mono">X-API-Key</span>.
        </p>
      </div>

      {/* Endpoint Switcher */}
      <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-200/70 p-1 w-fit">
        {(
          [
            { key: 'create', label: 'POST /order/create' },
            { key: 'status', label: 'POST /order/status' },
            { key: 'confirm', label: 'POST /confirm-webhook' },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              setEndpoint(item.key);
              setResponseState(null);
            }}
            className={`rounded px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              endpoint === item.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Request Form */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Request configuration</h2>

          {endpoint !== 'confirm' ? (
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Header: <span className="font-mono">X-API-Key</span>
              </label>
              <input
                type="text"
                value={apiKeyHeader}
                onChange={(e) => setApiKeyHeader(e.target.value)}
                placeholder="Paste fam_live_... key from Telegram Bot"
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
              {merchants.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px]">
                  {merchants.map((m) => (
                    <button
                      key={m.merchant_id}
                      type="button"
                      onClick={() => setApiKeyHeader(m.sandbox_raw_api_key || '')}
                      className="text-emerald-700 hover:underline cursor-pointer"
                    >
                      Use {m.store_name} key
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-700">
                  Header: <span className="font-mono">X-Webhook-Secret</span>
                </label>
                <button
                  type="button"
                  onClick={handleGenerateSecret}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                >
                  <KeyRound className="h-3 w-3" />
                  Generate secret
                </button>
              </div>
              <input
                type="text"
                value={secretHeader}
                onChange={(e) => {
                  setSecretHeader(e.target.value);
                  onUpdateWebhookSecret(e.target.value);
                }}
                placeholder="Enter or generate WEBHOOK_SECRET"
                className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>
          )}

          {endpoint === 'create' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">amount (INR)</label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Enter amount (1–100000)"
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">direction</label>
                <select
                  value={directionInput}
                  onChange={(e) => setDirectionInput(e.target.value as AllocationDirection)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                >
                  <option value="up">up (+₹0.01, +₹0.02...)</option>
                  <option value="down">down (-₹0.01, -₹0.02...)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  order_id (optional)
                </label>
                <input
                  type="text"
                  value={orderIdInput}
                  onChange={(e) => setOrderIdInput(e.target.value)}
                  placeholder="Leave blank to auto-generate ORD_..."
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
            </div>
          )}

          {endpoint === 'status' && (
            <div>
              <label className="block text-xs font-medium text-slate-700">order_id</label>
              <input
                type="text"
                value={lookupOrderId}
                onChange={(e) => setLookupOrderId(e.target.value)}
                placeholder="Enter order ID to inspect"
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>
          )}

          {endpoint === 'confirm' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">upi_id</label>
                <input
                  type="text"
                  value={confirmUpi}
                  onChange={(e) => setConfirmUpi(e.target.value)}
                  placeholder="Receiving merchant UPI ID"
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">amount (exact)</label>
                <input
                  type="number"
                  step="0.01"
                  value={confirmAmount}
                  onChange={(e) => setConfirmAmount(e.target.value)}
                  placeholder="Exact payable amount"
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">utr</label>
                <input
                  type="text"
                  value={confirmUtr}
                  onChange={(e) => setConfirmUtr(e.target.value)}
                  placeholder="Bank UTR reference"
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">transaction_id</label>
                <input
                  type="text"
                  value={confirmTxId}
                  onChange={(e) => setConfirmTxId(e.target.value)}
                  placeholder="Optional transaction ID"
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={executeRequest}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            Send Request
          </button>

          <div className="border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Equivalent cURL</span>
              <button
                type="button"
                onClick={copyCurl}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
              >
                {copiedCurl ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy cURL
                  </>
                )}
              </button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700">
              {curlSnippet}
            </pre>
          </div>
        </section>

        {/* Response Output */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Response</h2>
            {responseState && (
              <span
                className={`font-mono text-xs font-semibold ${
                  responseState.status >= 200 && responseState.status < 300
                    ? 'text-emerald-700'
                    : responseState.status === 409
                      ? 'text-amber-700'
                      : 'text-red-700'
                }`}
              >
                HTTP {responseState.status}
              </span>
            )}
          </div>

          {responseState ? (
            <>
              {responseState.qrDataUrl && (
                <div className="flex items-center gap-4 rounded-md border border-slate-200 bg-slate-50 p-3">
                  <img
                    src={responseState.qrDataUrl}
                    alt="Returned base64 UPI QR code"
                    className="h-28 w-28 rounded border border-slate-200 bg-white p-1 shrink-0"
                  />
                  <div className="min-w-0 text-xs space-y-1">
                    <p className="font-semibold text-slate-900">Live QR generated</p>
                    <p className="text-slate-600">
                      Returned as <span className="font-mono">qr_data_url</span> (base64 PNG) ready
                      for storefront checkout pages.
                    </p>
                  </div>
                </div>
              )}
              <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 font-mono text-[11px] leading-relaxed text-slate-800 max-h-[380px]">
                {JSON.stringify(responseState.body, null, 2)}
              </pre>
            </>
          ) : (
            <p className="py-12 text-center text-xs text-slate-500">
              Click “Send Request” to invoke the endpoint against your local console state.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
