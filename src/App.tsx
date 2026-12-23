import { useState, useEffect, useCallback } from 'react';
import JSZip from 'jszip';
import {
  LayoutDashboard,
  MessageSquare,
  Grid3X3,
  MailCheck,
  Terminal,
  FolderArchive,
  Download,
  Menu,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  SandboxState,
  SandboxMerchant,
  SandboxOrder,
  AllocationDirection,
  createInitialSandboxState,
  allocateAmountInState,
  buildUpiIntent,
  createQrDataUrl,
  generateOrderId,
  toPaise,
  fromPaise,
  lockDocId,
} from './lib/gatewayEngine';
import { BUNDLE_FILES } from './lib/bundleManifest';
import { OverviewView } from './components/OverviewView';
import { TelegramBotSimulator } from './components/TelegramBotSimulator';
import { AllocatorLab } from './components/AllocatorLab';
import { ParserConfirmView } from './components/ParserConfirmView';
import { ApiExplorerView } from './components/ApiExplorerView';
import { BundleDeployView } from './components/BundleDeployView';

type NavTab = 'overview' | 'bot' | 'allocator' | 'parser' | 'api' | 'bundle';

const STORAGE_KEY = 'fampay_gateway_state_v2';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  breadcrumb: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', breadcrumb: 'Overview', icon: LayoutDashboard },
  { id: 'bot', label: 'Telegram Bot', breadcrumb: 'Telegram Bot Simulator', icon: MessageSquare },
  { id: 'allocator', label: 'Allocator Lab', breadcrumb: 'Micro-Paise Allocator', icon: Grid3X3 },
  { id: 'parser', label: 'Email Parser', breadcrumb: 'Parser & Confirm', icon: MailCheck },
  { id: 'api', label: 'API Explorer', breadcrumb: 'REST API Explorer', icon: Terminal },
  { id: 'bundle', label: 'Project Bundle', breadcrumb: 'Bundle & Deploy', icon: FolderArchive },
];

