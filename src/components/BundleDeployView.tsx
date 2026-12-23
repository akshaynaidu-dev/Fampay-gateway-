import { useState, useMemo } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import { BUNDLE_FILES } from '../lib/bundleManifest';

interface BundleDeployViewProps {
  onDownloadZip: () => Promise<void>;
  isZipping: boolean;
}

export function BundleDeployView({ onDownloadZip, isZipping }: BundleDeployViewProps) {
  const [selectedPath, setSelectedPath] = useState('api/webhook.js');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [publicBaseUrl, setPublicBaseUrl] = useState('https://fampay-gateway-bot.vercel.app');
  const [webhookSecretLabel, setWebhookSecretLabel] = useState('<TELEGRAM_WEBHOOK_SECRET>');

  const selectedFile = useMemo(
    () => BUNDLE_FILES.find((f) => f.path === selectedPath) || BUNDLE_FILES[0],
    [selectedPath]
  );

  const groupedFiles = useMemo(() => {
    const groups = new Map<string, typeof BUNDLE_FILES>();
    for (const file of BUNDLE_FILES) {
      const existing = groups.get(file.group) || [];
      existing.push(file);
      groups.set(file.group, existing);
    }
    return Array.from(groups.entries());
  }, []);

  const cleanBase = publicBaseUrl.trim().replace(/\/$/, '') || 'https://your-app.vercel.app';
  const setWebhookCurl = `curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "${cleanBase}/api/webhook",
    "secret_token": "${webhookSecretLabel.trim() || '<TELEGRAM_WEBHOOK_SECRET>'}"
  }'`;

  async function handleCopy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Project bundle &amp; deploy guide
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect every complete, zero-placeholder file in{' '}
            <span className="font-mono text-slate-800">fampay-gateway-bot</span> or download the
            standalone archive ready for GitHub and Vercel.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isZipping}
          className="inline-flex items-center gap-2 self-start rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
        >
          <Download className="h-3.5 w-3.5" />
          {isZipping ? 'Preparing ZIP...' : 'Download Project ZIP'}
        </button>
      </div>

      {/* File Browser */}
      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-12">
        <aside className="border-b border-slate-200 bg-slate-50/70 p-3 lg:col-span-4 lg:border-b-0 lg:border-r max-h-[540px] overflow-y-auto">
          <div className="space-y-4">
            {groupedFiles.map(([group, files]) => (
              <div key={group}>
                <p className="px-2 pb-1 text-xs font-semibold text-slate-500">{group}</p>
                <div className="space-y-0.5">
                  {files.map((file) => {
                    const active = file.path === selectedFile.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedPath(file.path)}
                        className={`w-full rounded-md px-2.5 py-2 text-left font-mono text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-50 font-semibold text-emerald-900'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {file.path}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <div className="flex flex-col lg:col-span-8 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-slate-900 truncate">
                {selectedFile.path}
              </p>
              <p className="text-xs text-slate-500 truncate">{selectedFile.summary}</p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(selectedFile.content, selectedFile.path)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === selectedFile.path ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  Copied file
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-400" />
                  Copy file
                </>
              )}
            </button>
          </div>
          <pre className="flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 max-h-[480px]">
            {selectedFile.content}
          </pre>
        </div>
      </div>

      {/* Interactive Telegram setWebhook Builder */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Deployment checklist &amp; Telegram webhook generator
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            After deploying to Vercel, copy your production domain from{' '}
            <span className="font-medium text-slate-800">Project Settings → Domains</span> to
            generate your exact <span className="font-mono">setWebhook</span> command.
          </p>
        </div>

        <ol className="grid grid-cols-1 gap-3 text-xs text-slate-700 md:grid-cols-3">
          <li className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
            <p className="font-semibold text-slate-900">1. Push &amp; Deploy</p>
            <p className="mt-1 leading-relaxed text-slate-600">
              Unzip the bundle, push to GitHub, and import into Vercel as Framework Preset “Other”.
            </p>
          </li>
          <li className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
            <p className="font-semibold text-slate-900">2. Set Env Vars</p>
            <p className="mt-1 leading-relaxed text-slate-600">
              Add <span className="font-mono">TELEGRAM_BOT_TOKEN</span>,{' '}
              <span className="font-mono">FIREBASE_SERVICE_ACCOUNT</span>,{' '}
              <span className="font-mono">PUBLIC_BASE_URL</span>,{' '}
              <span className="font-mono">WEBHOOK_SECRET</span>, and{' '}
              <span className="font-mono">ENCRYPTION_KEY</span>, then redeploy.
            </p>
          </li>
          <li className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
            <p className="font-semibold text-slate-900">3. Start IMAP Worker</p>
            <p className="mt-1 leading-relaxed text-slate-600">
              Run <span className="font-mono">node workers/gmail-confirm.js</span> on a persistent
              VPS or Termux with the same Firebase and encryption keys.
            </p>
          </li>
        </ol>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">PUBLIC_BASE_URL</label>
            <input
              type="text"
              value={publicBaseUrl}
              onChange={(e) => setPublicBaseUrl(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              TELEGRAM_WEBHOOK_SECRET (optional)
            </label>
            <input
              type="text"
              value={webhookSecretLabel}
              onChange={(e) => setWebhookSecretLabel(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
          </div>
        </div>

        <div className="relative">
          <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 pr-24 font-mono text-xs leading-relaxed text-slate-800">
            {setWebhookCurl}
          </pre>
          <button
            type="button"
            onClick={() => handleCopy(setWebhookCurl, 'set-webhook')}
            className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {copiedKey === 'set-webhook' ? (
              <>
                <Check className="h-3 w-3 text-emerald-700" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-slate-400" />
                Copy
              </>
            )}
          </button>
        </div>
      </section>
    </div>
  );
}
