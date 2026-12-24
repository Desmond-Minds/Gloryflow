import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  AiFunctionSlot,
  PricingTierKind,
  ProviderDetectionResult,
  ProviderDiagnosticStatus,
  StoredApiKeyPublicRecord,
  UniversalAiStatePayload,
  UniversalProviderKind,
} from '../../shared/types.ts';

interface UniversalAiKeyManagerPanelProps {
  onKeysChanged?: () => void;
  compact?: boolean;
}

const FUNCTION_META: Array<{ id: AiFunctionSlot; label: string }> = [
  { id: 'transcription', label: 'Live Transcription (STT)' },
  { id: 'live_audio', label: 'Real-Time Audio Stream' },
  { id: 'bible_matching', label: 'Bible Matching & Paraphrase' },
  { id: 'sermon_analysis', label: 'Sermon Analysis & Punchlines' },
  { id: 'image_generation', label: 'AI Visuals & Backgrounds' },
  { id: 'translation', label: 'Translation' },
  { id: 'general_ai', label: 'General AI Processing' },
];

const PRICING_LABELS: Record<PricingTierKind, string> = {
  free_tier: 'Free Tier',
  free_restricted: 'Free (Rate Limited)',
  pay_as_you_go: 'Pay-As-You-Go',
  credit_based: 'Credit-Based',
  subscription: 'Subscription',
  mixed_free_paid: 'Free & Paid Tiers',
  unverifiable: 'Billing Unverifiable',
};

