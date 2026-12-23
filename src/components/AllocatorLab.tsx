import { useState, useMemo } from 'react';
import { Unlock, Layers, Plus } from 'lucide-react';
import {
  SandboxMerchant,
  ActiveAmountLock,
  AllocationDirection,
  toPaise,
  fromPaise,
  lockDocId,
  MAX_OFFSET_PAISE,
} from '../lib/gatewayEngine';

interface AllocatorLabProps {
  merchants: SandboxMerchant[];
  activeLocks: Record<string, ActiveAmountLock>;
  nowMs: number;
  onAllocate: (params: {
    merchant: SandboxMerchant;
    baseAmount: number;
    direction: AllocationDirection;
    count: number;
  }) => void;
  onReleaseLock: (lockId: string) => void;
  onExpireAllForUpi: (upiId: string) => void;
}

function formatCountdown(expiresAtMs: number, nowMs: number): string {
  const sec = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function AllocatorLab({
  merchants,
  activeLocks,
  nowMs,
  onAllocate,
  onReleaseLock,
  onExpireAllForUpi,
}: AllocatorLabProps) {
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>(
    merchants[0]?.merchant_id || ''
  );
  const [baseAmountInput, setBaseAmountInput] = useState('5');
  const [direction, setDirection] = useState<AllocationDirection>('up');
  const [selectedLockId, setSelectedLockId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const merchant =
    merchants.find((m) => m.merchant_id === selectedMerchantId) || merchants[0];
  const baseAmount = Math.max(1, Number.parseFloat(baseAmountInput) || 5);
  const basePaise = toPaise(baseAmount);

  const slotItems = useMemo(() => {
    if (!merchant) return [];
    const step = direction === 'down' ? -1 : 1;
    const list: Array<{
      offset: number;
      paise: number;
      amount: number;
      lockId: string;
      lock: ActiveAmountLock | null;
    }> = [];

    for (let i = 0; i <= MAX_OFFSET_PAISE; i++) {
      const candidate = basePaise + i * step;
      if (candidate < 1) continue;
      const id = lockDocId(merchant.upi_id, candidate);
      const rawLock = activeLocks[id];
      const liveLock = rawLock && rawLock.expires_at_ms > nowMs ? rawLock : null;
      list.push({
        offset: i * step,
        paise: candidate,
        amount: fromPaise(candidate),
        lockId: id,
        lock: liveLock,
      });
    }
    return list;
  }, [merchant, basePaise, direction, activeLocks, nowMs]);

  const occupiedCount = slotItems.filter((s) => s.lock !== null).length;
  const selectedLock = selectedLockId ? activeLocks[selectedLockId] : null;

  function triggerAllocation(count: number) {
    if (!merchant) return;
    setErrorMsg(null);
    const parsed = Number.parseFloat(baseAmountInput);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100000) {
      setErrorMsg('Enter a base amount between ₹1 and ₹100,000.');
      return;
    }
    try {
      onAllocate({
        merchant,
        baseAmount: parsed,
        direction,
        count,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Allocation failed.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Micro-paise allocator lab
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Test concurrent checkouts against the same UPI ID and base amount. Each order reserves a
          unique slot for 5 minutes across up to 99 paise offsets in either direction.
        </p>
      </div>

      {!merchant ? (
        <section className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <h2 className="text-sm font-semibold text-slate-900">No merchant registered yet</h2>
          <p className="mt-1.5 text-xs text-slate-500">
            Complete the 5-step onboarding in the Telegram Bot Simulator first to allocate
            micro-paise slots against a real merchant UPI ID.
          </p>
        </section>
      ) : (
        <>

      {/* Controls Bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700">Merchant UPI ID</label>
            <select
              value={merchant?.merchant_id || ''}
              onChange={(e) => setSelectedMerchantId(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            >
              {merchants.map((m) => (
                <option key={m.merchant_id} value={m.merchant_id}>
                  {m.store_name} ({m.upi_id})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Base amount (₹)</label>
            <input
              type="number"
              min={1}
              max={100000}
              step="1"
              value={baseAmountInput}
              onChange={(e) => setBaseAmountInput(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>

          <div className="md:col-span-3">
            <span className="block text-xs font-medium text-slate-700">Direction</span>
            <div className="mt-1.5 flex rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setDirection('up')}
                className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  direction === 'up'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Up (+₹0.01)
              </button>
              <button
                type="button"
                onClick={() => setDirection('down')}
                className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  direction === 'down'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Down (-₹0.01)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 md:col-span-3 md:justify-end">
            <button
              type="button"
              onClick={() => triggerAllocation(1)}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Reserve 1
            </button>
            <button
              type="button"
              onClick={() => triggerAllocation(5)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5 text-slate-500" />
              Burst 5
            </button>
          </div>
        </div>

        {errorMsg && (
          <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorMsg}
          </p>
        )}
      </section>

      {/* Slot Grid + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                100-slot reservation window (0 to {direction === 'down' ? '-99' : '+99'} paise)
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {occupiedCount} locked · {slotItems.length - occupiedCount} free around ₹
                {baseAmount.toFixed(2)}
              </p>
            </div>
            {merchant && occupiedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onExpireAllForUpi(merchant.upi_id);
                  setSelectedLockId(null);
                }}
                className="text-xs font-medium text-red-700 hover:text-red-800 cursor-pointer"
              >
                Release all locks
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            {slotItems.map((slot) => {
              const isLocked = slot.lock !== null;
              const isSelected = selectedLockId === slot.lockId && isLocked;
              return (
                <button
                  key={slot.lockId}
                  type="button"
                  onClick={() => setSelectedLockId(isLocked ? slot.lockId : null)}
                  title={
                    isLocked
                      ? `Locked by ${slot.lock?.order_id} · ₹${slot.amount.toFixed(2)}`
                      : `Free · ₹${slot.amount.toFixed(2)}`
                  }
                  className={`rounded border px-1 py-2 text-center font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : isLocked
                        ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                        : 'border-slate-200 bg-slate-50/70 text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  <div>{slot.amount.toFixed(2)}</div>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span>Free slot: subtle gray</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-800">Locked slot: amber (5-min reservation)</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-800">Selected: deep emerald</span>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold text-slate-900">Lock document inspector</h2>
          <p className="mt-1 text-xs text-slate-500">
            Firestore path: <span className="font-mono">active_amounts/{'{upi}_{paise}'}</span>
          </p>

          {selectedLock && selectedLock.expires_at_ms > nowMs ? (
            <div className="mt-4 space-y-3 text-xs">
              <dl className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Order ID</dt>
                  <dd className="font-mono font-medium text-slate-900">{selectedLock.order_id}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Payable Amount</dt>
                  <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                    ₹{selectedLock.amount.toFixed(2)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Offset</dt>
                  <dd className="font-mono text-slate-800 tabular-nums">
                    {selectedLock.offset_paise >= 0
                      ? `+${selectedLock.offset_paise}`
                      : selectedLock.offset_paise}{' '}
                    paise
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Expires In</dt>
                  <dd className="font-mono text-amber-700 tabular-nums">
                    {formatCountdown(selectedLock.expires_at_ms, nowMs)}
                  </dd>
                </div>
              </dl>

              <p className="break-all font-mono text-[11px] text-slate-500">
                ID: {selectedLock.lock_id}
              </p>

              <button
                type="button"
                onClick={() => {
                  onReleaseLock(selectedLock.lock_id);
                  setSelectedLockId(null);
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
              >
                <Unlock className="h-3.5 w-3.5" />
                Release Lock Now
              </button>
            </div>
          ) : (
            <p className="mt-6 text-xs leading-relaxed text-slate-500">
              Select any amber locked slot in the grid to inspect its Firestore lock document, live
              countdown timer, and manually free the slot.
            </p>
          )}
        </section>
      </div>
        </>
      )}
    </div>
  );
}
