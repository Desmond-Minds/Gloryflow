import { useCallback, useEffect, useMemo, useState } from 'react';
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
  IntelligenceCategory,
  ProviderModelOption,
  ServiceState,
} from '../../shared/types.ts';

interface AgentPipelineBarProps {
  serviceState: ServiceState;
  providers: ProviderModelOption[];
  selectedProviders: Record<IntelligenceCategory, string>;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onOpenProviderDrawer: () => void;
  onAgent3Completed?: () => Promise<void>;
}

interface AgentsStatusResponse {
  elapsedFormatted: string;
  agents: AgentRuntimeStatus[];
  agent3IntervalMin: number;
}

function compactModelLabel(opt: ProviderModelOption): string {
  switch (opt.id) {
    case 'gemini-transcribe-live-1':
      return 'Gemini Transcribe Live 1 (Primary)';
    case 'gemini-3.5-transcribe-live':
      return 'Gemini 3.5 Live STT (Backup)';
    case 'gemini-4-live':
      return 'Gemini 4 Live';
    case 'gemini-4-live-translate':
      return 'Gemini 4 Live Translate';
    case 'gemini-3.5-transcribe':
      return 'Gemini 3.5 Transcribe';
    case 'gemini-helium':
      return 'Gemini Flash (Helium)';
    case 'gemini-3.5-flash-lite':
      return 'Gemini 3.5 Flash Lite';
    case 'gemini-4-hydrogen':
      return 'Gemini 4 Hydrogen';
    case 'deepgram-nova':
      return 'Deepgram Nova-3';
    case 'assemblyai-streaming':
      return 'AssemblyAI Universal';
    case 'groq-whisper':
      return 'Groq Whisper V3 Turbo';
    case 'cloudflare-whisper':
      return 'Cloudflare Whisper';
    case 'mistral-voxtral':
      return 'Mistral Voxtral';
    case 'openai-whisper':
      return 'OpenAI Whisper (Cloud)';
    case 'azure-ai-speech':
      return 'Azure AI Speech';
    case 'builtin-whisper-tiny-en':
      return 'OpenAI Whisper Tiny EN (Offline)';
    case 'builtin-whisper-base-en':
      return 'OpenAI Whisper Base EN (Offline)';
    case 'local-phonetic-dtw':
      return 'Local Bible / OS Speech (Offline)';
    case 'local-offline-extractive':
      return 'Local Extractive (Offline)';
    case 'openai-gpt-4o-mini':
      return 'OpenAI GPT-4o Mini';
    case 'openai-gpt-4o':
      return 'OpenAI GPT-4o';
    case 'huggingface-open-source':
      return 'Hugging Face Qwen2.5';
    default:
      return `${opt.provider} · ${opt.modelId}`;
  }
}

