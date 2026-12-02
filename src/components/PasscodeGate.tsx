import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { CoreLogo } from './CoreLogo';
import { HoloBackground } from './HoloBackground';

interface PasscodeGateProps {
  configured: boolean;
  configSource: 'env' | 'first_run' | 'unconfigured';
  onAuthenticated: (token: string, expiresAt: number) => void;
}

export const PasscodeGate: React.FC<PasscodeGateProps> = ({
  configured,
  configSource,
  onAuthenticated,
}) => {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetupMode = !configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = passcode.trim();
    if (trimmed.length < 12) {
      setError('Passcode must be at least 12 characters long.');
      return;
    }

    if (isSetupMode && trimmed !== confirmPasscode.trim()) {
      setError('Passcodes do not match.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = isSetupMode ? '/api/auth/setup' : '/api/auth/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        token?: string;
        expiresAt?: number;
        error?: string;
      };

      if (!response.ok || !data.token) {
        setError(data.error || 'Authentication failed. Please try again.');
        return;
      }

      setPasscode('');
      setConfirmPasscode('');
      onAuthenticated(data.token, data.expiresAt ?? Date.now() + 12 * 60 * 60 * 1000);
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      data-mode="mix"
      className="min-h-screen hud-canvas text-slate-100 flex flex-col items-center justify-center p-5 relative overflow-hidden"
    >
      <HoloBackground mode="mix" />
      <div className="fixed inset-0 hud-scanlines pointer-events-none z-[1]" aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md holo-panel-elevated p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <CoreLogo
            mode="mix"
            state={loading ? 'thinking' : 'idle'}
            size={120}
            label="SENTINEL Core"
          />
          <div className="space-y-1">
            <h1 className="holo-heading text-2xl font-bold tracking-widest text-white uppercase">
              SENTINEL
            </h1>
            <p className="text-sm text-slate-400">
              {isSetupMode
                ? 'Create your 12+ character owner passcode to secure this HUD.'
                : 'Enter your owner passcode to unlock your private HUD.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="owner-passcode" className="block text-sm font-medium text-slate-200">
              {isSetupMode ? 'New owner passcode' : 'Owner passcode'}
            </label>
            <div className="relative">
              <input
                id="owner-passcode"
                type={showPasscode ? 'text' : 'password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                placeholder="At least 12 characters"
                minLength={12}
                required
                className="w-full min-h-[48px] rounded-xl bg-black/50 border border-[var(--hud-border-strong)] px-4 pr-12 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((prev) => !prev)}
                aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-100"
              >
                {showPasscode ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              {passcode.trim().length} / 12 minimum characters
            </p>
          </div>

          {isSetupMode && (
            <div className="space-y-2">
              <label htmlFor="confirm-passcode" className="block text-sm font-medium text-slate-200">
                Confirm passcode
              </label>
              <input
                id="confirm-passcode"
                type={showPasscode ? 'text' : 'password'}
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter your passcode"
                minLength={12}
                required
                className="w-full min-h-[48px] rounded-xl bg-black/50 border border-[var(--hud-border-strong)] px-4 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/60 border border-red-500/40 px-4 py-3 text-sm text-red-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-xl hud-accent-btn disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2"
          >
            {isSetupMode ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>
              {loading
                ? 'Verifying...'
                : isSetupMode
                  ? 'Set passcode and unlock'
                  : 'Unlock SENTINEL'}
            </span>
          </button>
        </form>

        <div className="pt-4 border-t border-white/10 text-xs text-slate-400 leading-relaxed space-y-1.5">
          {isSetupMode ? (
            <p>
              First-run protection: this passcode is hashed on the server with scrypt. For permanent
              deployments, also set <span className="font-mono hud-accent-text">OWNER_PASSCODE_HASH</span> in
              Settings &gt; Secrets.
            </p>
          ) : (
            <p>
              Protected by scrypt hashing, signed sessions, and login rate limiting (
              {configSource === 'env' ? 'configured via server secret' : 'configured on first run'}).
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
