/**
 * WAVE C — Browser Isolated Code Sandbox (Web Worker).
 * Executes JavaScript snippets in a separate Blob Worker thread with:
 * - ZERO access to DOM, localStorage, sessionStorage, cookies, or sessionToken
 * - Network APIs (fetch, XMLHttpRequest, WebSocket, importScripts) shadowed out
 * - Strict 2.5-second execution kill switch against infinite loops
 */

export interface SandboxRunResult {
  ok: boolean;
  logs: string[];
  returnValue?: string;
  error?: string;
  durationMs: number;
}

const WORKER_BOOTSTRAP = `
self.fetch = () => { throw new Error('Network access is disabled inside SENTINEL Code Sandbox.'); };
self.XMLHttpRequest = function() { throw new Error('Network access is disabled inside SENTINEL Code Sandbox.'); };
self.WebSocket = function() { throw new Error('Network access is disabled inside SENTINEL Code Sandbox.'); };
self.importScripts = () => { throw new Error('External script loading is disabled inside SENTINEL Code Sandbox.'); };

self.onmessage = function(ev) {
  const code = String(ev.data || '');
  const logs = [];
  const formatVal = (v) => {
    if (v === undefined) return 'undefined';
    if (v === null) return 'null';
    if (typeof v === 'object') {
      try { return JSON.stringify(v); } catch { return String(v); }
    }
    return String(v);
  };

  const sandboxConsole = {
    log: (...args) => logs.push(args.map(formatVal).join(' ')),
    warn: (...args) => logs.push('[warn] ' + args.map(formatVal).join(' ')),
    error: (...args) => logs.push('[error] ' + args.map(formatVal).join(' ')),
  };

  const started = Date.now();
  try {
    const fn = new Function('console', '"use strict";\\n' + code);
    const out = fn(sandboxConsole);
    self.postMessage({
      ok: true,
      logs: logs.slice(0, 60),
      returnValue: out !== undefined ? formatVal(out) : undefined,
      durationMs: Date.now() - started,
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      logs: logs.slice(0, 60),
      error: err && err.message ? String(err.message) : String(err),
      durationMs: Date.now() - started,
    });
  }
};
`;

export function runInBrowserSandbox(code: string, timeoutMs = 2500): Promise<SandboxRunResult> {
  return new Promise((resolve) => {
    if (typeof Worker === 'undefined') {
      resolve({
        ok: false,
        logs: [],
        error: 'Web Workers are not supported in this browser.',
        durationMs: 0,
      });
      return;
    }

    const blob = new Blob([WORKER_BOOTSTRAP], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    const started = Date.now();
    let settled = false;

    const cleanup = () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: false,
        logs: [],
        error: `Execution stopped after ${timeoutMs}ms (infinite-loop protection).`,
        durationMs: Date.now() - started,
      });
    }, timeoutMs);

    worker.onmessage = (ev) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(ev.data as SandboxRunResult);
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve({
        ok: false,
        logs: [],
        error: err.message || 'Sandbox syntax or runtime error.',
        durationMs: Date.now() - started,
      });
    };

    worker.postMessage(code.slice(0, 12_000));
  });
}