export function AgentPipelineBar({
  serviceState,
  providers,
  selectedProviders,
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

  const a1Options = useMemo(
    () => providers.filter((p) => p.categories.includes('live_audio') || p.categories.includes('transcription')),
    [providers]
  );
  const a2Options = useMemo(
    () => providers.filter((p) => p.categories.includes('scripture_reasoning')),
    [providers]
  );
  const a3Options = useMemo(
    () => providers.filter((p) => p.categories.includes('sermon_intelligence')),
    [providers]
  );

  const a1 = status?.agents.find((a) => a.id === 'agent1_transcription');
  const a2 = status?.agents.find((a) => a.id === 'agent2_scripture');
  const a3 = status?.agents.find((a) => a.id === 'agent3_sermon');
  const hotCount = standby?.rows.filter((r) => r.role === 'hot_standby').length ?? 0;
  const warmCount = standby?.rows.filter((r) => r.role === 'warm_standby').length ?? 0;

  const isLocked = Boolean(serviceState.scriptureLocked);
  const isPaused = Boolean(serviceState.autoScripturePaused);
  const intervalMin = serviceState.agent3IntervalMin ?? 5;

  const a1Value = selectedProviders.live_audio || selectedProviders.transcription || 'auto';
  const a2Value = selectedProviders.scripture_reasoning || 'gemini-4-hydrogen';
  const a3Value = selectedProviders.sermon_intelligence || 'auto';

  return (
    <div className="bg-[#11151E] border border-white/10 rounded-lg px-3 py-2 mb-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
      {/* 3-Agent Live Engine Selectors + Hot-Standby Readiness */}
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        {/* Agent 1: Live Listening & Transcription (Synced with Director Listening Model) */}
        <div className="flex items-center gap-1.5 text-neutral-300">
          <Activity
            className={`w-3.5 h-3.5 shrink-0 ${
              a1?.status === 'active' ? 'text-emerald-400' : 'text-neutral-500'
            }`}
          />
          <span className="font-semibold text-white" title="Agent 1: Live Listening & Transcription Model">
            A1
          </span>
          <select
            aria-label="Agent 1 Transcription and Listening Model"
            value={a1Value}
            onChange={(e) => {
              const next = e.target.value;
              void onUpdateSettings({
                selectedProviders: { live_audio: next, transcription: next },
              });
            }}
            className="bg-[#0B0E14] border border-white/12 hover:border-white/25 rounded px-1.5 py-0.5 text-[11px] text-neutral-200 max-w-[190px] truncate cursor-pointer"
            title="Agent 1 (Transcription) — synced automatically with Director Listening Model"
          >
            {serviceState.engineMode !== 'offline' && (
              <option value="auto">Auto Online Failover</option>
            )}
            <optgroup label="Cloud Listening Models">
              {a1Options
                .filter((opt) => opt.requiresOnline)
                .map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {compactModelLabel(opt)}
                    {!opt.configured ? ' (No Key)' : ''}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Built-In Offline Models">
              {a1Options
                .filter((opt) => !opt.requiresOnline)
                .map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {compactModelLabel(opt)}
                  </option>
                ))}
            </optgroup>
          </select>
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

        {/* Agent 2: Scripture Detection & Reasoning */}
        <div className="flex items-center gap-1.5 text-neutral-300">
          <BookOpen className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
          <span className="font-semibold text-white" title={a2?.detail || 'Agent 2: Scripture Detection & Reasoning'}>
            A2
          </span>
          <select
            aria-label="Agent 2 Scripture Reasoning Model"
            value={a2Value}
            onChange={(e) =>
              void onUpdateSettings({
                selectedProviders: { scripture_reasoning: e.target.value },
              })
            }
            className="bg-[#0B0E14] border border-white/12 hover:border-white/25 rounded px-1.5 py-0.5 text-[11px] text-neutral-200 max-w-[165px] truncate cursor-pointer"
            title={a2?.detail || 'Agent 2: Scripture Reasoning Model'}
          >
            {a2Options.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {compactModelLabel(opt)}
                {!opt.configured && opt.requiresOnline ? ' (No Key)' : ''}
              </option>
            ))}
          </select>
        </div>

        <span className="text-white/15">|</span>

        {/* Agent 3: Sermon Intelligence & Announcements */}
        <div className="flex items-center gap-1.5 text-neutral-300">
          <Sparkles
            className={`w-3.5 h-3.5 shrink-0 ${
              a3?.status === 'processing' ? 'text-amber-300 animate-pulse' : 'text-sky-400'
            }`}
          />
          <span className="font-semibold text-white" title={a3?.detail || 'Agent 3: Sermon Intelligence'}>
            A3
          </span>
          <select
            aria-label="Agent 3 Sermon Intelligence Model"
            value={a3Value}
            onChange={(e) =>
              void onUpdateSettings({
                selectedProviders: { sermon_intelligence: e.target.value },
              })
            }
            className="bg-[#0B0E14] border border-white/12 hover:border-white/25 rounded px-1.5 py-0.5 text-[11px] text-neutral-200 max-w-[165px] truncate cursor-pointer"
            title={a3?.detail || `Agent 3: Sermon Intelligence (${intervalMin === 0 ? 'Manual' : `Every ${intervalMin}m`})`}
          >
            {serviceState.engineMode !== 'offline' && (
              <option value="auto">Auto Online Failover</option>
            )}
            {a3Options.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {compactModelLabel(opt)}
                {!opt.configured && opt.requiresOnline ? ' (No Key)' : ''}
              </option>
            ))}
          </select>
          <span className="text-neutral-500 text-[10px]">
            {intervalMin === 0 ? 'Manual' : `${intervalMin}m`}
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
