import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Cloud,
  Flame,
  Loader2,
  Lock,
  Pause,
  Play,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type {
  AgentRuntimeStatus,
  HotStandbyDashboardSnapshot,
  ServiceState,
} from '../../shared/types.ts';

interface AgentPipelineBarProps {
  serviceState: ServiceState;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onOpenProviderDrawer: () => void;
  onAgent3Completed?: () => Promise<void>;
}

interface AgentsStatusResponse {
  elapsedFormatted: string;
  agents: AgentRuntimeStatus[];
  agent3IntervalMin: number;
}

export function AgentPipelineBar({
  serviceState,
  onUpdateSettings,
  onOpenProviderDrawer,
  onAgent3Completed,
}: AgentPipelineBarProps) {
  const [status, setStatus] = useState<AgentsStatusResponse | null>(null);
  const [standby, setStandby] = useState<HotStandbyDashboardSnapshot | null>(null);
  const [runningAgent3, setRunningAgent3] = useState(false);

  const poll = useCallback(async () => {
    try {
      const [agentRes, standbyRes] = await Promise.all([
        fetch('/api/agents/status'),
        fetch('/api/stt/standby/status'),
      ]);
      if (agentRes.ok) {
        setStatus((await agentRes.json()) as AgentsStatusResponse);
      }
      if (standbyRes.ok) {
        setStandby((await standbyRes.json()) as HotStandbyDashboardSnapshot);
      }
    } catch {
      // ignore transient poll error
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 8_000);
    return () => clearInterval(timer);
  }, [poll]);

  const handleRunAgent3Now = async () => {
    if (runningAgent3) return;
    setRunningAgent3(true);
    try {
      const res = await fetch('/api/agents/sermon/run', { method: 'POST' });
      if (res.ok) {
        await poll();
        await onAgent3Completed?.();
      }
    } finally {
      setRunningAgent3(false);
    }
  };

  const a1 = status?.agents.find((a) => a.id === 'agent1_transcription');
  const a2 = status?.agents.find((a) => a.id === 'agent2_scripture');
  const a3 = status?.agents.find((a) => a.id === 'agent3_sermon');
  const hotCount = standby?.rows.filter((r) => r.role === 'hot_standby').length ?? 0;
  const warmCount = standby?.rows.filter((r) => r.role === 'warm_standby').length ?? 0;

  const isLocked = Boolean(serviceState.scriptureLocked);
  const isPaused = Boolean(serviceState.autoScripturePaused);
  const intervalMin = serviceState.agent3IntervalMin ?? 5;

  return (
    <div className="bg-[#11151E] border border-white/10 rounded-lg px-3 py-2 mb-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
      {/* 3-Agent Live Indicators + Hot-Standby Readiness */}
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        <div className="flex items-center gap-1.5 text-neutral-300">
          <Activity
            className={`w-3.5 h-3.5 ${
              a1?.status === 'active' ? 'text-emerald-400' : 'text-neutral-500'
            }`}
          />
          <span className="font-semibold text-white">A1</span>
          <span className="text-neutral-400 truncate max-w-[150px]" title={a1?.detail || ''}>
            {standby?.activeProviderId || a1?.activeProvider || 'gemini-live'}
          </span>
          {status?.elapsedFormatted && (
            <span className="font-mono text-[10px] text-neutral-500">{status.elapsedFormatted}</span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenProviderDrawer}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 text-sky-300 text-[10px] font-medium"
          title="Open Hot-Standby STT Readiness & Failover Dashboard"
        >
          <Flame className="w-3 h-3 text-sky-400" />
          {hotCount > 0
            ? `${hotCount} Hot${warmCount > 0 ? ` · ${warmCount} Warm` : ''} Standby`
            : warmCount > 0
            ? `${warmCount} Warm Standby`
            : 'Standby Ready'}
        </button>

        <span className="text-white/15">|</span>

        <div className="flex items-center gap-1.5 text-neutral-300">
          <BookOpen className="w-3.5 h-3.5 text-[#D4A853]" />
          <span className="font-semibold text-white">A2</span>
          <span className="text-neutral-400 truncate max-w-[200px]" title={a2?.detail || ''}>
            {a2?.detail || '80% auto-broadcast gate'}
          </span>
        </div>

        <span className="text-white/15">|</span>

        <div className="flex items-center gap-1.5 text-neutral-300">
          <Sparkles
            className={`w-3.5 h-3.5 ${
              a3?.status === 'processing' ? 'text-amber-300 animate-pulse' : 'text-sky-400'
            }`}
          />
          <span className="font-semibold text-white">A3</span>
          <span className="text-neutral-400 truncate max-w-[180px]" title={a3?.detail || ''}>
            {intervalMin === 0 ? 'Manual' : `Every ${intervalMin}m`}
          </span>
          <button
            type="button"
            disabled={runningAgent3}
            onClick={() => void handleRunAgent3Now()}
            className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-medium inline-flex items-center gap-1"
            title="Run Agent 3 Sermon Summary, Punchlines & Contextual Announcements now"
          >
            {runningAgent3 && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
            Analyze
          </button>
        </div>
      </div>

      {/* Manual Override Controls (Always take precedence over AI automation) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void onUpdateSettings({ scriptureLocked: !isLocked })}
          className={`px-2 py-1 rounded border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
            isLocked
              ? 'bg-amber-500/20 border-amber-500/45 text-amber-200'
              : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
          }`}
          title="Lock current Live Scripture so AI never overwrites it"
        >
          {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          {isLocked ? 'Scripture Locked' : 'Lock Scripture'}
        </button>

        <button
          type="button"
          onClick={() => void onUpdateSettings({ autoScripturePaused: !isPaused })}
          className={`px-2 py-1 rounded border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
            isPaused
              ? 'bg-orange-500/20 border-orange-500/45 text-orange-200'
              : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
          }`}
          title="Pause automatic AI projection while keeping suggestions active"
        >
          {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          {isPaused ? 'Resume Auto' : 'Pause Auto'}
        </button>

        <button
          type="button"
          onClick={onOpenProviderDrawer}
          className="px-2 py-1 rounded border border-[#D4A853]/35 bg-[#D4A853]/15 hover:bg-[#D4A853]/25 text-[#F2D28B] text-[11px] font-medium inline-flex items-center gap-1"
        >
          <Cloud className="w-3 h-3" />
          Providers
        </button>
      </div>
    </div>
  );
}
