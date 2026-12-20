import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Flame,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type {
  FailbackPolicy,
  FailoverTestSuiteReport,
  HotStandbyDashboardSnapshot,
  StandbyConnectionState,
  StandbyReadinessState,
  StandbyRole,
  SttProviderId,
} from '../../shared/types.ts';

interface HotStandbyDashboardPanelProps {
  onStatusChanged?: () => void;
}

function roleBadge(role: StandbyRole): { label: string; cls: string } {
  switch (role) {
    case 'active':
      return { label: 'Active', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'hot_standby':
      return { label: 'Hot Standby', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
    case 'warm_standby':
      return { label: 'Warm Standby', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35' };
    case 'emergency_offline':
      return { label: 'Emergency', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' };
    case 'disabled':
      return { label: 'Disabled', cls: 'bg-neutral-800 text-neutral-500 border-white/10' };
    default:
      return { label: 'Backup', cls: 'bg-white/5 text-neutral-300 border-white/10' };
  }
}

function connectionLabel(state: StandbyConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Connected';
    case 'prepared':
      return 'Prepared';
    case 'available':
      return 'Available';
    case 'degraded':
      return 'Degraded';
    case 'reconnecting':
      return 'Reconnecting';
    case 'local':
      return 'Local';
    case 'unconfigured':
      return 'No Key';
    case 'disabled':
      return 'Disabled';
  }
}

function readinessLabel(state: StandbyReadinessState): string {
  switch (state) {
    case 'transcribing':
      return 'Transcribing';
    case 'ready':
      return 'Ready';
    case 'ready_to_activate':
      return 'Ready to Activate';
    case 'not_initialized':
      return 'Not Initialized';
    case 'warming':
      return 'Warming...';
    case 'recovering':
      return 'Recovering';
    case 'failed':
      return 'Failed';
    case 'available':
      return 'Available';
    case 'disabled':
      return 'Disabled';
  }
}

function recoveryStateBadge(state: HotStandbyDashboardSnapshot['recoveryState']): { label: string; cls: string } {
  switch (state) {
    case 'nominal':
      return { label: 'Nominal', cls: 'text-emerald-300' };
    case 'failover_active':
      return { label: 'Failover Active', cls: 'text-sky-300' };
    case 'recovering_primary':
      return { label: 'Recovering Primary', cls: 'text-amber-300' };
    case 'ready_for_failback':
      return { label: 'Primary Recovered (Standby)', cls: 'text-emerald-300' };
    case 'emergency_offline':
      return { label: 'Emergency Offline', cls: 'text-orange-300' };
  }
}

function shortTime(iso: string | null): string {
  if (!iso) return '—';
  return iso.slice(11, 19);
}

export function HotStandbyDashboardPanel({ onStatusChanged }: HotStandbyDashboardPanelProps) {
  const [snap, setSnap] = useState<HotStandbyDashboardSnapshot | null>(null);
  const [prewarming, setPrewarming] = useState(false);
  const [testingFailover, setTestingFailover] = useState(false);
  const [testReport, setTestReport] = useState<FailoverTestSuiteReport | null>(null);
  const [showBillingNotes, setShowBillingNotes] = useState(false);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/stt/standby/status');
      if (res.ok) {
        setSnap((await res.json()) as HotStandbyDashboardSnapshot);
      }
    } catch {
      // ignore transient poll error
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();
    const timer = setInterval(() => void fetchSnapshot(), 6_000);
    return () => clearInterval(timer);
  }, [fetchSnapshot]);

  const updateConfig = async (patch: Record<string, unknown>) => {
    const res = await fetch('/api/stt/standby/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setSnap((await res.json()) as HotStandbyDashboardSnapshot);
      onStatusChanged?.();
    }
  };

  const handlePrewarm = async () => {
    setPrewarming(true);
    try {
      const res = await fetch('/api/stt/standby/prewarm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setSnap((await res.json()) as HotStandbyDashboardSnapshot);
        onStatusChanged?.();
      }
    } finally {
      setPrewarming(false);
    }
  };

  const handleFailback = async (targetProviderId: SttProviderId) => {
    const res = await fetch('/api/stt/standby/failback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetProviderId }),
    });
    if (res.ok) {
      setSnap((await res.json()) as HotStandbyDashboardSnapshot);
      onStatusChanged?.();
    }
  };

  const handleToggleProviderStandby = async (providerId: SttProviderId, currentlyEnabled: boolean) => {
    if (!snap) return;
    const disabled = new Set(snap.config.standbyDisabled);
    if (currentlyEnabled) {
      disabled.add(providerId);
    } else {
      disabled.delete(providerId);
    }
    await updateConfig({ standbyDisabled: Array.from(disabled) });
  };

  const handleRunTests = async () => {
    setTestingFailover(true);
    try {
      const res = await fetch('/api/stt/standby/run-tests', { method: 'POST' });
      if (res.ok) {
        setTestReport((await res.json()) as FailoverTestSuiteReport);
      }
    } finally {
      setTestingFailover(false);
    }
  };

  if (!snap) {
    return (
      <div className="rounded-lg border border-white/10 bg-[#141821] p-4 flex items-center gap-2 text-xs text-neutral-400">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        Loading Hot-Standby STT Readiness Dashboard...
      </div>
    );
  }

  const recBadge = recoveryStateBadge(snap.recoveryState);

  return (
    <div className="rounded-lg border border-sky-500/25 bg-[#121722] p-4 space-y-3.5">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-sky-400" />
            Hot-Standby STT Readiness &amp; Instant Failover Dashboard
          </h3>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            Active transcription + pre-warmed standby agents with {snap.rollingBufferSeconds}s rolling audio buffer &amp; overlap deduplication.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handlePrewarm()}
            disabled={prewarming}
            className="px-2.5 py-1 rounded text-[11px] font-medium bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/35 inline-flex items-center gap-1"
          >
            {prewarming ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
            Pre-Warm Standby
          </button>
          <button
            type="button"
            onClick={() => void handleRunTests()}
            disabled={testingFailover}
            className="px-2.5 py-1 rounded text-[11px] font-medium bg-white/8 hover:bg-white/15 text-neutral-200 border border-white/10 inline-flex items-center gap-1"
          >
            {testingFailover ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Play className="w-3 h-3 text-emerald-400" />
            )}
            Test 12 Failover Scenarios
          </button>
        </div>
      </div>

      {/* Live Telemetry Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        <div className="rounded bg-[#0C1018] border border-white/8 px-2.5 py-2">
          <div className="text-[10px] text-neutral-500">Active / Standby</div>
          <div className="font-mono text-emerald-300 truncate">{snap.activeProviderId}</div>
          <div className="font-mono text-[10px] text-sky-300 truncate">
            Standby: {snap.primaryStandbyId || 'None'}
          </div>
        </div>
        <div className="rounded bg-[#0C1018] border border-white/8 px-2.5 py-2">
          <div className="text-[10px] text-neutral-500">Recovery State</div>
          <div className={`font-semibold ${recBadge.cls}`}>{recBadge.label}</div>
          <div className="text-[10px] text-neutral-500">
            Failovers: {snap.failoverCount} · Last: {shortTime(snap.lastFailoverAt)}
          </div>
        </div>
        <div className="rounded bg-[#0C1018] border border-white/8 px-2.5 py-2">
          <div className="text-[10px] text-neutral-500">Rolling Audio Buffer</div>
          <div className="font-mono text-white">
            {snap.liveBufferDurationSec}s / {snap.rollingBufferSeconds}s
          </div>
          <div className="text-[10px] text-neutral-500">
            Deduped overlaps: {snap.dedupedSegmentsTotal}
          </div>
        </div>
        <div className="rounded bg-[#0C1018] border border-white/8 px-2.5 py-2">
          <div className="text-[10px] text-neutral-500">Failback Policy</div>
          <div className="text-neutral-200 capitalize">
            {snap.config.failbackPolicy.replace(/_/g, ' ')}
          </div>
          <div className="text-[10px] text-neutral-500">
            Max Standby: {snap.config.maxStandbyAgents} agents
          </div>
        </div>
      </div>

      {/* Pending Failback Banner (when recovered primary is waiting in standby) */}
      {snap.pendingFailbackTo && snap.pendingFailbackTo !== snap.activeProviderId && (
        <div className="rounded bg-emerald-950/30 border border-emerald-500/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-emerald-200 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              Primary <span className="font-mono">{snap.pendingFailbackTo}</span> has recovered and is ready in Standby. Current stream remains uninterrupted.
            </span>
          </span>
          <button
            type="button"
            onClick={() => void handleFailback(snap.pendingFailbackTo!)}
            className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 font-medium inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            Switch Back Now
          </button>
        </div>
      )}

      {snap.operatorNotice && (
        <div className="text-[11px] text-sky-200 bg-sky-950/25 border border-sky-500/25 rounded px-2.5 py-1.5 flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>{snap.operatorNotice}</span>
        </div>
      )}

      {/* Standby Readiness Table (Section 4.7.9) */}
      <div className="overflow-x-auto rounded border border-white/10 bg-[#0C1018]">
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-neutral-400 bg-white/[0.02]">
              <th className="py-2 px-2.5">Provider</th>
              <th className="py-2 px-2">Role</th>
              <th className="py-2 px-2">Connection</th>
              <th className="py-2 px-2">Readiness</th>
              <th className="py-2 px-2">Heartbeat / Avg</th>
              <th className="py-2 px-2 text-right">Standby</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {snap.rows.map((row) => {
              const rb = roleBadge(row.role);
              return (
                <tr key={row.providerId} className="hover:bg-white/[0.02]">
                  <td className="py-2 px-2.5">
                    <div className="font-medium text-white flex items-center gap-1.5">
                      <span>{row.name}</span>
                      {row.liveSocketOpen && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-sky-400 inline-block"
                          title="Persistent standby socket genuinely open & receiving KeepAlive"
                        />
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-neutral-500">{row.model}</div>
                    {showBillingNotes && (
                      <div className="text-[10px] text-neutral-400 mt-1 max-w-xs leading-snug">
                        {row.billingNote}
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${rb.cls}`}>
                      {rb.label}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-neutral-300">{connectionLabel(row.connectionState)}</td>
                  <td className="py-2 px-2 text-neutral-300">
                    <div>{readinessLabel(row.readiness)}</div>
                    {row.lastTranscriptAt && (
                      <div className="text-[10px] font-mono text-neutral-500">
                        Tx {shortTime(row.lastTranscriptAt)}
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-2 font-mono text-[10px] text-neutral-400">
                    <div>HB {shortTime(row.lastHeartbeatAt)}</div>
                    <div>{row.averageLatencyMs !== null ? `${row.averageLatencyMs} ms` : '—'}</div>
                  </td>
                  <td className="py-2 px-2 text-right">
                    {row.providerId !== 'offline-fallback' && row.role !== 'active' ? (
                      <button
                        type="button"
                        onClick={() => void handleToggleProviderStandby(row.providerId, row.standbyEnabled)}
                        className={`px-2 py-0.5 rounded text-[10px] border ${
                          row.standbyEnabled
                            ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                            : 'bg-neutral-800 border-white/10 text-neutral-500'
                        }`}
                        title="Enable or disable standby pre-warming for this provider"
                      >
                        {row.standbyEnabled ? 'On' : 'Off'}
                      </button>
                    ) : (
                      <span className="text-[10px] text-neutral-500">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Standby Policy & Resource Management Controls (4.7.6, 4.7.7, 4.7.8) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">Standby Agents Maintained</label>
          <select
            value={snap.config.maxStandbyAgents}
            onChange={(e) => void updateConfig({ maxStandbyAgents: Number(e.target.value) })}
            className="w-full bg-[#0B0E14] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value={1}>1 Standby (Lowest Cost)</option>
            <option value={2}>2 Standbys (Recommended)</option>
            <option value={3}>3 Standbys (Max Redundancy)</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">Rolling Recovery Buffer</label>
          <select
            value={snap.config.rollingBufferSeconds}
            onChange={(e) => void updateConfig({ rollingBufferSeconds: Number(e.target.value) })}
            className="w-full bg-[#0B0E14] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value={5}>5 seconds</option>
            <option value={8}>8 seconds (Recommended)</option>
            <option value={10}>10 seconds</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">Primary Failback Policy</label>
          <select
            value={snap.config.failbackPolicy}
            onChange={(e) => void updateConfig({ failbackPolicy: e.target.value as FailbackPolicy })}
            className="w-full bg-[#0B0E14] border border-white/10 rounded px-2 py-1 text-xs text-white"
          >
            <option value="manual">Manual Failback (Recommended)</option>
            <option value="auto_after_stable">Auto After Stable Recovery ({snap.config.stableRecoveryMinutes}m)</option>
            <option value="keep_until_service_end">Keep Active Until Service Ends</option>
            <option value="safe_transition">Return at Safe Transition</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-neutral-400">
        <button
          type="button"
          onClick={() => setShowBillingNotes((v) => !v)}
          className="text-sky-300 hover:text-sky-200 underline underline-offset-2"
        >
          {showBillingNotes ? 'Hide' : 'Show'} per-provider standby billing &amp; connection strategy notes
        </button>
        <button
          type="button"
          onClick={() => void fetchSnapshot()}
          className="inline-flex items-center gap-1 text-neutral-400 hover:text-white"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh
        </button>
      </div>

      {/* 12-Scenario Failover Verification Report (4.7.10) */}
      {testReport && (
        <div className="rounded border border-white/10 bg-[#0B0E14] p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white flex items-center gap-1.5">
              {testReport.failed === 0 ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              )}
              Failover Verification Suite: {testReport.passed}/{testReport.total} Passed
            </span>
            <span className="text-[10px] font-mono text-neutral-500">
              {shortTime(testReport.ranAt)}
            </span>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-white/5 text-[11px]">
            {testReport.results.map((r) => (
              <div key={r.scenarioNumber} className="py-1.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-neutral-200 font-medium">
                    <span className={r.passed ? 'text-emerald-400 mr-1.5' : 'text-red-400 mr-1.5'}>
                      {r.passed ? 'PASS' : 'FAIL'}
                    </span>
                    #{r.scenarioNumber} {r.name}
                  </div>
                  <div className="text-[10px] text-neutral-400">{r.summary}</div>
                </div>
                {r.handoffMs > 0 && (
                  <span className="text-[10px] font-mono text-sky-300 shrink-0">{r.handoffMs}ms</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