function diagBadge(status: ProviderDiagnosticStatus): { label: string; cls: string } {
  switch (status) {
    case 'connected':
      return { label: 'Connected', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'valid_key':
      return { label: 'Valid Key', cls: 'bg-teal-500/15 text-teal-300 border-teal-500/35' };
    case 'model_available':
      return { label: 'Model Available', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' };
    case 'invalid_key':
      return { label: 'Invalid Key', cls: 'bg-red-500/20 text-red-300 border-red-500/40' };
    case 'rate_limited':
      return { label: 'Rate Limited', cls: 'bg-orange-500/20 text-orange-300 border-orange-500/40' };
    case 'unsupported_capability':
      return { label: 'Unsupported Cap', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
    case 'provider_unavailable':
      return { label: 'Provider Unavailable', cls: 'bg-red-500/15 text-red-300 border-red-500/35' };
    case 'configuration_required':
      return { label: 'Config Required', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/35' };
    default:
      return { label: 'Disabled', cls: 'bg-neutral-800 text-neutral-400 border-white/10' };
  }
}

function healthStateBadge(state: 'active' | 'standby' | 'failover_ready' | 'disabled' | 'error'): {
  label: string;
  cls: string;
} {
  switch (state) {
    case 'active':
      return { label: 'Active', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'standby':
      return { label: 'Standby', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' };
    case 'failover_ready':
      return { label: 'Failover Ready', cls: 'bg-teal-500/15 text-teal-300 border-teal-500/35' };
    case 'error':
      return { label: 'Error', cls: 'bg-red-500/20 text-red-300 border-red-500/40' };
    default:
      return { label: 'Disabled', cls: 'bg-neutral-800 text-neutral-400 border-white/10' };
  }
}

export function UniversalAiKeyManagerPanel({
  onKeysChanged,
  compact = false,
}: UniversalAiKeyManagerPanelProps) {
  const [state, setState] = useState<UniversalAiStatePayload | null>(null);
  const [loading, setLoading] = useState(false);

  // Add / Auto-Detect Wizard State
  const [rawApiKey, setRawApiKey] = useState('');
  const [label, setLabel] = useState('');
  const [providerSelection, setProviderSelection] = useState<'auto' | UniversalProviderKind>('auto');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [accountId, setAccountId] = useState('');
  const [selectedFunctions, setSelectedFunctions] = useState<AiFunctionSlot[]>([]);
  const [pricingTier, setPricingTier] = useState<PricingTierKind>('mixed_free_paid');
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detection, setDetection] = useState<ProviderDetectionResult | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Per-key UI interactions
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);
  const [expandedKeyId, setExpandedKeyId] = useState<string | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, string>>({});
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editReplacementKey, setEditReplacementKey] = useState('');
  const [editManualModelId, setEditManualModelId] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<'keys' | 'assignments' | 'health'>('keys');

  const fetchState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/universal-ai/state');
      if (res.ok) {
        setState((await res.json()) as UniversalAiStatePayload);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  const selectedProviderDef =
    providerSelection !== 'auto'
      ? state?.registry.find((p) => p.id === providerSelection)
      : detection?.providerId
      ? state?.registry.find((p) => p.id === detection.providerId)
      : undefined;

  const handleDetect = async () => {
    if (!rawApiKey.trim()) {
      setFeedback({ ok: false, text: 'Paste an API key first to identify and validate its provider.' });
      return;
    }
    setDetecting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/universal-ai/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: rawApiKey.trim(),
          providerHint: providerSelection === 'auto' ? undefined : providerSelection,
          customBaseUrl: customBaseUrl.trim() || undefined,
          accountId: accountId.trim() || undefined,
        }),
      });
      const det = (await res.json()) as ProviderDetectionResult;
      setDetection(det);
      if (det.providerId) {
        setProviderSelection(det.providerId);
        if (!label.trim() && det.providerName) {
          setLabel(`${det.providerName} Key`);
        }
        if (det.recommendedFunctions.length > 0) {
          setSelectedFunctions(det.recommendedFunctions);
        }
        setPricingTier(det.pricingTier);
      }
      setFeedback({ ok: det.validated, text: det.message });
    } catch {
      setFeedback({ ok: false, text: 'Network error while validating API key.' });
    } finally {
      setDetecting(false);
    }
  };

  const handleSaveKey = async () => {
    const resolvedProvider: UniversalProviderKind | null =
      providerSelection !== 'auto' ? providerSelection : detection?.providerId || null;
    if (!rawApiKey.trim()) {
      setFeedback({ ok: false, text: 'API key is required.' });
      return;
    }
    if (!resolvedProvider) {
      setFeedback({
        ok: false,
        text: 'Click "Detect & Validate" first or select the AI provider manually before saving.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/universal-ai/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: label.trim() || undefined,
          providerId: resolvedProvider,
          apiKey: rawApiKey.trim(),
          baseUrl: customBaseUrl.trim() || undefined,
          accountId: accountId.trim() || undefined,
          assignedFunctions: selectedFunctions.length > 0 ? selectedFunctions : undefined,
          pricingTier,
          validateNow: true,
        }),
      });
      const data = (await res.json()) as {
        state?: UniversalAiStatePayload;
        validationMessage?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || 'Could not save API key.' });
      } else {
        if (data.state) setState(data.state);
        // Clear sensitive plaintext from React memory immediately after saving!
        setRawApiKey('');
        setLabel('');
        setCustomBaseUrl('');
        setAccountId('');
        setDetection(null);
        setSelectedFunctions([]);
        setProviderSelection('auto');
        setFeedback({
          ok: true,
          text: data.validationMessage || 'Encrypted API key saved & integrated into Gloryflow.',
        });
        onKeysChanged?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTestKey = async (id: string) => {
    setTestingKeyId(id);
    try {
      const res = await fetch(`/api/universal-ai/keys/${encodeURIComponent(id)}/test`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        state?: UniversalAiStatePayload;
      };
      if (data.state) setState(data.state);
      if (data.message) setFeedback({ ok: Boolean(data.ok), text: data.message });
      onKeysChanged?.();
    } finally {
      setTestingKeyId(null);
    }
  };

  const handlePatchKey = async (id: string, patch: Record<string, unknown>) => {
    const res = await fetch(`/api/universal-ai/keys/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as { state?: UniversalAiStatePayload; error?: string };
    if (res.ok && data.state) {
      setState(data.state);
      onKeysChanged?.();
    } else if (data.error) {
      setFeedback({ ok: false, text: data.error });
    }
  };

  const handleDeleteKey = async (id: string) => {
    const res = await fetch(`/api/universal-ai/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { state?: UniversalAiStatePayload };
    if (res.ok && data.state) {
      setState(data.state);
      setRevealedKeys((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      onKeysChanged?.();
    }
  };

  const handleRevealKey = async (id: string) => {
    if (revealedKeys[id]) {
      setRevealedKeys((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    const res = await fetch(`/api/universal-ai/keys/${encodeURIComponent(id)}/reveal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmReveal: true }),
    });
    if (res.ok) {
      const data = (await res.json()) as { apiKey?: string };
      if (data.apiKey) {
        setRevealedKeys((prev) => ({ ...prev, [id]: data.apiKey! }));
        // Auto-remask after 12 seconds for screen/sanctuary safety
        setTimeout(() => {
          setRevealedKeys((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }, 12_000);
      }
    }
  };

  const handleMovePriority = async (rec: StoredApiKeyPublicRecord, delta: -1 | 1) => {
    const nextPriority = Math.max(1, rec.priority + delta);
    await handlePatchKey(rec.id, { priority: nextPriority });
  };

  const handleAssignmentChange = async (
    fn: AiFunctionSlot,
    patch: { mode: 'automatic' | 'manual'; assignedKeyId?: string | null; assignedModelId?: string | null }
  ) => {
    const res = await fetch('/api/universal-ai/assignments', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignments: {
          [fn]: { fn, ...patch },
        },
      }),
    });
    const data = (await res.json()) as { state?: UniversalAiStatePayload; error?: string };
    if (res.ok && data.state) {
      setState(data.state);
      setFeedback(null);
      if (
        (fn === 'transcription' || fn === 'live_audio') &&
        patch.mode === 'manual' &&
        patch.assignedKeyId === 'builtin-offline-whisper' &&
        patch.assignedModelId
      ) {
        void fetch('/api/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            selectedProviders: {
              live_audio: patch.assignedModelId,
              transcription: patch.assignedModelId,
            },
          }),
        })
          .then(() => onKeysChanged?.())
          .catch(() => {});
      }
    } else if (data.error) {
      setFeedback({ ok: false, text: data.error });
    }
  };

  const handleToggleAutoFallback = async (enabled: boolean) => {
    const res = await fetch('/api/universal-ai/assignments', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoFallbackEnabled: enabled }),
    });
    const data = (await res.json()) as { state?: UniversalAiStatePayload };
    if (res.ok && data.state) setState(data.state);
  };

  const toggleFunctionChip = (fn: AiFunctionSlot) => {
    setSelectedFunctions((prev) =>
      prev.includes(fn) ? prev.filter((x) => x !== fn) : [...prev, fn]
    );
  };

  return (
    <section className="bg-[#12151D] border border-[#D4A853]/25 rounded-lg p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#D4A853]" />
            Universal AI Providers &amp; Encrypted API Key Manager
          </h2>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            Paste any free, paid, or credit-based AI key — Gloryflow auto-detects the provider, discovers account models, verifies capabilities &amp; assigns failover priorities.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {(['keys', 'assignments', 'health'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveSubTab(tab)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                activeSubTab === tab
                  ? 'bg-[#D4A853]/20 border-[#D4A853]/45 text-[#F2D28B]'
                  : 'bg-white/5 border-white/10 text-neutral-300 hover:bg-white/10'
              }`}
            >
              {tab === 'keys'
                ? `API Keys (${state?.keys.length ?? 0})`
                : tab === 'assignments'
                ? 'Function Routing'
                : `Health Dashboard (${state?.healthDashboard.length ?? 0})`}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void fetchState()}
            className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300 border border-white/10"
            title="Refresh Universal AI Registry"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`text-xs px-3 py-2 rounded border flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
              : 'bg-red-950/30 border-red-500/35 text-red-200'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: API KEYS & AUTO-DETECTION WIZARD */}
      {activeSubTab === 'keys' && (
        <div className="space-y-4">
          {/* Add / Detect New Key Form */}
          <div className="rounded-lg bg-[#0C0F16] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-[#D4A853]" />
                Add New AI Provider Key (Auto-Detect + Live Model Discovery)
              </span>
              <span className="text-[10px] text-neutral-400 flex items-center gap-1">
                <Shield className="w-3 h-3 text-emerald-400" />
                Encrypted server-side · Never stored in browser
              </span>
            </div>

            <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-4'} gap-2.5`}>
              <div className={compact ? 'sm:col-span-2' : 'md:col-span-2'}>
                <label className="block text-[10px] text-neutral-400 mb-1">API Key / Access Token</label>
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={rawApiKey}
                  onChange={(e) => {
                    setRawApiKey(e.target.value);
                    setDetection(null);
                  }}
                  placeholder="Paste key from Gemini, OpenAI, Groq, Deepgram, AssemblyAI, Mistral, Claude, OpenRouter..."
                  className="w-full bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white font-mono placeholder:font-sans placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="block text-[10px] text-neutral-400 mb-1">Custom Label</label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Sunday Primary Groq"
                  className="w-full bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] text-neutral-400 mb-1">Provider</label>
                <select
                  value={providerSelection}
                  onChange={(e) => setProviderSelection(e.target.value as 'auto' | UniversalProviderKind)}
                  className="w-full bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="auto">Auto-Detect from Key</option>
                  {(state?.registry || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Extra fields when Cloudflare Account ID or Custom OpenAI-Compatible URL is needed */}
            {(providerSelection === 'cloudflare_ai' ||
              providerSelection === 'custom_openai_compatible' ||
              selectedProviderDef?.requiresAccountId) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(providerSelection === 'custom_openai_compatible' || customBaseUrl) && (
                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">
                      Official HTTPS Base URL (OpenAI-Compatible)
                    </label>
                    <input
                      type="url"
                      value={customBaseUrl}
                      onChange={(e) => setCustomBaseUrl(e.target.value)}
                      placeholder="https://api.provider.com/v1"
                      className="w-full bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white font-mono"
                    />
                  </div>
                )}
                {(providerSelection === 'cloudflare_ai' || selectedProviderDef?.requiresAccountId) && (
                  <div>
                    <label className="block text-[10px] text-neutral-400 mb-1">
                      Cloudflare Account ID (Required)
                    </label>
                    <input
                      type="text"
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      placeholder="32-char Cloudflare Account ID"
                      className="w-full bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Intended Functions & Billing Tier */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-neutral-400 mr-1">Intended Functions:</span>
                {FUNCTION_META.map((fn) => {
                  const active = selectedFunctions.includes(fn.id);
                  return (
                    <button
                      key={fn.id}
                      type="button"
                      onClick={() => toggleFunctionChip(fn.id)}
                      className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                        active
                          ? 'bg-sky-500/20 border-sky-500/45 text-sky-200'
                          : 'bg-white/5 border-white/10 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      {fn.label}
                    </button>
                  );
                })}
              </div>

              <select
                value={pricingTier}
                onChange={(e) => setPricingTier(e.target.value as PricingTierKind)}
                className="bg-[#121621] border border-white/15 rounded px-2 py-1 text-[11px] text-neutral-200"
                title="Billing / Pricing Tier"
              >
                {Object.entries(PRICING_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            {/* Detection Preview Result */}
            {detection && (
              <div className="rounded bg-[#131824] border border-sky-500/25 p-3 space-y-1.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                    <span className="font-semibold text-white">
                      {detection.providerName || 'Manual Provider Selection Needed'}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border ${
                        diagBadge(detection.status).cls
                      }`}
                    >
                      {diagBadge(detection.status).label}
                    </span>
                    {detection.latencyMs > 0 && (
                      <span className="font-mono text-[10px] text-neutral-400">
                        {detection.latencyMs}ms
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-neutral-400">
                    {detection.discoveredModels.length} model(s) discovered
                  </span>
                </div>
                <p className="text-neutral-300">{detection.pricingNote}</p>
                {detection.usageSummary && (
                  <p className="text-emerald-300 font-mono text-[10px]">{detection.usageSummary}</p>
                )}
                {detection.supportedCapabilities.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {detection.supportedCapabilities.map((cap) => (
                      <span
                        key={cap}
                        className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-neutral-300"
                      >
                        {cap.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleDetect()}
                disabled={detecting || !rawApiKey.trim()}
                className="px-3 py-1.5 rounded text-xs font-medium bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 text-sky-200 border border-sky-500/35 inline-flex items-center gap-1.5"
              >
                {detecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                Detect &amp; Validate Key
              </button>

              <button
                type="button"
                onClick={() => void handleSaveKey()}
                disabled={saving || !rawApiKey.trim()}
                className="px-3 py-1.5 rounded text-xs font-semibold bg-[#D4A853] hover:bg-[#e1b968] disabled:opacity-40 text-black inline-flex items-center gap-1.5"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Confirm &amp; Save Encrypted Key
              </button>
            </div>
          </div>

          {/* Saved Keys List */}
          <div className="space-y-2.5">
            {(state?.keys || []).length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/10 p-5 text-center text-xs text-neutral-400">
                No custom encrypted vault keys added yet. Existing server <code className="text-neutral-300">.env</code> keys continue working seamlessly; paste any key above to add multi-key failover or new providers (OpenAI, Claude, Groq, OpenRouter, Mistral, Deepgram, Together, DeepSeek, or Custom OpenAI-Compatible).
              </div>
            ) : (
              (state?.keys || []).map((rec) => {
                const def = state?.registry.find((r) => r.id === rec.providerId);
                const badge = diagBadge(rec.status);
                const isExpanded = expandedKeyId === rec.id;
                const isEditing = editingKeyId === rec.id;
                const revealed = revealedKeys[rec.id];

                return (
                  <div
                    key={rec.id}
                    className={`rounded-lg border p-3.5 space-y-2.5 ${
                      rec.enabled
                        ? 'bg-[#141822] border-white/10'
                        : 'bg-[#10131B] border-white/5 opacity-70'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div
                          className="w-8 h-8 rounded-md flex items-center justify-center text-[10px] font-bold text-black shrink-0"
                          style={{ backgroundColor: def?.accentHex || '#D4A853' }}
                        >
                          {def?.shortBadge || 'AI'}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-mono text-neutral-500">P{rec.priority}</span>
                            <span className="text-xs font-semibold text-white">{rec.label}</span>
                            <span className="text-[11px] text-neutral-400">({rec.providerName})</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-neutral-300">
                              {PRICING_LABELS[rec.pricingTier]}
                              {!rec.quotaVerified ? ' · Quota Unverified' : ''}
                            </span>
                            {typeof rec.latencyMs === 'number' && (
                              <span className="text-[10px] font-mono text-neutral-400">{rec.latencyMs}ms</span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-neutral-400">
                            <code className="bg-black/40 px-1.5 py-0.5 rounded text-neutral-200 font-mono text-[10px]">
                              {revealed || rec.maskedKey}
                            </code>
                            <span>{rec.discoveredModels.length} models</span>
                            {rec.lastSuccessAt && (
                              <span className="text-[10px] text-neutral-500">
                                Last OK: {rec.lastSuccessAt.slice(11, 19)}
                              </span>
                            )}
                            {rec.usageSummary && (
                              <span className="text-[10px] text-emerald-300">{rec.usageSummary}</span>
                            )}
                          </div>

                          {rec.assignedFunctions.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {rec.assignedFunctions.map((fn) => (
                                <span
                                  key={fn}
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-sky-300"
                                >
                                  {fn.replace(/_/g, ' ')}
                                </span>
                              ))}
                            </div>
                          )}

                          {rec.lastError && (
                            <div className="text-[11px] text-red-300 mt-1">{rec.lastError}</div>
                          )}
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex flex-wrap items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleMovePriority(rec, -1)}
                          title="Higher priority"
                          className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMovePriority(rec, 1)}
                          title="Lower priority"
                          className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTestKey(rec.id)}
                          disabled={testingKeyId === rec.id}
                          className="px-2 py-1 rounded text-[11px] font-medium bg-white/8 hover:bg-white/15 text-neutral-200 inline-flex items-center gap-1"
                        >
                          {testingKeyId === rec.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          )}
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevealKey(rec.id)}
                          title={revealed ? 'Hide key' : 'Reveal key temporarily (auto-masks in 12s)'}
                          className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-neutral-300"
                        >
                          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKeyId(isEditing ? null : rec.id);
                            setEditReplacementKey('');
                            setEditManualModelId('');
                          }}
                          className="px-2 py-1 rounded text-[11px] bg-white/5 hover:bg-white/10 text-neutral-300"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePatchKey(rec.id, { enabled: !rec.enabled })}
                          title={rec.enabled ? 'Disable key' : 'Enable key'}
                          className={`p-1.5 rounded border ${
                            rec.enabled
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : 'bg-neutral-800 border-white/10 text-neutral-500'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteKey(rec.id)}
                          title="Revoke & remove key"
                          className="p-1.5 rounded bg-red-500/10 hover:bg-red-500/20 text-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Key Replacement & Manual Model Entry */}
                    {isEditing && (
                      <div className="rounded bg-[#0C0F16] border border-white/10 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <input
                          type="password"
                          autoComplete="off"
                          value={editReplacementKey}
                          onChange={(e) => setEditReplacementKey(e.target.value)}
                          placeholder="Replace expired API key (optional)"
                          className="bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white font-mono"
                        />
                        <input
                          type="text"
                          value={editManualModelId}
                          onChange={(e) => setEditManualModelId(e.target.value)}
                          placeholder="Add manual model ID (optional)"
                          className="bg-[#121621] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void handlePatchKey(rec.id, {
                              ...(editReplacementKey.trim() ? { apiKey: editReplacementKey.trim() } : {}),
                              ...(editManualModelId.trim() ? { manualModelId: editManualModelId.trim() } : {}),
                            });
                            setEditingKeyId(null);
                          }}
                          className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b968] text-black font-semibold text-xs"
                        >
                          Save Key Changes
                        </button>
                      </div>
                    )}

                    {/* Expandable Discovered Models & Capabilities */}
                    <button
                      type="button"
                      onClick={() => setExpandedKeyId(isExpanded ? null : rec.id)}
                      className="text-[11px] text-neutral-400 hover:text-neutral-200 inline-flex items-center gap-1"
                    >
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      {isExpanded ? 'Hide' : 'Show'} Discovered Models ({rec.discoveredModels.length}) &amp; Pricing Info
                    </button>

                    {isExpanded && (
                      <div className="rounded bg-[#0B0E14] border border-white/8 p-3 space-y-2 text-[11px]">
                        <div className="text-neutral-400">{rec.pricingNote}</div>
                        <div className="max-h-44 overflow-y-auto divide-y divide-white/5">
                          {rec.discoveredModels.slice(0, 40).map((m) => (
                            <div key={m.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-neutral-200">{m.id}</span>
                              <div className="flex flex-wrap gap-1">
                                {m.capabilities.map((c) => (
                                  <span
                                    key={c}
                                    className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-neutral-400"
                                  >
                                    {c.replace(/_/g, ' ')}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: AUTOMATIC vs MANUAL AI FUNCTION ASSIGNMENT */}
      {activeSubTab === 'assignments' && state && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#0C0F16] border border-white/10 p-3">
            <div className="text-xs text-neutral-300 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#D4A853]" />
              <span>
                Automatic Provider Fallback across capability-verified providers when the primary fails
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleAutoFallback(!state.autoFallbackEnabled)}
              className={`px-3 py-1 rounded text-xs font-medium border ${
                state.autoFallbackEnabled
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-neutral-800 border-white/10 text-neutral-400'
              }`}
            >
              {state.autoFallbackEnabled ? 'Auto-Fallback Enabled' : 'Auto-Fallback Disabled'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {FUNCTION_META.map((fn) => {
              const rule = state.assignments[fn.id] || { fn: fn.id, mode: 'automatic' };
              const eligibleKeys = state.keys.filter(
                (k) =>
                  k.enabled &&
                  k.discoveredModels.some((m) => m.supportedFunctions.includes(fn.id))
              );
              const supportsBuiltinWhisper = fn.id === 'transcription' || fn.id === 'live_audio';
              const isBuiltinWhisperAssigned =
                supportsBuiltinWhisper && rule.assignedKeyId === 'builtin-offline-whisper';
              const selectedKey = eligibleKeys.find((k) => k.id === rule.assignedKeyId);
              const eligibleModels = isBuiltinWhisperAssigned
                ? [
                    { id: 'builtin-whisper-tiny-en', label: 'OpenAI Whisper Tiny EN (Offline · Fast Live)' },
                    { id: 'builtin-whisper-base-en', label: 'OpenAI Whisper Base EN (Offline · Higher Accuracy)' },
                  ]
                : selectedKey
                ? selectedKey.discoveredModels
                    .filter((m) => m.supportedFunctions.includes(fn.id))
                    .map((m) => ({ id: m.id, label: m.id }))
                : [];
              const hasAnyManualChoice = eligibleKeys.length > 0 || supportsBuiltinWhisper;

              return (
                <div
                  key={fn.id}
                  className="rounded-lg bg-[#0C0F16] border border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{fn.label}</span>
                    <select
                      value={rule.mode}
                      onChange={(e) => {
                        const mode = e.target.value as 'automatic' | 'manual';
                        if (mode === 'automatic') {
                          void handleAssignmentChange(fn.id, { mode: 'automatic' });
                        } else if (eligibleKeys[0]) {
                          const firstModel = eligibleKeys[0].discoveredModels.find((m) =>
                            m.supportedFunctions.includes(fn.id)
                          );
                          void handleAssignmentChange(fn.id, {
                            mode: 'manual',
                            assignedKeyId: eligibleKeys[0].id,
                            assignedModelId: firstModel?.id || null,
                          });
                        } else if (supportsBuiltinWhisper) {
                          void handleAssignmentChange(fn.id, {
                            mode: 'manual',
                            assignedKeyId: 'builtin-offline-whisper',
                            assignedModelId: 'builtin-whisper-tiny-en',
                          });
                        } else {
                          setFeedback({
                            ok: false,
                            text: `Add and validate a provider with verified "${fn.label}" capability before using Manual assignment.`,
                          });
                        }
                      }}
                      className="bg-[#121621] border border-white/15 rounded px-2 py-1 text-[11px] text-white"
                    >
                      <option value="automatic">Automatic (Best Capable)</option>
                      <option value="manual">Manual Assignment</option>
                    </select>
                  </div>

                  {rule.mode === 'manual' && hasAnyManualChoice ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={rule.assignedKeyId || ''}
                        onChange={(e) => {
                          if (e.target.value === 'builtin-offline-whisper') {
                            void handleAssignmentChange(fn.id, {
                              mode: 'manual',
                              assignedKeyId: 'builtin-offline-whisper',
                              assignedModelId: 'builtin-whisper-tiny-en',
                            });
                            return;
                          }
                          const k = eligibleKeys.find((x) => x.id === e.target.value);
                          const firstModel = k?.discoveredModels.find((m) =>
                            m.supportedFunctions.includes(fn.id)
                          );
                          void handleAssignmentChange(fn.id, {
                            mode: 'manual',
                            assignedKeyId: e.target.value,
                            assignedModelId: firstModel?.id || null,
                          });
                        }}
                        className="bg-[#121621] border border-white/15 rounded px-2 py-1 text-[11px] text-neutral-200"
                      >
                        {eligibleKeys.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.label} ({k.providerName})
                          </option>
                        ))}
                        {supportsBuiltinWhisper && (
                          <option value="builtin-offline-whisper">
                            OpenAI Whisper (Built-In Offline · Free)
                          </option>
                        )}
                      </select>

                      <select
                        value={rule.assignedModelId || ''}
                        onChange={(e) =>
                          void handleAssignmentChange(fn.id, {
                            mode: 'manual',
                            assignedKeyId: rule.assignedKeyId,
                            assignedModelId: e.target.value,
                          })
                        }
                        className="bg-[#121621] border border-white/15 rounded px-2 py-1 text-[11px] text-neutral-200 font-mono"
                      >
                        {eligibleModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <p className="text-[11px] text-neutral-400">
                      {eligibleKeys.length > 0
                        ? `Auto-routing across ${eligibleKeys.length} capability-verified vault key(s) + server .env providers.`
                        : supportsBuiltinWhisper
                        ? 'Using server .env providers — switch to Manual Assignment to pick Built-In Offline OpenAI Whisper.'
                        : 'Using server .env providers & built-in fallback until a capable vault key is added.'}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: GLOBAL AI PROVIDER HEALTH DASHBOARD */}
      {activeSubTab === 'health' && state && (
        <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#0C0F16]">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-neutral-400 bg-white/[0.02]">
                <th className="py-2 px-3">Provider / Key</th>
                <th className="py-2 px-2">Role State</th>
                <th className="py-2 px-2">Diagnostics</th>
                <th className="py-2 px-2">Pricing / Quota</th>
                <th className="py-2 px-2">Models / Functions</th>
                <th className="py-2 px-2 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {state.healthDashboard.map((row) => {
                const st = healthStateBadge(row.state);
                const dg = diagBadge(row.status);
                return (
                  <tr key={row.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 px-3">
                      <div className="font-medium text-white flex items-center gap-1.5">
                        <Activity className="w-3 h-3 text-[#D4A853]" />
                        <span>{row.label}</span>
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        {row.providerName} · {row.source === 'vault' ? 'Encrypted Vault' : row.source === 'env' ? 'Server .env' : 'Local Offline'}
                      </div>
                    </td>
                    <td className="py-2 px-2">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="py-2 px-2">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border ${dg.cls}`}>
                        {dg.label}
                      </span>
                      {row.lastError && (
                        <div className="text-[10px] text-red-300 mt-0.5 truncate max-w-[180px]" title={row.lastError}>
                          {row.lastError}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 text-neutral-300">
                      <div>{PRICING_LABELS[row.pricingTier]}</div>
                      <div className="text-[10px] text-neutral-500">
                        {row.quotaVerified ? 'Quota Verified' : 'Quota Unverifiable'}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-neutral-300">
                      <div>{row.modelCount} model(s)</div>
                      <div className="text-[10px] text-neutral-500 truncate max-w-[180px]">
                        {row.assignedFunctions.map((f) => f.replace(/_/g, ' ')).join(', ')}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-neutral-300">
                      {typeof row.latencyMs === 'number' ? `${row.latencyMs}ms` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Security Architecture Footer */}
      {state?.storageInfo && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8 text-[10px] text-neutral-400">
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            {state.storageInfo.securityNote}
          </span>
          <span className="font-mono text-neutral-500">
            16 Providers + Future OpenAI-Compatible Adapters
          </span>
        </div>
      )}
    </section>
  );
}