function loadInitialState(): SandboxState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialSandboxState();
    const parsed = JSON.parse(raw) as SandboxState;
    if (
      Array.isArray(parsed.merchants) &&
      Array.isArray(parsed.orders) &&
      parsed.activeLocks &&
      parsed.usedUtrs
    ) {
      return parsed;
    }
  } catch {
    // Fall back to fresh sandbox state
  }
  return createInitialSandboxState();
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [state, setState] = useState<SandboxState>(loadInitialState);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      // Omit large base64 qr_data_url payloads when saving to localStorage; regenerate lazily on view
      const compactState: SandboxState = {
        ...state,
        orders: state.orders.map((o) => ({ ...o, qr_data_url: '' })),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compactState));
    } catch {
      // Storage quota full or unavailable
    }
  }, [state]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
    }, 2600);
  }, []);

  const handleDownloadZip = useCallback(async () => {
    setIsZipping(true);
    try {
      const zip = new JSZip();
      const root = zip.folder('fampay-gateway-bot');
      if (root) {
        for (const file of BUNDLE_FILES) {
          root.file(file.path, file.content);
        }
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fampay-gateway-bot.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Downloaded fampay-gateway-bot.zip');
    } catch {
      showToast('Unable to build ZIP archive.');
    } finally {
      setIsZipping(false);
    }
  }, [showToast]);

  const handleResetSandbox = useCallback(() => {
    const fresh = createInitialSandboxState();
    setState(fresh);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    showToast('Reset sandbox to empty state');
  }, [showToast]);

  const handleUpdateWebhookSecret = useCallback((secret: string) => {
    setState((prev) => ({
      ...prev,
      webhookSecret: secret.trim(),
    }));
  }, []);

  const handleReleaseLock = useCallback(
    (lockId: string) => {
      setState((prev) => {
        const lock = prev.activeLocks[lockId];
        if (!lock) return prev;
        const nextLocks = { ...prev.activeLocks };
        delete nextLocks[lockId];
        const nextOrders = prev.orders.map((order) =>
          order.lock_id === lockId && order.status === 'PENDING'
            ? { ...order, status: 'EXPIRED' as const }
            : order
        );
        return {
          ...prev,
          activeLocks: nextLocks,
          orders: nextOrders,
        };
      });
      showToast('Released amount lock immediately');
    },
    [showToast]
  );

  const handleExpireAllForUpi = useCallback(
    (upiId: string) => {
      const cleanUpi = upiId.toLowerCase();
      setState((prev) => {
        const nextLocks = { ...prev.activeLocks };
        for (const [id, lock] of Object.entries(nextLocks)) {
          if (lock.upi_id === cleanUpi) {
            delete nextLocks[id];
          }
        }
        const nextOrders = prev.orders.map((order) =>
          order.upi_id === cleanUpi && order.status === 'PENDING'
            ? { ...order, status: 'EXPIRED' as const }
            : order
        );
        return { ...prev, activeLocks: nextLocks, orders: nextOrders };
      });
      showToast(`Released all active locks for ${cleanUpi}`);
    },
    [showToast]
  );

  const handleMerchantCreated = useCallback(
    (merchant: SandboxMerchant) => {
      setState((prev) => ({
        ...prev,
        merchants: [merchant, ...prev.merchants],
      }));
      showToast(`Onboarded ${merchant.store_name}`);
    },
    [showToast]
  );

  const handleMerchantDeleted = useCallback(
    (merchantId: string) => {
      setState((prev) => ({
        ...prev,
        merchants: prev.merchants.filter((m) => m.merchant_id !== merchantId),
      }));
      showToast('Deleted merchant API key');
    },
    [showToast]
  );

  const handleCreateOrderForMerchant = useCallback(
    async (
      merchant: SandboxMerchant,
      baseAmount: number,
      direction: AllocationDirection,
      customOrderId: string | undefined,
      source: SandboxOrder['source']
    ): Promise<SandboxOrder> => {
      const orderId = customOrderId ? customOrderId.trim() : generateOrderId();
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(orderId)) {
        throw new Error(
          'Invalid order_id. Use 3-80 characters (letters, numbers, underscores, hyphens).'
        );
      }
      if (state.orders.some((o) => o.order_id === orderId)) {
        throw new Error(`Order ID "${orderId}" already exists.`);
      }

      const { lock, nextLocks } = allocateAmountInState(state.activeLocks, {
        upiId: merchant.upi_id,
        baseAmount,
        orderId,
        direction,
        nowMs: Date.now(),
      });

      const upiIntent = buildUpiIntent({
        upiId: merchant.upi_id,
        storeName: merchant.store_name,
        amount: lock.amount,
        orderId,
      });

      const qrDataUrl = await createQrDataUrl(upiIntent);

      const newOrder: SandboxOrder = {
        order_id: orderId,
        merchant_id: merchant.merchant_id,
        store_name: merchant.store_name,
        upi_id: merchant.upi_id,
        base_amount: lock.base_amount,
        amount: lock.amount,
        paise: lock.paise,
        offset_paise: lock.offset_paise,
        direction: lock.direction,
        lock_id: lock.lock_id,
        upi_intent: upiIntent,
        qr_data_url: qrDataUrl,
        status: 'PENDING',
        utr: null,
        transaction_id: null,
        sender_upi: null,
        source,
        created_at_iso: new Date().toISOString(),
        expires_at_ms: lock.expires_at_ms,
        expires_at_iso: lock.expires_at,
        paid_at_iso: null,
      };

      setState((prev) => ({
        ...prev,
        activeLocks: nextLocks,
        orders: [newOrder, ...prev.orders],
      }));

      return newOrder;
    },
    [state.activeLocks, state.orders]
  );

  const handleBatchAllocate = useCallback(
    ({
      merchant,
      baseAmount,
      direction,
      count,
    }: {
      merchant: SandboxMerchant;
      baseAmount: number;
      direction: AllocationDirection;
      count: number;
    }) => {
      setState((prev) => {
        let locks = { ...prev.activeLocks };
        const addedOrders: SandboxOrder[] = [];
        const baseTime = Date.now();

        for (let i = 0; i < count; i++) {
          const orderId = generateOrderId('LAB');
          const { lock, nextLocks } = allocateAmountInState(locks, {
            upiId: merchant.upi_id,
            baseAmount,
            orderId,
            direction,
            nowMs: baseTime,
          });
          locks = nextLocks;
          addedOrders.push({
            order_id: orderId,
            merchant_id: merchant.merchant_id,
            store_name: merchant.store_name,
            upi_id: merchant.upi_id,
            base_amount: lock.base_amount,
            amount: lock.amount,
            paise: lock.paise,
            offset_paise: lock.offset_paise,
            direction: lock.direction,
            lock_id: lock.lock_id,
            upi_intent: buildUpiIntent({
              upiId: merchant.upi_id,
              storeName: merchant.store_name,
              amount: lock.amount,
              orderId,
            }),
            qr_data_url: '',
            status: 'PENDING',
            utr: null,
            transaction_id: null,
            sender_upi: null,
            source: 'allocator_lab',
            created_at_iso: new Date(baseTime).toISOString(),
            expires_at_ms: lock.expires_at_ms,
            expires_at_iso: lock.expires_at,
            paid_at_iso: null,
          });
        }

        return {
          ...prev,
          activeLocks: locks,
          orders: [...addedOrders.reverse(), ...prev.orders],
        };
      });
      showToast(
        count === 1
          ? `Reserved unique ${direction} slot`
          : `Reserved ${count} concurrent unique slots`
      );
    },
    [showToast]
  );

  const handleConfirmPayment = useCallback(
    (payload: {
      upi_id: string;
      amount: number;
      utr: string;
      transaction_id: string;
      sender_upi: string;
      source: string;
    }) => {
      const cleanUpi = payload.upi_id.trim().toLowerCase();
      const cleanUtr = payload.utr.trim().toUpperCase();
      if (!cleanUpi || !/^[A-Za-z0-9]{6,32}$/.test(cleanUtr)) {
        return {
          httpStatus: 400,
          body: { success: false, error: 'Valid upi_id and UTR are required.' },
        };
      }

      let exactPaise: number;
      try {
        exactPaise = toPaise(payload.amount);
      } catch {
        return {
          httpStatus: 400,
          body: { success: false, error: 'Amount must be a positive finite number.' },
        };
      }

      const existingUtr = state.usedUtrs[cleanUtr];
      if (existingUtr) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            duplicate: true,
            status: 'DUPLICATE_UTR',
            message: `UTR ${cleanUtr} has already been processed.`,
            order_id: existingUtr.order_id,
          },
        };
      }

      const exactAmount = fromPaise(exactPaise);
      const matchedOrder = state.orders.find(
        (order) =>
          order.status === 'PENDING' &&
          order.upi_id === cleanUpi &&
          order.paise === exactPaise
      );

      if (!matchedOrder) {
        return {
          httpStatus: 404,
          body: {
            success: false,
            matched: false,
            status: 'NO_MATCHING_ORDER',
            message: `No PENDING order found for ${cleanUpi} at ₹${exactAmount.toFixed(2)}.`,
          },
        };
      }

      const paidAtIso = new Date().toISOString();
      const targetLockId = lockDocId(cleanUpi, exactPaise);

      setState((prev) => {
        const nextLocks = { ...prev.activeLocks };
        delete nextLocks[targetLockId];

        return {
          ...prev,
          activeLocks: nextLocks,
          orders: prev.orders.map((order) =>
            order.order_id === matchedOrder.order_id
              ? {
                  ...order,
                  status: 'PAID',
                  utr: cleanUtr,
                  transaction_id: payload.transaction_id || null,
                  sender_upi: payload.sender_upi || null,
                  paid_at_iso: paidAtIso,
                }
              : order
          ),
          usedUtrs: {
            ...prev.usedUtrs,
            [cleanUtr]: {
              utr: cleanUtr,
              order_id: matchedOrder.order_id,
              upi_id: cleanUpi,
              amount: exactAmount,
              transaction_id: payload.transaction_id || null,
              recorded_at_iso: paidAtIso,
              source: payload.source,
            },
          },
        };
      });

      showToast(`Confirmed ${matchedOrder.order_id} · Released lock`);

      return {
        httpStatus: 200,
        body: {
          success: true,
          matched: true,
          order_id: matchedOrder.order_id,
          amount: exactAmount,
          utr: cleanUtr,
          transaction_id: payload.transaction_id || null,
          status: 'PAID',
          paid_at: paidAtIso,
          lock_released: true,
        },
      };
    },
    [state.orders, state.usedUtrs, showToast]
  );

  const handleCreateOrderApi = useCallback(
    async ({
      apiKey,
      amount,
      orderId,
      direction,
    }: {
      apiKey: string;
      amount: number;
      orderId?: string;
      direction: AllocationDirection;
    }) => {
      const merchant = state.merchants.find(
        (m) => m.active && m.sandbox_raw_api_key === apiKey
      );
      if (!merchant) {
        return {
          status: 401,
          body: { success: false, error: 'Invalid or inactive X-API-Key.' },
        };
      }
      if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
        return {
          status: 400,
          body: { success: false, error: 'Amount must be between ₹1.00 and ₹100,000.00.' },
        };
      }
      try {
        const order = await handleCreateOrderForMerchant(
          merchant,
          amount,
          direction,
          orderId,
          'api'
        );
        return {
          status: 200,
          qrDataUrl: order.qr_data_url,
          body: {
            success: true,
            order_id: order.order_id,
            base_amount: order.base_amount,
            amount: order.amount,
            offset_paise: order.offset_paise,
            upi_intent: order.upi_intent,
            qr_data_url: `${order.qr_data_url.slice(0, 64)}...(truncated for display)`,
            expires_at: order.expires_at_iso,
            status: 'PENDING',
          },
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to create order.';
        return {
          status: message.includes('already exists') ? 409 : 400,
          body: { success: false, error: message },
        };
      }
    },
    [state.merchants, handleCreateOrderForMerchant]
  );

  const handleCheckStatusApi = useCallback(
    ({ apiKey, orderId }: { apiKey: string; orderId: string }) => {
      const merchant = state.merchants.find(
        (m) => m.active && m.sandbox_raw_api_key === apiKey
      );
      if (!merchant) {
        return {
          status: 401,
          body: { success: false, error: 'Invalid or inactive X-API-Key.' },
        };
      }
      const order = state.orders.find((o) => o.order_id === orderId);
      if (!order) {
        return { status: 404, body: { success: false, error: 'Order not found.' } };
      }
      if (order.merchant_id !== merchant.merchant_id) {
        return {
          status: 403,
          body: { success: false, error: 'Order does not belong to this API key.' },
        };
      }
      const status =
        order.status === 'PENDING' && order.expires_at_ms <= Date.now()
          ? 'EXPIRED'
          : order.status;
      return {
        status: 200,
        body: {
          order_id: order.order_id,
          amount: order.amount,
          status,
          utr: order.utr,
          paid_at: order.paid_at_iso,
        },
      };
    },
    [state.merchants, state.orders]
  );

  const handleConfirmWebhookApi = useCallback(
    ({
      secret,
      upi_id,
      amount,
      utr,
      transaction_id,
    }: {
      secret: string;
      upi_id: string;
      amount: number;
      utr: string;
      transaction_id: string;
    }) => {
      if (!state.webhookSecret) {
        return {
          httpStatus: 500,
          body: {
            success: false,
            error: 'WEBHOOK_SECRET is not configured yet. Set or generate one in API Explorer.',
          },
        };
      }
      if (secret !== state.webhookSecret) {
        return {
          httpStatus: 401,
          body: { success: false, error: 'Invalid X-Webhook-Secret header.' },
        };
      }
      return handleConfirmPayment({
        upi_id,
        amount,
        utr,
        transaction_id,
        sender_upi: '',
        source: 'confirm_webhook',
      });
    },
    [state.webhookSecret, handleConfirmPayment]
  );

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-14 items-center border-b border-slate-200 px-5">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            FamPay Gateway
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <button
            type="button"
            onClick={handleResetSandbox}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset sandbox
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display text-base font-bold text-slate-900">
                FamPay Gateway
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-3">
              <button
                type="button"
                onClick={() => {
                  handleResetSandbox();
                  setMobileMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset sandbox
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap">
                FamPay Gateway
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 truncate whitespace-nowrap">
                {currentNav.breadcrumb}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={isZipping}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {isZipping ? 'Packing...' : 'Download Bundle'}
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {activeTab === 'overview' && (
            <OverviewView
              state={state}
              nowMs={nowMs}
              onNavigate={setActiveTab}
              onReleaseLock={handleReleaseLock}
            />
          )}

          {activeTab === 'bot' && (
            <TelegramBotSimulator
              merchants={state.merchants}
              orders={state.orders}
              onMerchantCreated={handleMerchantCreated}
              onMerchantDeleted={handleMerchantDeleted}
              onCreateTestQrOrder={(merchant, amount) =>
                handleCreateOrderForMerchant(merchant, amount, 'up', undefined, 'telegram_test')
              }
            />
          )}

          {activeTab === 'allocator' && (
            <AllocatorLab
              merchants={state.merchants}
              activeLocks={state.activeLocks}
              nowMs={nowMs}
              onAllocate={handleBatchAllocate}
              onReleaseLock={handleReleaseLock}
              onExpireAllForUpi={handleExpireAllForUpi}
            />
          )}

          {activeTab === 'parser' && (
            <ParserConfirmView
              merchants={state.merchants}
              usedUtrs={state.usedUtrs}
              webhookSecret={state.webhookSecret}
              onConfirmPayment={handleConfirmPayment}
            />
          )}

          {activeTab === 'api' && (
            <ApiExplorerView
              merchants={state.merchants}
              orders={state.orders}
              webhookSecret={state.webhookSecret}
              onUpdateWebhookSecret={handleUpdateWebhookSecret}
              onCreateOrderApi={handleCreateOrderApi}
              onCheckStatusApi={handleCheckStatusApi}
              onConfirmWebhookApi={handleConfirmWebhookApi}
            />
          )}

          {activeTab === 'bundle' && (
            <BundleDeployView
              onDownloadZip={handleDownloadZip}
              isZipping={isZipping}
            />
          )}
        </main>
      </div>

      {/* Transient Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-md border border-slate-800 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
