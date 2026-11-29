import React, { useState } from 'react';
import {
  ExternalLink,
  Globe,
  Loader2,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

interface PageSummaryResult {
  url: string;
  title: string;
  summary: string;
  keyPoints: string[];
  excerpt: string;
}

interface BrowserViewProps {
  sessionToken: string;
  isOnline: boolean;
}

export const BrowserView: React.FC<BrowserViewProps> = ({ sessionToken, isOnline }) => {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PageSummaryResult | null>(null);

  const handleReadPage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned || loading) return;
    if (!isOnline) {
      setError('Reading a web page requires an internet connection.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/research/read-page', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ url: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<PageSummaryResult> & {
        error?: string;
      };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not read that webpage.');
      }
      setResult({
        url: data.url,
        title: data.title || data.url,
        summary: data.summary || '',
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        excerpt: data.excerpt || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read that page.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-3xl mx-auto space-y-5 pb-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-white">Browser &amp; Page Reader</h1>
          <p className="text-sm text-slate-400">
            Paste any public link to fetch, clean, and summarize it safely without ads or trackers.
          </p>
        </div>

        {/* Step 8 Android Live Browser Placeholder Banner */}
        <div className="hud-glass-elevated rounded-2xl p-4 sm:p-5 border-[var(--hud-border-strong)] flex items-start gap-3">
          <Smartphone className="w-5 h-5 hud-accent-text shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-white">Live browser comes with the Android update</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Full embedded live browsing will arrive in the companion Android app wrapper. Right now, use the SSRF-protected Page Reader below to summarize any public article or documentation link.
            </p>
          </div>
        </div>

        {/* Privacy & SSRF Protection Notice */}
        <div className="hud-glass rounded-xl px-4 py-3 text-xs text-slate-300 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 hud-accent-text shrink-0" />
          <span>
            Public http/https links only (private/local network addresses blocked). SENTINEL never asks for or stores website passwords, and never sends your memories or keys to any website.
          </span>
        </div>

        {/* Page Reader Form */}
        <form onSubmit={handleReadPage} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
          <label htmlFor="page-reader-url" className="text-xs font-medium text-slate-300 block">
            Public webpage URL
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="page-reader-url"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://en.wikipedia.org/wiki/Progressive_web_app"
                required
                className="w-full min-h-[46px] rounded-xl bg-black/50 border border-white/12 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !urlInput.trim()}
              className="min-h-[46px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
              <span>{loading ? 'Reading...' : 'Read & summarize'}</span>
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/70 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </div>
          )}
        </form>

        {/* Summary Output */}
        {result && (
          <article className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-white leading-snug">{result.title}</h2>
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs hud-accent-text hover:underline break-all"
              >
                <span>{result.url}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>

            {result.summary && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">Summary</h3>
                <p className="text-sm text-slate-100 leading-relaxed">{result.summary}</p>
              </div>
            )}

            {result.keyPoints.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">Key points</h3>
                <ul className="space-y-1.5">
                  {result.keyPoints.map((pt, i) => (
                    <li key={i} className="text-sm text-slate-200 flex items-start gap-2">
                      <span className="hud-accent-text mt-1">•</span>
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.excerpt && (
              <details className="rounded-xl bg-black/35 border border-white/8 p-3">
                <summary className="text-xs font-medium text-slate-300 cursor-pointer">
                  View clean text excerpt
                </summary>
                <p className="mt-2.5 text-xs text-slate-400 whitespace-pre-wrap leading-relaxed">
                  {result.excerpt}
                </p>
              </details>
            )}
          </article>
        )}
      </div>
    </div>
  );
};
