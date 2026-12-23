import { useState, useRef, useEffect } from 'react';
import { Send, RotateCcw } from 'lucide-react';
import {
  SandboxMerchant,
  SandboxOrder,
  generateApiKey,
  generateMerchantId,
  sha256Hex,
} from '../lib/gatewayEngine';

interface InlineButton {
  label: string;
  action: string;
}

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  timestamp: string;
  inlineButtons?: InlineButton[];
  qrUrl?: string;
}

interface BotSessionDraft {
  store_name?: string;
  mobile?: string;
  upi_id?: string;
  gmail?: string;
  pending_app_password?: string;
}

interface TelegramBotSimulatorProps {
  merchants: SandboxMerchant[];
  orders: SandboxOrder[];
  onMerchantCreated: (merchant: SandboxMerchant) => void;
  onMerchantDeleted: (merchantId: string) => void;
  onCreateTestQrOrder: (merchant: SandboxMerchant, amount: number) => Promise<SandboxOrder>;
}

const APP_PASSWORD_INSTRUCTIONS = [
  'Step 5/5: Send your 16-character Google App Password.',
  '',
  'How to generate it:',
  '1. Open myaccount.google.com',
  '2. Go to Security',
  '3. Enable 2-Step Verification (if not already on)',
  '4. Search "App passwords", create one named "FamPay Gateway", and paste the 16-letter code here.',
  '',
  'Spaces are stripped automatically. Your password is encrypted with AES-256-GCM before saving.',
].join('\n');

