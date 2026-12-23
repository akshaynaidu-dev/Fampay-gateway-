import { useState, useMemo } from 'react';
import {
  Search,
  Copy,
  Check,
  QrCode,
  ArrowRight,
  X,
} from 'lucide-react';
import {
  SandboxState,
  SandboxOrder,
  OrderStatus,
  createQrDataUrl,
} from '../lib/gatewayEngine';

type NavTab =
  | 'overview'
  | 'bot'
  | 'allocator'
  | 'parser'
  | 'api'
  | 'bundle';

interface OverviewViewProps {
  state: SandboxState;
  nowMs: number;
  onNavigate: (tab: NavTab) => void;
  onReleaseLock: (lockId: string) => void;
}

function formatRemaining(expiresAtMs: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function statusTextClass(status: OrderStatus): string {
  if (status === 'PAID') return 'text-emerald-700 font-medium';
  if (status === 'PENDING') return 'text-amber-700 font-medium';
  return 'text-red-700 font-medium';
}

export function OverviewView({
  state,
  nowMs,
  onNavigate,
  onReleaseLock,
}: OverviewViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<SandboxOrder | null>(null);
  const [selectedQrUrl, setSelectedQrUrl] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const normalizedOrders = useMemo(() => {
    return state.orders.map((order) => {
      if (order.status === 'PENDING' && order.expires_at_ms <= nowMs) {
        return { ...order, status: 'EXPIRED' as OrderStatus };
      }
      return order;
    });
  }, [state.orders, nowMs]);

  const metrics = useMemo(() => {
    let paidVolume = 0;
    let paidCount = 0;
    let pendingCount = 0;
    for (const order of normalizedOrders) {
      if (order.status === 'PAID') {
        paidVolume += order.amount;
        paidCount += 1;
      } else if (order.status === 'PENDING') {
        pendingCount += 1;
      }
    }
    const activeLockCount = Object.values(state.activeLocks).filter(
      (lock) => lock.expires_at_ms > nowMs
    ).length;

    return {
      paidVolume,
      paidCount,
      pendingCount,
      activeLockCount,
      merchantCount: state.merchants.filter((m) => m.active).length,
      usedUtrCount: Object.keys(state.usedUtrs).length,
    };
  }, [normalizedOrders, state.activeLocks, state.merchants, state.usedUtrs, nowMs]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedOrders.filter((order) => {
      if (statusFilter !== 'ALL' && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.order_id.toLowerCase().includes(q) ||
        order.upi_id.toLowerCase().includes(q) ||
        order.store_name.toLowerCase().includes(q) ||
        (order.utr && order.utr.toLowerCase().includes(q))
      );
    });
  }, [normalizedOrders, statusFilter, searchQuery]);

  async function handleInspectOrder(order: SandboxOrder) {
    setSelectedOrder(order);
    if (order.qr_data_url) {
      setSelectedQrUrl(order.qr_data_url);
      return;
    }
    const generated = await createQrDataUrl(order.upi_intent);
    setSelectedQrUrl(generated);
  }

  async function handleCopy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="space-y-8">
      {/* Intro & Single-Row Quick Actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Gateway overview
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Interactive sandbox for <span className="font-mono text-slate-800">fampay-gateway-bot</span>.
            Simulate 5-step Telegram onboarding, micro-paise collision avoidance, and email-verified
            payment settlement before pushing the standalone Vercel bundle.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('bot')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test Bot Flow
            <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('parser')}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Verify FamPay Email
          </button>
        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0 rounded-lg">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Confirmed Volume</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            ₹{metrics.paidVolume.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.paidCount} paid {metrics.paidCount === 1 ? 'order' : 'orders'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Active Amount Locks</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.activeLockCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">5-minute reservation TTL</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Active Merchants</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.merchantCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Hashed API keys stored</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Used UTR Ledger</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.usedUtrCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Idempotent settlement guard</p>
        </div>
      </div>

      {/* Order Ledger */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent orders</h2>
            <p className="text-xs text-slate-500">
              {filteredOrders.length} shown · Click any row to preview its UPI intent and QR code
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-md bg-slate-100 p-1">
              {(['ALL', 'PENDING', 'PAID', 'EXPIRED'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab.charAt(0) + tab.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search order, UPI, UTR"
                aria-label="Search orders"
                className="w-48 rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="px-4 py-2.5 font-medium">Order ID</th>
                <th className="px-4 py-2.5 font-medium">Merchant</th>
                <th className="px-4 py-2.5 font-medium">UPI ID</th>
                <th className="px-4 py-2.5 text-right font-medium">Base</th>
                <th className="px-4 py-2.5 text-right font-medium">Payable</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">UTR / Lock TTL</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No orders recorded yet. Onboard a merchant in the Telegram Bot Simulator, then
                    create an order via the Allocator Lab, API Explorer, or <span className="font-mono">/pay</span>.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => (
                  <tr
                    key={order.order_id}
                    onClick={() => handleInspectOrder(order)}
                    className="h-11 cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {order.order_id}
                    </td>
                    <td className="px-4 text-slate-700 whitespace-nowrap">{order.store_name}</td>
                    <td className="px-4 font-mono text-slate-600 whitespace-nowrap">
                      {order.upi_id}
                    </td>
                    <td className="px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      ₹{order.base_amount.toFixed(2)}
                    </td>
                    <td className="px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      ₹{order.amount.toFixed(2)}
                      <span className="ml-1 font-normal text-slate-400">
                        ({order.offset_paise >= 0 ? `+${order.offset_paise}` : order.offset_paise}p)
                      </span>
                    </td>
                    <td className={`px-4 whitespace-nowrap ${statusTextClass(order.status)}`}>
                      {order.status === 'PAID'
                        ? 'Paid'
                        : order.status === 'PENDING'
                          ? 'Pending'
                          : 'Expired'}
                    </td>
                    <td className="px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {order.status === 'PAID' && order.utr ? (
                        order.utr
                      ) : order.status === 'PENDING' ? (
                        `Expires in ${formatRemaining(order.expires_at_ms, nowMs)}`
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleInspectOrder(order);
                        }}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-50 cursor-pointer"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        QR
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Registered Merchants Strip */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Registered merchants</h2>
            <p className="text-xs text-slate-500">
              API keys are stored as SHA-256 hashes; Gmail app passwords are encrypted with AES-256-GCM
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('bot')}
            className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Onboard another merchant
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {state.merchants.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No merchants registered yet. Complete the 5-step flow in{' '}
              <button
                type="button"
                onClick={() => onNavigate('bot')}
                className="font-medium text-emerald-700 hover:underline cursor-pointer"
              >
                Telegram Bot
              </button>{' '}
              to create your first merchant profile and API key.
            </div>
          ) : (
            state.merchants.map((merchant) => (
            <div
              key={merchant.merchant_id}
              className="flex flex-col gap-2 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-slate-900">{merchant.store_name}</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-mono text-slate-600">{merchant.upi_id}</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className={merchant.test_mode ? 'text-amber-700' : 'text-emerald-700'}>
                    {merchant.test_mode ? 'Test Mode' : 'IMAP Verified'}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-slate-500 truncate">
                  {merchant.merchant_id} · {merchant.gmail} · {merchant.api_key_prefix}
                </p>
              </div>
              {merchant.sandbox_raw_api_key && (
                <button
                  type="button"
                  onClick={() => handleCopy(merchant.sandbox_raw_api_key!, merchant.merchant_id)}
                  className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer sm:self-center"
                >
                  {copiedId === merchant.merchant_id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      Copied key
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-400" />
                      Copy sandbox key
                    </>
                  )}
                </button>
              )}
            </div>
          ))
          )}
        </div>
      </section>

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-slate-500">{selectedOrder.order_id}</p>
                <h3 className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                  ₹{selectedOrder.amount.toFixed(2)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close modal"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedQrUrl && (
              <div className="my-4 flex justify-center rounded-md border border-slate-200 bg-slate-50 p-4">
                <img
                  src={selectedQrUrl}
                  alt={`UPI QR code for order ${selectedOrder.order_id}`}
                  className="h-48 w-48 rounded bg-white p-2"
                />
              </div>
            )}

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Merchant</dt>
                <dd className="font-medium text-slate-900">{selectedOrder.store_name}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">UPI ID</dt>
                <dd className="font-mono text-slate-800">{selectedOrder.upi_id}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Micro-paise Offset</dt>
                <dd className="font-mono text-slate-800 tabular-nums">
                  {selectedOrder.offset_paise >= 0 ? `+${selectedOrder.offset_paise}` : selectedOrder.offset_paise} paise ({selectedOrder.direction})
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Status</dt>
                <dd className={statusTextClass(selectedOrder.status)}>{selectedOrder.status}</dd>
              </div>
              {selectedOrder.utr && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">UTR</dt>
                  <dd className="font-mono text-slate-900">{selectedOrder.utr}</dd>
                </div>
              )}
            </dl>

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => handleCopy(selectedOrder.upi_intent, 'modal-upi')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                {copiedId === 'modal-upi' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Copied UPI Intent
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-400" />
                    Copy UPI Intent URI
                  </>
                )}
              </button>

              {selectedOrder.status === 'PENDING' &&
                state.activeLocks[selectedOrder.lock_id] && (
                  <button
                    type="button"
                    onClick={() => {
                      onReleaseLock(selectedOrder.lock_id);
                      setSelectedOrder(null);
                    }}
                    className="w-full rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Release Amount Lock Early
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
