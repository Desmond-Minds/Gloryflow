import { useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import type { DesktopUpdateState } from '../desktopBridge.ts';

interface DesktopUpdaterCardProps {
  externalState?: DesktopUpdateState | null;
}

export function DesktopUpdaterCard({ externalState }: DesktopUpdaterCardProps) {
  const isDesktop = Boolean(window.gloryflowDesktop?.isDesktop);
  const [state, setState] = useState<DesktopUpdateState | null>(externalState ?? null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [repoInput, setRepoInput] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    if (externalState) {
      setState(externalState);
      if (externalState.repo && !repoInput) {
        setRepoInput(externalState.repo);
      }
    }
  }, [externalState]);

  useEffect(() => {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.isDesktop) return;
    let active = true;
    void bridge.getUpdateState?.().then((s) => {
      if (active && s) {
        setState(s);
        if (s.repo) setRepoInput(s.repo);
      }
    });
    const unsub = bridge.onUpdateState?.((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  async function handleCheck() {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.checkForUpdates) return;
    const next = await bridge.checkForUpdates({ silent: false });
    if (next) setState(next);
  }

  async function handleInstall() {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.installUpdate) return;
    const next = await bridge.installUpdate();
    if (next) setState(next);
  }

  async function handleSaveConfig() {
    const bridge = window.gloryflowDesktop;
    if (!bridge?.saveUpdaterConfig) return;
    setSavingConfig(true);
    setConfigMsg(null);
    try {
      const res = await bridge.saveUpdaterConfig({
        repoOverride: repoInput.trim(),
        ...(tokenInput.trim() ? { githubToken: tokenInput.trim() } : {}),
      });
      if (!res.ok) {
        setConfigMsg(res.error || 'Could not save updater configuration.');
      } else {
        if (res.state) setState(res.state);
        setTokenInput('');
        setConfigMsg('Saved. Checking GitHub Releases now…');
        void handleCheck();
      }
    } finally {
      setSavingConfig(false);
    }
  }

  const busy =
    state?.status === 'checking' ||
    state?.status === 'downloading' ||
    state?.status === 'verifying' ||
    state?.status === 'installing';

  return (
    <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <ArrowDownCircle className="w-4 h-4 text-[#D4A853]" />
            App Updates (1-Click GitHub Auto-Updater)
          </h2>
          <p className="text-xs text-neutral-400">
            {isDesktop
              ? `Installed version v${state?.currentVersion || '1.0.0'}${
                  state?.repo ? ` · Linked to ${state.repo}` : ''
                }. Updates install in place and preserve all API keys, Bibles, songs, and Whisper models.`
              : 'Available automatically in the installed Windows desktop app. Each GitHub build publishes a signed-hash release for 1-click in-app updates.'}
          </p>
        </div>

        {isDesktop && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheck()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 disabled:opacity-50 border border-white/15 text-xs font-medium text-neutral-200 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#D4A853] ${
                  state?.status === 'checking' ? 'animate-spin' : ''
                }`}
              />
              <span>{state?.status === 'checking' ? 'Checking…' : 'Check for Updates'}</span>
            </button>

            {state?.status === 'available' && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b867] text-[#0B0D11] text-xs font-semibold transition-colors"
              >
                <ArrowDownCircle className="w-3.5 h-3.5" />
                <span>
                  Update to v{state.latestVersion}
                  {state.totalMB ? ` (${state.totalMB} MB)` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-[11px] text-neutral-400 hover:text-white transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Repo</span>
            </button>
          </div>
        )}
      </div>

      {isDesktop && state && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-neutral-200">
              {state.status === 'up_to_date' && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              {state.status === 'offline' && (
                <CloudOff className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              )}
              {(state.status === 'downloading' ||
                state.status === 'verifying' ||
                state.status === 'installing') && (
                <Loader2 className="w-3.5 h-3.5 text-[#D4A853] animate-spin shrink-0" />
              )}
              {state.status === 'available' && (
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
              )}
              <span>{state.error || state.message}</span>
            </span>

            {state.status === 'downloading' && state.totalMB > 0 && (
              <span className="text-[11px] text-neutral-400 font-mono">
                {state.downloadedMB} / {state.totalMB} MB ({state.progressPercent}%)
              </span>
            )}
          </div>

          {(state.status === 'downloading' ||
            state.status === 'verifying' ||
            state.status === 'installing') && (
            <div className="w-full h-2 rounded-full bg-[#0B0D11] border border-white/10 overflow-hidden">
              <div
                className="h-full bg-[#D4A853] transition-all duration-200"
                style={{ width: `${Math.max(4, state.progressPercent)}%` }}
              />
            </div>
          )}

          {state.status === 'available' && state.releaseNotes && (
            <div className="text-[11px] text-neutral-300 bg-[#0B0D11] border border-white/10 rounded px-3 py-2">
              <span className="text-[#D4A853] font-medium">What&apos;s new: </span>
              {state.releaseNotes}
            </div>
          )}
        </div>
      )}

      {isDesktop && showAdvanced && (
        <div className="pt-3 border-t border-white/10 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-[11px] text-neutral-400 mb-1">
              GitHub Repository (auto-filled when built on GitHub)
            </label>
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="username/gloryflow-ai"
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-[11px] text-neutral-400 mb-1">
              Optional Read-Only GitHub Token (only needed if repo is private)
            </label>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={state?.hasGithubToken ? 'Token saved (enter new to replace)' : 'Leave blank for public repos'}
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig()}
              className="w-full px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b867] disabled:opacity-50 text-[#0B0D11] text-xs font-semibold transition-colors"
            >
              {savingConfig ? 'Saving…' : 'Save'}
            </button>
          </div>
          {configMsg && (
            <p className="md:col-span-12 text-[11px] text-neutral-300">{configMsg}</p>
          )}
        </div>
      )}
    </section>
  );
}