function nowTime(): string {
  return new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TelegramBotSimulator({
  merchants,
  orders,
  onMerchantCreated,
  onMerchantDeleted,
  onCreateTestQrOrder,
}: TelegramBotSimulatorProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      sender: 'bot',
      text: [
        'Welcome to FamPay Gateway Bot.',
        'Set up your UPI gateway in 5 quick steps and get an instant API key for your websites.',
        '',
        'Tap "Get API Key" on the reply keyboard below to start.',
      ].join('\n'),
      timestamp: nowTime(),
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [sessionStep, setSessionStep] = useState<number | null>(null);
  const [draft, setDraft] = useState<BotSessionDraft>({});
  const [activeMerchantId, setActiveMerchantId] = useState<string | null>(null);
  const [simulateImapFailure, setSimulateImapFailure] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const activeMerchant =
    merchants.find((m) => m.merchant_id === activeMerchantId) || null;

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages]);

  function pushMessage(msg: Omit<ChatMessage, 'id' | 'timestamp'>) {
    setMessages((prev) => [
      ...prev,
      {
        ...msg,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowTime(),
      },
    ]);
  }

  async function finalizeOnboarding(testMode: boolean) {
    const merchantId = generateMerchantId();
    const rawApiKey = generateApiKey();
    const apiKeyHash = await sha256Hex(rawApiKey);
    const prefix = `${rawApiKey.slice(0, 14)}...${rawApiKey.slice(-4)}`;

    if (!draft.store_name || !draft.mobile || !draft.upi_id || !draft.gmail) {
      pushMessage({
        sender: 'bot',
        text: 'Onboarding session is incomplete. Tap "Get API Key" to start again.',
      });
      setSessionStep(null);
      setDraft({});
      return;
    }

    const created: SandboxMerchant = {
      merchant_id: merchantId,
      tg_id: String(1000000000 + Math.floor(Math.random() * 8999999999)),
      store_name: draft.store_name,
      mobile: draft.mobile,
      upi_id: draft.upi_id.toLowerCase(),
      gmail: draft.gmail.toLowerCase(),
      api_key_hash: apiKeyHash,
      api_key_prefix: prefix,
      sandbox_raw_api_key: rawApiKey,
      test_mode: testMode,
      active: true,
      created_at_iso: new Date().toISOString(),
    };

    onMerchantCreated(created);
    setActiveMerchantId(created.merchant_id);
    setSessionStep(null);
    setDraft({});

    pushMessage({
      sender: 'bot',
      text: [
        'Merchant Account Ready',
        '',
        `Store: ${created.store_name}`,
        `Merchant ID: ${created.merchant_id}`,
        `UPI ID: ${created.upi_id}`,
        `Gmail: ${created.gmail}`,
        `Mode: ${testMode ? 'Test Mode (IMAP not verified)' : 'Live (IMAP verified)'}`,
        '',
        'Your API Key (shown once — save it securely):',
        rawApiKey,
        '',
        'Send /pay 10 anytime to generate a live test QR.',
      ].join('\n'),
      inlineButtons: [
        { label: 'Test QR (/pay 10)', action: 'action_test_qr_10' },
        { label: 'Stats', action: 'action_stats' },
        { label: 'Documentation', action: 'action_docs' },
        { label: 'Delete API', action: 'action_delete_api' },
      ],
    });
  }

  async function runTestQr(amount: number) {
    const targetMerchant = activeMerchant || merchants[0];
    if (!targetMerchant) {
      pushMessage({
        sender: 'bot',
        text: 'No active merchant profile found. Tap "Get API Key" to complete setup first.',
      });
      return;
    }

    try {
      const order = await onCreateTestQrOrder(targetMerchant, amount);
      pushMessage({
        sender: 'bot',
        qrUrl: order.qr_data_url,
        text: [
          'Test Payment QR',
          `Order ID: ${order.order_id}`,
          `Base Amount: ₹${order.base_amount.toFixed(2)}`,
          `Exact Payable: ₹${order.amount.toFixed(2)} (offset ${order.offset_paise >= 0 ? '+' : ''}${order.offset_paise}p)`,
          `UPI ID: ${order.upi_id}`,
          `Expires: ${new Date(order.expires_at_ms).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          })} IST`,
        ].join('\n'),
      });
    } catch (err) {
      pushMessage({
        sender: 'bot',
        text: `Could not generate QR: ${err instanceof Error ? err.message : 'Unknown error'}`,
      });
    }
  }

  async function handleInlineAction(action: string) {
    if (action === 'use_default_fam_upi' && draft.mobile) {
      const defaultUpi = `${draft.mobile}@fam`;
      pushMessage({ sender: 'user', text: `Use ${defaultUpi}` });
      setDraft((prev) => ({ ...prev, upi_id: defaultUpi }));
      setSessionStep(4);
      pushMessage({
        sender: 'bot',
        text: `UPI ID set to ${defaultUpi}\n\nStep 4/5: Send your Gmail address (where FamPay payment alert emails arrive):`,
      });
      return;
    }

    if (action === 'onboard_save_test_mode') {
      pushMessage({ sender: 'user', text: 'Save Anyway (Test Mode)' });
      await finalizeOnboarding(true);
      return;
    }

    if (action === 'onboard_reenter_password') {
      pushMessage({ sender: 'user', text: 'Re-enter App Password' });
      setSessionStep(5);
      pushMessage({ sender: 'bot', text: APP_PASSWORD_INSTRUCTIONS });
      return;
    }

    if (action === 'onboard_cancel') {
      pushMessage({ sender: 'user', text: 'Cancel' });
      setSessionStep(null);
      setDraft({});
      pushMessage({ sender: 'bot', text: 'Onboarding cancelled.' });
      return;
    }

    if (action === 'action_test_qr_10') {
      pushMessage({ sender: 'user', text: 'Test QR (/pay 10)' });
      await runTestQr(10);
      return;
    }

    if (action === 'action_stats') {
      const m = activeMerchant || merchants[0];
      if (!m) return;
      const merchantOrders = orders.filter((o) => o.merchant_id === m.merchant_id);
      const paid = merchantOrders.filter((o) => o.status === 'PAID');
      const pending = merchantOrders.filter((o) => o.status === 'PENDING');
      const vol = paid.reduce((sum, o) => sum + o.amount, 0);
      pushMessage({ sender: 'user', text: 'Stats' });
      pushMessage({
        sender: 'bot',
        text: [
          `Merchant Statistics (${m.store_name})`,
          '',
          `Paid Orders: ${paid.length}`,
          `Pending Orders: ${pending.length}`,
          `Confirmed Volume: ₹${vol.toFixed(2)}`,
        ].join('\n'),
      });
      return;
    }

    if (action === 'action_docs') {
      pushMessage({ sender: 'user', text: 'Documentation' });
      pushMessage({
        sender: 'bot',
        text: [
          'FamPay Gateway API Endpoints',
          'POST /api/v1/order/create  (X-API-Key)',
          'POST /api/v1/order/status  (X-API-Key)',
          'POST /api/v1/confirm-webhook  (X-Webhook-Secret)',
          '',
          'Command: /pay <amount> generates a live test QR.',
        ].join('\n'),
      });
      return;
    }

    if (action === 'action_delete_api') {
      pushMessage({ sender: 'user', text: 'Delete API' });
      pushMessage({
        sender: 'bot',
        text: 'Are you sure you want to delete your API key? Storefronts using it will stop working immediately.',
        inlineButtons: [
          { label: 'Confirm Delete', action: 'action_delete_api_confirm' },
          { label: 'Keep Account', action: 'action_delete_api_cancel' },
        ],
      });
      return;
    }

    if (action === 'action_delete_api_confirm') {
      if (activeMerchant) {
        onMerchantDeleted(activeMerchant.merchant_id);
        setActiveMerchantId(null);
      }
      pushMessage({ sender: 'user', text: 'Confirm Delete' });
      pushMessage({
        sender: 'bot',
        text: 'Your API key and merchant credentials have been deleted.',
      });
      return;
    }

    if (action === 'action_delete_api_cancel') {
      pushMessage({ sender: 'user', text: 'Keep Account' });
      pushMessage({ sender: 'bot', text: 'Account kept active.' });
    }
  }

  async function handleSend(rawInput: string) {
    const text = rawInput.trim();
    if (!text) return;
    setInputText('');
    pushMessage({ sender: 'user', text });

    if (text === '/start') {
      pushMessage({
        sender: 'bot',
        text: 'Welcome back to FamPay Gateway Bot. Use the reply keyboard menu below.',
      });
      return;
    }

    if (text.startsWith('/pay')) {
      const arg = text.replace('/pay', '').trim();
      const amount = Number.parseFloat(arg);
      if (!Number.isFinite(amount) || amount < 1 || amount > 100000) {
        pushMessage({
          sender: 'bot',
          text: 'Usage: /pay <amount> (between 1 and 100000). Example: /pay 10',
        });
        return;
      }
      await runTestQr(amount);
      return;
    }

    if (text === 'Cancel') {
      setSessionStep(null);
      setDraft({});
      pushMessage({
        sender: 'bot',
        text: 'Cancelled. Choose an option from the menu whenever you are ready.',
      });
      return;
    }

    if (text === 'Documentation') {
      pushMessage({
        sender: 'bot',
        text: [
          'FamPay Gateway API Documentation',
          '• POST /api/v1/order/create — Header: X-API-Key',
          '• POST /api/v1/order/status — Header: X-API-Key',
          '• POST /api/v1/confirm-webhook — Header: X-Webhook-Secret',
          '',
          'Try typing /pay 25 in this chat to test live QR generation.',
        ].join('\n'),
      });
      return;
    }

    if (text === 'Support & Help') {
      pushMessage({
        sender: 'bot',
        text: [
          'Support & Help',
          '• IMAP login failed? Enable 2-Step Verification and generate a 16-letter Google App Password.',
          '• Spaces in the App Password are stripped automatically.',
          '• Use the "Simulate IMAP failure" toggle on the right to preview the fallback buttons.',
        ].join('\n'),
      });
      return;
    }

    if (text === 'Get API Key') {
      setSessionStep(1);
      setDraft({});
      pushMessage({
        sender: 'bot',
        text: 'Step 1/5: Enter your Store or Merchant Name:',
      });
      return;
    }

    if (text === 'My API Key') {
      const m = activeMerchant || merchants[0];
      if (!m) {
        pushMessage({
          sender: 'bot',
          text: 'You do not have an API key yet. Tap "Get API Key" to create one.',
        });
        return;
      }
      setActiveMerchantId(m.merchant_id);
      pushMessage({
        sender: 'bot',
        text: [
          'Your Merchant Account',
          '',
          `Store: ${m.store_name}`,
          `Merchant ID: ${m.merchant_id}`,
          `UPI ID: ${m.upi_id}`,
          `Gmail: ${m.gmail}`,
          `API Key Prefix: ${m.api_key_prefix}`,
          `Mode: ${m.test_mode ? 'Test Mode' : 'Live (IMAP verified)'}`,
        ].join('\n'),
        inlineButtons: [
          { label: 'Test QR (/pay 10)', action: 'action_test_qr_10' },
          { label: 'Stats', action: 'action_stats' },
          { label: 'Documentation', action: 'action_docs' },
          { label: 'Delete API', action: 'action_delete_api' },
        ],
      });
      return;
    }

    // 5-Step Onboarding State Machine
    if (sessionStep === 1) {
      if (text.length < 2 || text.length > 60) {
        pushMessage({
          sender: 'bot',
          text: 'Please enter a valid Store / Merchant Name (2 to 60 characters).',
        });
        return;
      }
      setDraft((prev) => ({ ...prev, store_name: text }));
      setSessionStep(2);
      pushMessage({
        sender: 'bot',
        text: 'Step 2/5: Enter your 10-digit FamPay Mobile Number:',
      });
      return;
    }

    if (sessionStep === 2) {
      const digits = text.replace(/\D/g, '').slice(-10);
      if (!/^[6-9]\d{9}$/.test(digits)) {
        pushMessage({
          sender: 'bot',
          text: 'Please enter a valid 10-digit Indian mobile number starting with 6-9.',
        });
        return;
      }
      setDraft((prev) => ({ ...prev, mobile: digits }));
      setSessionStep(3);
      const quickUpi = `${digits}@fam`;
      pushMessage({
        sender: 'bot',
        text: `Step 3/5: Enter your FamPay UPI ID, or tap the quick button below to use ${quickUpi}:`,
        inlineButtons: [{ label: `Use ${quickUpi}`, action: 'use_default_fam_upi' }],
      });
      return;
    }

    if (sessionStep === 3) {
      const upi = text.toLowerCase();
      if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(upi)) {
        pushMessage({
          sender: 'bot',
          text: 'Invalid UPI ID format. Use <handle>@<provider>.',
        });
        return;
      }
      setDraft((prev) => ({ ...prev, upi_id: upi }));
      setSessionStep(4);
      pushMessage({
        sender: 'bot',
        text: 'Step 4/5: Send your Gmail address (for FamPay payment alert emails):',
      });
      return;
    }

    if (sessionStep === 4) {
      const gmail = text.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(gmail)) {
        pushMessage({
          sender: 'bot',
          text: 'Please enter a valid Gmail address.',
        });
        return;
      }
      setDraft((prev) => ({ ...prev, gmail }));
      setSessionStep(5);
      pushMessage({ sender: 'bot', text: APP_PASSWORD_INSTRUCTIONS });
      return;
    }

    if (sessionStep === 5) {
      const stripped = text.replace(/\s+/g, '');
      if (!/^[a-zA-Z0-9]{16}$/.test(stripped)) {
        pushMessage({
          sender: 'bot',
          text: 'That does not look like a 16-character Google App Password. Spaces are stripped automatically—please paste the 16 characters again.',
        });
        return;
      }

      if (simulateImapFailure) {
        setDraft((prev) => ({ ...prev, pending_app_password: stripped }));
        pushMessage({
          sender: 'bot',
          text: 'IMAP verification failed: Invalid credentials (simulated failure).\n\nYou can double-check your App Password or save in Test Mode for now.',
          inlineButtons: [
            { label: 'Save Anyway (Test Mode)', action: 'onboard_save_test_mode' },
            { label: 'Re-enter App Password', action: 'onboard_reenter_password' },
            { label: 'Cancel', action: 'onboard_cancel' },
          ],
        });
        return;
      }

      await finalizeOnboarding(false);
      return;
    }

    pushMessage({
      sender: 'bot',
      text: 'Tap "Get API Key" to start onboarding, or send /pay 10 for a live test QR.',
    });
  }

  function resetChat() {
    setSessionStep(null);
    setDraft({});
    setMessages([
      {
        id: `reset-${Date.now()}`,
        sender: 'bot',
        text: 'Conversation reset. Tap "Get API Key" to begin the 5-step onboarding wizard.',
        timestamp: nowTime(),
      },
    ]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Telegram bot simulator
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Walk through the exact <span className="font-mono text-slate-800">grammy</span> 5-step
            onboarding flow, reply keyboard, IMAP failure fallback, and <span className="font-mono">/pay</span> QR command.
          </p>
        </div>

        <button
          type="button"
          onClick={resetChat}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Chat
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Chat Viewport */}
        <div className="lg:col-span-7 flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">FamPay Gateway Bot</p>
              <p className="text-xs text-slate-500">
                Simulated webhook · {sessionStep ? `Step ${sessionStep}/5 active` : 'Idle'}
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500">/api/webhook</span>
          </div>

          <div
            ref={scrollRef}
            className="flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-4 max-h-[420px] min-h-[340px]"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-emerald-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {msg.qrUrl && (
                    <img
                      src={msg.qrUrl}
                      alt="Generated UPI payment QR code"
                      className="mb-2.5 h-40 w-40 rounded border border-slate-200 bg-white p-1.5"
                    />
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  {msg.inlineButtons && msg.inlineButtons.length > 0 && (
                    <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {msg.inlineButtons.map((btn) => (
                        <button
                          key={btn.action}
                          type="button"
                          onClick={() => handleInlineAction(btn.action)}
                          className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-center text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50 hover:border-emerald-200 cursor-pointer"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <p
                    className={`mt-1 text-right text-[10px] ${
                      msg.sender === 'user' ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {msg.timestamp}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Composer + Reply Keyboard */}
          <div className="border-t border-slate-200 bg-white p-3 space-y-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend(inputText);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  sessionStep === 5
                    ? 'Paste your 16-character Google App Password'
                    : 'Type a reply or /pay <amount>'
                }
                className="flex-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>

            {/* Exact Reply Keyboard Layout */}
            <div className="space-y-1.5 border-t border-slate-100 pt-2.5">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSend('Get API Key')}
                  className="rounded border border-slate-200 bg-slate-50 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  Get API Key
                </button>
                <button
                  type="button"
                  onClick={() => handleSend('My API Key')}
                  className="rounded border border-slate-200 bg-slate-50 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  My API Key
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSend('Documentation')}
                  className="rounded border border-slate-200 bg-slate-50 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  Documentation
                </button>
                <button
                  type="button"
                  onClick={() => handleSend('Support & Help')}
                  className="rounded border border-slate-200 bg-slate-50 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                >
                  Support &amp; Help
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleSend('Cancel')}
                className="w-full rounded border border-slate-200 bg-slate-50 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>

        {/* Right Panel: Firestore bot_sessions State + IMAP Branch Toggle */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">IMAP test control</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Toggle how Step 5/5 behaves when verifying the 16-character Google App Password via{' '}
              <span className="font-mono text-slate-800">imapflow</span>.
            </p>

            <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-md border border-slate-200 p-3 text-xs">
              <div>
                <span className="font-medium text-slate-900">Simulate IMAP auth failure</span>
                <p className="text-slate-500">
                  Shows Save Anyway (Test Mode), Re-enter, and Cancel inline buttons
                </p>
              </div>
              <input
                type="checkbox"
                checked={simulateImapFailure}
                onChange={(e) => setSimulateImapFailure(e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
            </label>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5 flex-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Live <span className="font-mono text-xs">bot_sessions/{'{chatId}'}</span>
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Mirrors the Firestore document persisted during the 5-step wizard.
            </p>
            <pre className="mt-3 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800">
              {JSON.stringify(
                sessionStep
                  ? {
                      step: sessionStep,
                      draft: {
                        store_name: draft.store_name ?? null,
                        mobile: draft.mobile ?? null,
                        upi_id: draft.upi_id ?? null,
                        gmail: draft.gmail ?? null,
                        app_password: draft.pending_app_password
                          ? '(pending retry — stripped)'
                          : null,
                      },
                    }
                  : { status: 'empty (deleted upon completion or cancel)' },
                null,
                2
              )}
            </pre>
            <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <p className="font-medium text-slate-800">Field format reference</p>
              <p>Step 1: Store name (2–60 characters)</p>
              <p>Step 2: 10-digit Indian mobile number (starts with 6–9)</p>
              <p>Step 3: UPI ID (<span className="font-mono">&lt;handle&gt;@&lt;provider&gt;</span>) or quick button</p>
              <p>Step 4: Gmail address receiving FamPay credit alerts</p>
              <p>Step 5: 16-character Google App Password (spaces stripped)</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
