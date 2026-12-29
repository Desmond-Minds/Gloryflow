import { useEffect, useRef, useState } from 'react';
import {
  BookA,
  Check,
  Copy,
  Cpu,
  Download,
  FileText,
  FolderOpen,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { findThemeById } from '../../shared/slideUtils.ts';
import type {
  AIEngineMode,
  AutonomyMode,
  DesktopDisplaySnapshot,
  DictionaryEntry,
  IntelligenceCategory,
  ProjectionSlide,
  ProviderModelOption,
  ServiceState,
  StageTypographySettings,
  UploadedMediaItem,
  VisualTheme,
  VoiceCueRule,
} from '../../shared/types.ts';
import '../desktopBridge.ts';
import { DesktopUpdaterCard } from './DesktopUpdaterCard.tsx';
import { MultiModelRegistryCard } from './MultiModelRegistryCard.tsx';
import { StageDisplaySettingsCard } from './StageDisplaySettingsCard.tsx';
import { ThemeLibraryBrowser } from './ThemeLibraryBrowser.tsx';
import { UniversalAiKeyManagerPanel } from './UniversalAiKeyManagerPanel.tsx';
import { VoiceCueManager } from './VoiceCueManager.tsx';
import { WorkspaceTileBoard, type WorkspaceTileConfig } from './WorkspaceTileBoard.tsx';

interface SettingsViewProps {
  serviceState: ServiceState;
  providers: ProviderModelOption[];
  selectedProviders: Record<IntelligenceCategory, string>;
  themes: VisualTheme[];
  dictionary: DictionaryEntry[];
  voiceCueRules: VoiceCueRule[];
  displaySnapshot: DesktopDisplaySnapshot | null;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onAddDictionaryEntry: (entry: { term: string; pronunciationHint: string; category: DictionaryEntry['category'] }) => Promise<void>;
  onVoiceCueRulesChanged: (rules: VoiceCueRule[]) => void;
  onOpenStageWindow: (displayId?: string | null) => void;
  onCloseStageWindow: () => void;
  onRefreshDisplays: () => void;
  onReloadEnv: () => Promise<{ ok: boolean; loadedFrom?: string | null }>;
  onMediaUpdated?: (payload: {
    visualThemes?: VisualTheme[];
    uploadedMedia?: UploadedMediaItem[];
    serviceState?: ServiceState;
  }) => void;
  onSetUniversalTheme?: (
    themeId: string | null,
    opts?: { manualOverride?: boolean; resumeAuto?: boolean }
  ) => Promise<void>;
  onSwitchToOffline?: () => void;
}

const CATEGORIES: Array<{ key: IntelligenceCategory; label: string }> = [
  { key: 'live_audio', label: 'Live Audio Intelligence' },
  { key: 'transcription', label: 'Speech Recognition / STT' },
  { key: 'scripture_reasoning', label: 'Scripture Reasoning' },
  { key: 'worship_alignment', label: 'Worship Lyric Alignment' },
  { key: 'sermon_intelligence', label: 'Sermon & Announcement AI' },
  { key: 'visual_composition', label: 'Visual Composition' },
];

export function SettingsView({
  serviceState,
  providers,
  selectedProviders,
  themes,
  dictionary,
  voiceCueRules,
  displaySnapshot,
  onUpdateSettings,
  onProjectSlide,
  onAddDictionaryEntry,
  onVoiceCueRulesChanged,
  onOpenStageWindow,
  onCloseStageWindow,
  onRefreshDisplays,
  onReloadEnv,
  onMediaUpdated,
  onSetUniversalTheme,
  onSwitchToOffline,
}: SettingsViewProps) {
  const [term, setTerm] = useState('');
  const [hint, setHint] = useState('');
  const [dictCat, setDictCat] = useState<DictionaryEntry['category']>('church');
  const [moodPrompt, setMoodPrompt] = useState(
    'Calm golden sunrise beams over deep midnight sanctuary stone'
  );
  const [visualModelId, setVisualModelId] = useState<string>(
    selectedProviders.visual_composition || 'auto'
  );
  const [generatingVisual, setGeneratingVisual] = useState(false);
  const [generatingMsgTheme, setGeneratingMsgTheme] = useState(false);
  const [applyVisualToAll, setApplyVisualToAll] = useState(true);
  const [uploadingTheme, setUploadingTheme] = useState(false);
  const [visualStatus, setVisualStatus] = useState<string | null>(null);
  const [visualFailoverNote, setVisualFailoverNote] = useState<string | null>(null);
  const [visualShowOfflineOffer, setVisualShowOfflineOffer] = useState(false);
  const themeUploadRef = useRef<HTMLInputElement | null>(null);
  const [downloadingBundle, setDownloadingBundle] = useState(false);
  const [bundleStatus, setBundleStatus] = useState<string | null>(null);
  const [reloadingEnv, setReloadingEnv] = useState(false);
  const [envStatus, setEnvStatus] = useState<string | null>(null);
  const [envSummary, setEnvSummary] = useState<{
    envFilePath: string;
    envFileExists: boolean;
    isDesktopDataDir: boolean;
    template: string;
    variables: Array<{
      key: string;
      isSecret: boolean;
      configured: boolean;
      currentValue?: string;
    }>;
  } | null>(null);
  const [showEnvTemplate, setShowEnvTemplate] = useState(false);
  const [copiedEnvKey, setCopiedEnvKey] = useState<string | null>(null);
  const [localAiRefreshTick, setLocalAiRefreshTick] = useState(0);

  const isDesktopApp = Boolean(typeof window !== 'undefined' && window.gloryflowDesktop?.isDesktop);

  async function refreshEnvSummary() {
    try {
      const resp = await fetch('/api/settings/env-status');
      if (!resp.ok) return;
      const json = (await resp.json()) as NonNullable<typeof envSummary>;
      setEnvSummary(json);
    } catch {
      // ignore transient status errors
    }
  }

  useEffect(() => {
    void refreshEnvSummary();
  }, []);

  async function handleCopyEnvText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEnvKey(label);
      setTimeout(() => setCopiedEnvKey((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      setEnvStatus('Clipboard copy was blocked by the browser.');
    }
  }

  async function handleOpenEnvFile() {
    if (!window.gloryflowDesktop?.openEnvFile) return;
    setEnvStatus(null);
    const res = await window.gloryflowDesktop.openEnvFile();
    if (res.ok) {
      setEnvStatus(
        res.path
          ? `Opened ${res.path}. Save your changes, then click Reload Config.`
          : 'Opened local .env file. Save your changes, then click Reload Config.'
      );
      void refreshEnvSummary();
    } else {
      setEnvStatus(res.error || 'Could not open .env file.');
    }
  }

  async function handleOpenEnvFolder() {
    if (!window.gloryflowDesktop?.openEnvFolder) return;
    await window.gloryflowDesktop.openEnvFolder();
  }

  async function handleReloadConfigClick() {
    setReloadingEnv(true);
    setEnvStatus(null);
    try {
      const res = await onReloadEnv();
      await refreshEnvSummary();
      setLocalAiRefreshTick((n) => n + 1);
      if (res.ok) {
        setEnvStatus(
          res.loadedFrom
            ? `Config reloaded from ${res.loadedFrom} — provider status updated.`
            : 'Config reloaded — provider status updated.'
        );
      } else {
        setEnvStatus('Unable to reload config right now.');
      }
    } finally {
      setReloadingEnv(false);
    }
  }

  async function handleDownloadBundle() {
    setDownloadingBundle(true);
    setBundleStatus('Packaging 20 offline Bibles, hymnals, and Windows .exe builder…');
    try {
      const resp = await fetch('/api/desktop/download-bundle');
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('zip')) {
        throw new Error('Server did not return a valid ZIP archive.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'GLORYFLOW-AI-Windows-Builder.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBundleStatus(`Downloaded GLORYFLOW-AI-Windows-Builder.zip (${(blob.size / 1024 / 1024).toFixed(1)} MB).`);
    } catch (err) {
      setBundleStatus(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloadingBundle(false);
    }
  }

  async function handleGenerateVisual(e: React.FormEvent) {
    e.preventDefault();
    setGeneratingVisual(true);
    setVisualStatus(null);
    setVisualFailoverNote(null);
    setVisualShowOfflineOffer(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55_000);
    try {
      const resp = await fetch('/api/ai/generate-visual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          moodPrompt,
          stage: serviceState.currentStage,
          modelId: visualModelId,
          saveAsTheme: true,
          applyToAll: applyVisualToAll,
        }),
      });
      const data = (await resp.json()) as {
        svg?: string;
        providerUsed?: string;
        failoverNote?: string;
        allOnlineFailed?: boolean;
        visualThemes?: VisualTheme[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setVisualStatus(data.error || 'Visual composition failed');
        if (data.allOnlineFailed && onSwitchToOffline) setVisualShowOfflineOffer(true);
      } else {
        if (data.failoverNote) setVisualFailoverNote(data.failoverNote);
        if (data.visualThemes || data.serviceState) {
          onMediaUpdated?.({
            visualThemes: data.visualThemes,
            serviceState: data.serviceState,
          });
        }
        if (data.serviceState && !onMediaUpdated) {
          await onProjectSlide(data.serviceState.previewSlide, 'preview');
        }
        const dest = applyVisualToAll ? 'and applied to all slides.' : 'and sent to Preview Stage.';
        setVisualStatus(
          data.providerUsed
            ? `Backdrop created (${data.providerUsed}) ${dest}`
            : `Custom AI visual backdrop created ${dest}`
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setVisualStatus('Visual composition timed out. Try another model or upload an image from PC.');
      } else {
        setVisualStatus(err instanceof Error ? err.message : 'Failed to generate visual');
      }
    } finally {
      clearTimeout(timer);
      setGeneratingVisual(false);
    }
  }

  async function handleGenerateThemeFromMessage() {
    if (generatingMsgTheme || generatingVisual) return;
    setGeneratingMsgTheme(true);
    setVisualStatus(null);
    setVisualFailoverNote(null);
    setVisualShowOfflineOffer(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const resp = await fetch('/api/themes/generate-from-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          modelId: visualModelId,
          applyToAll: true,
        }),
      });
      const data = (await resp.json()) as {
        theme?: VisualTheme;
        providerUsed?: string;
        failoverNote?: string;
        allOnlineFailed?: boolean;
        visualThemes?: VisualTheme[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setVisualStatus(data.error || 'Could not generate theme from message.');
        if (data.allOnlineFailed && onSwitchToOffline) setVisualShowOfflineOffer(true);
        return;
      }
      if (data.failoverNote) setVisualFailoverNote(data.failoverNote);
      onMediaUpdated?.({
        visualThemes: data.visualThemes,
        serviceState: data.serviceState,
      });
      const label = data.theme?.name ? `"${data.theme.name}"` : 'New theme';
      setVisualStatus(
        data.providerUsed
          ? `Theme ${label} generated (${data.providerUsed}) and applied to all slides.`
          : `Theme ${label} generated and applied to all slides.`
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setVisualStatus('Theme generation timed out. Try again or pick an existing theme.');
      } else {
        setVisualStatus(err instanceof Error ? err.message : 'Could not generate theme from message.');
      }
    } finally {
      clearTimeout(timer);
      setGeneratingMsgTheme(false);
    }
  }

  async function handleUploadThemeFromPc(file: File) {
    setUploadingTheme(true);
    setVisualStatus(null);
    setVisualFailoverNote(null);
    setVisualShowOfflineOffer(false);
    try {
      const params = new URLSearchParams({
        category: 'background',
        addAsTheme: '1',
        filename: file.name,
      });
      const resp = await fetch(`/api/media/upload?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const json = (await resp.json()) as {
        theme?: VisualTheme | null;
        visualThemes?: VisualTheme[];
        uploadedMedia?: UploadedMediaItem[];
        serviceState?: ServiceState;
        error?: string;
      };
      if (!resp.ok) {
        setVisualStatus(
          json.error || 'Upload failed. Use PNG, JPG, WebP, GIF (up to 15 MB), or MP4/WebM (up to 45 MB).'
        );
        return;
      }
      onMediaUpdated?.({
        visualThemes: json.visualThemes,
        uploadedMedia: json.uploadedMedia,
        serviceState: json.serviceState,
      });
      if (json.theme) {
        setVisualStatus(`Uploaded "${json.theme.name}" and added to themes.`);
      }
    } catch (err) {
      setVisualStatus(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingTheme(false);
    }
  }

  async function handleDeleteCustomTheme(id: string) {
    try {
      const resp = await fetch(`/api/themes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const json = (await resp.json()) as {
        visualThemes?: VisualTheme[];
        uploadedMedia?: UploadedMediaItem[];
        serviceState?: ServiceState;
      };
      if (resp.ok) {
        onMediaUpdated?.({
          visualThemes: json.visualThemes,
          uploadedMedia: json.uploadedMedia,
          serviceState: json.serviceState,
        });
      }
    } catch {
      // ignore
    }
  }

  const settingsTiles: WorkspaceTileConfig[] = [
    {
      id: 'desktop-updater',
      title: 'Desktop Auto-Updater',
      icon: <Download className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'lg:col-span-12',
      bodyClassName: 'p-3',
      content: <DesktopUpdaterCard />,
    },
    {
      id: 'ai-key-manager',
      title: 'Universal AI Providers & Encrypted API Key Manager',
      icon: <Cpu className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'lg:col-span-12',
      bodyClassName: 'p-3',
      content: (
        <UniversalAiKeyManagerPanel
          onKeysChanged={() => {
            void onReloadEnv();
            void refreshEnvSummary();
          }}
        />
      ),
    },
    {
      id: 'provider-registry',
      title: 'Cloud-First AI Provider Registry & Operating Modes',
      icon: <Cpu className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: 'Modular Multi-Provider Routing',
      className: 'lg:col-span-7',
      bodyClassName: 'p-5 space-y-4',
      content: (
        <>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">
                AI Engine Operating Mode
              </label>
              <select
                value={serviceState.engineMode}
                onChange={(e) =>
                  onUpdateSettings({ engineMode: e.target.value as AIEngineMode })
                }
                className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white"
              >
                <option value="cloud_priority">Cloud Priority (Gemini Live + Cloud Reasoning)</option>
                <option value="maximum_accuracy">Maximum Accuracy (Cross-Verification)</option>
                <option value="balanced">Balanced (Latency & API Optimization)</option>
                <option value="economy">Economy (Flash Lite + Local Alignment)</option>
                <option value="offline">Offline Fallback (Local Phonetic & Verified DBs)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">
                Autonomy & Projection Policy
              </label>
              <select
                value={serviceState.autonomyMode}
                onChange={(e) =>
                  onUpdateSettings({ autonomyMode: e.target.value as AutonomyMode })
                }
                className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white"
              >
                <option value="assisted">Assisted Mode (Suggest First — Click Go Live)</option>
                <option value="autonomous">Automatic Mode (Auto-Project Verified Cues Live)</option>
                <option value="manual">Manual Control (Prepare Preview Only)</option>
              </select>
            </div>
          </div>

          {(() => {
            const providerKeyGuides = [
              {
                label: 'Google AI (Gemini)',
                envVar: 'GEMINI_API_KEY',
                url: 'https://aistudio.google.com/apikey',
                configured: providers.some((p) => p.provider === 'Google AI' && p.configured),
                note: 'Primary cloud reasoning, live audio & backdrop composer',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Cloudflare Workers AI (Token)',
                envVar: 'CLOUDFLARE_API_TOKEN',
                url: 'https://dash.cloudflare.com/profile/api-tokens',
                configured: providers.some((p) => /cloudflare/i.test(p.provider) && p.configured),
                note: 'Free-tier Whisper Large-v3-Turbo STT & Workers AI models',
                actionLabel: 'Get Token →',
              },
              {
                label: 'Cloudflare Account ID',
                envVar: 'CLOUDFLARE_ACCOUNT_ID',
                url: 'https://dash.cloudflare.com/',
                configured: Boolean(
                  envSummary?.variables.find((v) => v.key === 'CLOUDFLARE_ACCOUNT_ID')?.configured
                ),
                note: 'Required alongside CLOUDFLARE_API_TOKEN (Dashboard sidebar)',
                actionLabel: 'Get ID →',
              },
              {
                label: 'Groq (Ultra-Fast Whisper & Llama)',
                envVar: 'GROQ_API_KEY',
                url: 'https://console.groq.com/keys',
                configured: providers.some((p) => /groq/i.test(p.provider) && p.configured),
                note: 'Sub-second free-tier Whisper STT & fast sermon analysis',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Mistral AI (Voxtral & Mistral)',
                envVar: 'MISTRAL_API_KEY',
                url: 'https://console.mistral.ai/api-keys/',
                configured: providers.some((p) => /mistral/i.test(p.provider) && p.configured),
                note: 'Voxtral speech-to-text & Mistral reasoning models',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Hugging Face (FLUX.1 & Whisper)',
                envVar: 'HUGGINGFACE_API_KEY',
                url: 'https://huggingface.co/settings/tokens',
                configured: providers.some(
                  (p) => p.provider === 'Hugging Face (Open Source)' && p.configured
                ),
                note: 'Open-source image generation, Whisper STT & Qwen2.5',
                actionLabel: 'Get Key →',
              },
              {
                label: 'OpenAI',
                envVar: 'OPENAI_API_KEY',
                url: 'https://platform.openai.com/api-keys',
                configured: providers.some((p) => p.provider === 'OpenAI' && p.configured),
                note: 'OpenAI Whisper, GPT-4o mini & image generation',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Deepgram',
                envVar: 'DEEPGRAM_API_KEY',
                url: 'https://console.deepgram.com/',
                configured: providers.some((p) => p.provider === 'Deepgram' && p.configured),
                note: 'Nova-3 live streaming speech-to-text',
                actionLabel: 'Get Key →',
              },
              {
                label: 'AssemblyAI',
                envVar: 'ASSEMBLYAI_API_KEY',
                url: 'https://www.assemblyai.com/app/api-keys',
                configured: providers.some((p) => p.provider === 'AssemblyAI' && p.configured),
                note: 'Universal streaming speech-to-text',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Azure AI Speech (Key)',
                envVar: 'AZURE_SPEECH_KEY',
                url: 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices',
                configured: providers.some((p) => p.provider === 'Azure AI Speech' && p.configured),
                note: 'Multilingual church speech profile (pair with Region)',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Azure Speech Region',
                envVar: 'AZURE_SPEECH_REGION',
                url: 'https://learn.microsoft.com/en-us/azure/ai-services/speech-service/regions',
                configured: Boolean(
                  envSummary?.variables.find((v) => v.key === 'AZURE_SPEECH_REGION')?.configured
                ),
                note: 'Region code for Azure Speech (e.g. eastus, westeurope)',
                actionLabel: 'Regions →',
              },
              {
                label: 'Anthropic (Claude)',
                envVar: 'ANTHROPIC_API_KEY',
                url: 'https://console.anthropic.com/settings/keys',
                configured: providers.some((p) => /anthropic/i.test(p.provider) && p.configured),
                note: 'Claude models for scripture & sermon intelligence',
                actionLabel: 'Get Key →',
              },
              {
                label: 'OpenRouter (Multi-Model Gateway)',
                envVar: 'OPENROUTER_API_KEY',
                url: 'https://openrouter.ai/keys',
                configured: providers.some((p) => /openrouter/i.test(p.provider) && p.configured),
                note: 'Access 100+ cloud models with one unified key',
                actionLabel: 'Get Key →',
              },
              {
                label: 'DeepSeek',
                envVar: 'DEEPSEEK_API_KEY',
                url: 'https://platform.deepseek.com/api_keys',
                configured: providers.some((p) => /deepseek/i.test(p.provider) && p.configured),
                note: 'Cost-efficient DeepSeek reasoning & summarization',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Together AI',
                envVar: 'TOGETHER_API_KEY',
                url: 'https://api.together.xyz/settings/api-keys',
                configured: providers.some((p) => /together/i.test(p.provider) && p.configured),
                note: 'Fast open-weights Llama & Mixtral cloud hosting',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Fireworks AI',
                envVar: 'FIREWORKS_API_KEY',
                url: 'https://fireworks.ai/account/api-keys',
                configured: providers.some((p) => /fireworks/i.test(p.provider) && p.configured),
                note: 'Low-latency serverless inference & audio models',
                actionLabel: 'Get Key →',
              },
              {
                label: 'xAI (Grok)',
                envVar: 'XAI_API_KEY',
                url: 'https://console.x.ai/',
                configured: providers.some((p) => /\bxai\b/i.test(p.provider) && p.configured),
                note: 'Grok cloud reasoning models',
                actionLabel: 'Get Key →',
              },
              {
                label: 'Perplexity',
                envVar: 'PERPLEXITY_API_KEY',
                url: 'https://www.perplexity.ai/settings/api',
                configured: providers.some((p) => /perplexity/i.test(p.provider) && p.configured),
                note: 'Sonar search-grounded assistant models',
                actionLabel: 'Get Key →',
              },
            ];

            return (
              <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-3.5 text-xs text-neutral-300 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[#D4A853]">
                    Cloud AI API Keys &amp; Direct Provider Links
                  </p>
                  <span className="text-[11px] text-neutral-400">
                    {isDesktopApp ? 'Desktop .env: ' : 'Local .env: '}
                    <span className="font-mono text-neutral-200">
                      {envSummary?.envFilePath || '%AppData%\\gloryflow-ai\\.env'}
                    </span>
                    {envSummary && (
                      <span className={`ml-1.5 ${envSummary.envFileExists ? 'text-emerald-400' : 'text-neutral-500'}`}>
                        ({envSummary.envFileExists ? 'Found' : 'Not created yet'})
                      </span>
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-400 leading-relaxed">
                  Offline Bibles, 9,572 hymns &amp; SS&amp;S, Bible quote detection, and your uploaded offline models work immediately with zero keys. To add cloud API keys securely: in <span className="text-neutral-200">web preview</span>, paste them into <span className="text-neutral-200">Settings → Secrets</span>; in the <span className="text-neutral-200">Windows desktop app</span>, click <span className="text-neutral-200">Open .env in Notepad</span>, paste each key after <span className="font-mono text-neutral-200">=</span>, save, and click <span className="text-neutral-200">Reload Config</span> (no restart needed).
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {isDesktopApp && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenEnvFile}
                        className="px-2.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Open .env in Notepad
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenEnvFolder}
                        className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-200 text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Open Folder
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={reloadingEnv}
                    onClick={handleReloadConfigClick}
                    className="px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${reloadingEnv ? 'animate-spin' : ''}`} />
                    {reloadingEnv ? 'Reloading…' : 'Reload Config'}
                  </button>
                  {envSummary?.template && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyEnvText(envSummary.template, 'TEMPLATE')}
                        className="px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {copiedEnvKey === 'TEMPLATE' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedEnvKey === 'TEMPLATE' ? 'Copied Template' : 'Copy .env Template'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowEnvTemplate((v) => !v)}
                        className="px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[11px] font-medium whitespace-nowrap"
                      >
                        {showEnvTemplate ? 'Hide .env Template' : 'View .env Template'}
                      </button>
                    </>
                  )}
                </div>
                {showEnvTemplate && envSummary?.template && (
                  <div className="bg-[#12151D] border border-white/10 rounded p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-neutral-400">
                        Placeholder-only template (live secret values are never displayed here)
                      </span>
                    </div>
                    <pre className="text-[10px] font-mono text-neutral-300 whitespace-pre-wrap leading-relaxed select-all">
                      {envSummary.template}
                    </pre>
                  </div>
                )}
                <p className="text-[10px] text-neutral-500">
                  For security, secret API keys are kept strictly server-side in environment variables (<span className="font-mono text-neutral-300">Settings → Secrets</span> or local <span className="font-mono text-neutral-300">.env</span>) and never entered or exposed in browser fields.
                </p>
                {envStatus && <p className="text-[11px] text-emerald-400">{envStatus}</p>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {providerKeyGuides.map((g) => {
                    const isEnvVar = /^[A-Z0-9_]+$/.test(g.envVar);
                    const statusEntry = isEnvVar
                      ? envSummary?.variables.find((v) => v.key === g.envVar)
                      : undefined;
                    const isConfigured = statusEntry ? statusEntry.configured : g.configured;
                    return (
                      <div
                        key={g.label}
                        className="bg-[#12151D] border border-white/10 rounded px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-white truncate">
                            {g.label}{' '}
                            <span
                              className={`text-[10px] font-normal ${
                                isConfigured ? 'text-emerald-400' : 'text-neutral-500'
                              }`}
                            >
                              ({isEnvVar ? (isConfigured ? 'Configured' : 'Not set') : g.envVar})
                            </span>
                          </p>
                          <p className="text-[10px] text-neutral-400 truncate">{g.note}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isEnvVar && (
                            <button
                              type="button"
                              onClick={() => void handleCopyEnvText(`${g.envVar}=`, g.envVar)}
                              title={`Copy ${g.envVar}=`}
                              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-[10px] inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              {copiedEnvKey === g.envVar ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedEnvKey === g.envVar ? 'Copied' : g.envVar}
                            </button>
                          )}
                          <a
                            href={g.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded bg-[#D4A853]/15 hover:bg-[#D4A853]/25 border border-[#D4A853]/40 text-[#D4A853] text-[11px] font-semibold whitespace-nowrap"
                          >
                            {g.actionLabel}
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {envSummary && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[10px] text-neutral-400 border-t border-white/5">
                    {envSummary.variables
                      .filter((v) => !v.isSecret)
                      .map((v) => (
                        <span key={v.key} className="font-mono">
                          <span className="text-neutral-300">{v.key}</span>=
                          <span className={v.currentValue ? 'text-emerald-400' : 'text-neutral-500'}>
                            {v.currentValue || '(default)'}
                          </span>
                        </span>
                      ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Per-Category Provider Selector */}
          <div className="divide-y divide-white/8 pt-2">
            {CATEGORIES.map((cat) => {
              const compatible = providers.filter((p) => p.categories.includes(cat.key));
              const onlineOpts = compatible.filter((opt) => opt.requiresOnline);
              const offlineOpts = compatible.filter((opt) => !opt.requiresOnline);
              return (
                <div
                  key={cat.key}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <span className="text-xs font-medium text-neutral-200">{cat.label}</span>
                  <select
                    value={selectedProviders[cat.key]}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (cat.key === 'live_audio' || cat.key === 'transcription') {
                        void onUpdateSettings({
                          selectedProviders: { live_audio: next, transcription: next },
                        });
                      } else {
                        void onUpdateSettings({
                          selectedProviders: { [cat.key]: next },
                        });
                      }
                    }}
                    className="sm:w-72 bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
                  >
                    {serviceState.engineMode !== 'offline' &&
                      (cat.key === 'live_audio' ||
                        cat.key === 'transcription' ||
                        cat.key === 'sermon_intelligence' ||
                        cat.key === 'visual_composition') && (
                        <option value="auto">Auto Online Failover</option>
                      )}
                    {onlineOpts.length > 0 && (
                      <optgroup label="Cloud Models">
                        {onlineOpts.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.provider} · {opt.modelId}
                            {!opt.configured ? ' (Key not set)' : ''}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {offlineOpts.length > 0 && (
                      <optgroup label="Built-In Offline Models (Free · Local)">
                        {offlineOpts.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label || `${opt.provider} · ${opt.modelId}`}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              );
            })}
          </div>

          {/* Faithful Quotation Timing Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/8">
            <label className="flex items-center justify-between gap-2 text-xs text-neutral-200 cursor-pointer">
              <span>Auto-project verbatim quotes (Sermon Mode only)</span>
              <input
                type="checkbox"
                checked={serviceState.autoProjectVerbatimQuotes}
                onChange={(e) =>
                  onUpdateSettings({ autoProjectVerbatimQuotes: e.target.checked })
                }
                className="accent-[#D4A853]"
              />
            </label>
            <div className="flex items-center justify-between gap-2 text-xs text-neutral-200">
              <span>Min quote display (sec)</span>
              <input
                type="number"
                min={5}
                max={60}
                value={serviceState.minimumQuoteDurationSec}
                onChange={(e) =>
                  onUpdateSettings({ minimumQuoteDurationSec: Number(e.target.value) })
                }
                className="w-20 bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-xs font-mono-tabular text-white"
              />
            </div>
          </div>
        </>
      ),
    },
    {
      id: 'multi-model-registry',
      title: 'Multi-Model Registry & Failover Supervisor',
      icon: <Cpu className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'lg:col-span-7',
      bodyClassName: 'p-3',
      content: (
        <MultiModelRegistryCard
          serviceState={serviceState}
          onUpdateSettings={onUpdateSettings}
        />
      ),
    },
    {
      id: 'stage-display',
      title: 'Stage Output Display & Typography',
      icon: <Monitor className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'lg:col-span-7',
      bodyClassName: 'p-3',
      content: (
        <StageDisplaySettingsCard
          typography={serviceState.stageTypography}
          isDesktopApp={isDesktopApp}
          displaySnapshot={displaySnapshot}
          onUpdateTypography={(patch: Partial<StageTypographySettings>) =>
            onUpdateSettings({ stageTypography: patch })
          }
          onOpenStageWindow={onOpenStageWindow}
          onCloseStageWindow={onCloseStageWindow}
          onRefreshDisplays={onRefreshDisplays}
        />
      ),
    },
    {
      id: 'voice-cue-manager',
      title: 'Customizable Voice Cue Words & Automatic Functions',
      icon: <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'lg:col-span-7',
      bodyClassName: 'p-3',
      content: (
        <VoiceCueManager
          rules={voiceCueRules}
          autoStepNavInAssisted={Boolean(serviceState.autoStepNavInAssisted)}
          onToggleAutoStepAssisted={(enabled) =>
            onUpdateSettings({ autoStepNavInAssisted: enabled })
          }
          onRulesChanged={onVoiceCueRulesChanged}
        />
      ),
    },
    {
      id: 'visual-theme-studio',
      title: 'Stage Visual Themes & AI Backdrop Composer',
      icon: <Palette className="w-3.5 h-3.5 text-[#D4A853]" />,
      className: 'lg:col-span-12',
      bodyClassName: 'p-5 space-y-4',
      headerActions: (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={themeUploadRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handleUploadThemeFromPc(f);
            }}
          />
          <button
            type="button"
            disabled={uploadingTheme}
            onClick={() => themeUploadRef.current?.click()}
            className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Upload className="w-3 h-3 text-[#D4A853]" />
            {uploadingTheme ? 'Uploading…' : 'Upload Image / GIF / Video'}
          </button>
          <button
            type="button"
            onClick={() => onOpenStageWindow()}
            className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1.5"
          >
            <Monitor className="w-3 h-3" />
            Launch Fullscreen Stage
          </button>
        </div>
      ),
      content: (
        <>

          {/* Universal Sermon Theme Controls */}
          {(() => {
            const activeUniversal = serviceState.universalThemeId
              ? findThemeById(serviceState.universalThemeId, themes) || null
              : null;
            return (
              <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={generatingMsgTheme || generatingVisual}
                      onClick={() => void handleGenerateThemeFromMessage()}
                      className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {generatingMsgTheme ? 'Generating from Message…' : 'Generate Theme from Message'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ autoThemeEnabled: !serviceState.autoThemeEnabled })
                      }
                      className={`px-2.5 py-1.5 rounded text-xs font-semibold border whitespace-nowrap ${
                        serviceState.autoThemeEnabled
                          ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#12151D] border-white/15 text-neutral-300 hover:text-white'
                      }`}
                    >
                      Auto-Theme: {serviceState.autoThemeEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  {activeUniversal && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="px-1.5 py-0.5 rounded bg-[#D4A853]/15 border border-[#D4A853]/40 text-[#D4A853] font-semibold">
                        Active: {activeUniversal.name} ({activeUniversal.tone === 'light' ? 'Light' : 'Dark'})
                      </span>
                      {serviceState.universalThemeManualOverride && onSetUniversalTheme && (
                        <button
                          type="button"
                          onClick={() => void onSetUniversalTheme(null, { resumeAuto: true })}
                          className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 font-medium whitespace-nowrap"
                        >
                          Resume Auto-Theme
                        </button>
                      )}
                      {onSetUniversalTheme && (
                        <button
                          type="button"
                          onClick={() => void onSetUniversalTheme(null)}
                          className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/10 text-neutral-200 inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset to Default
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {serviceState.lastAutoThemePrompt && (
                  <p className="text-[11px] text-neutral-400 truncate" title={serviceState.lastAutoThemePrompt}>
                    Prompt from message: “{serviceState.lastAutoThemePrompt}”
                  </p>
                )}
              </div>
            );
          })()}

          <ThemeLibraryBrowser
            themes={themes}
            activeUniversalThemeId={serviceState.universalThemeId ?? null}
            selectedPreviewThemeId={serviceState.previewSlide?.themeId ?? serviceState.liveSlide.themeId}
            motionSpeed={serviceState.backgroundMotionSpeed ?? 1}
            motionPaused={Boolean(serviceState.backgroundMotionPaused)}
            onSetUniversalTheme={(themeId) => {
              if (onSetUniversalTheme) {
                void onSetUniversalTheme(themeId, themeId ? { manualOverride: true } : undefined);
              } else if (themeId) {
                void onProjectSlide(
                  { ...serviceState.liveSlide, themeId, customSvgBackdrop: undefined },
                  'live'
                );
              }
            }}
            onUpdateMotion={(patch) => void onUpdateSettings(patch)}
            onUploadFile={handleUploadThemeFromPc}
            uploading={uploadingTheme}
            onDeleteCustomTheme={(t) => void handleDeleteCustomTheme(t.id)}
            compact
          />

          <form onSubmit={handleGenerateVisual} className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/8">
            <input
              type="text"
              value={moodPrompt}
              onChange={(e) => setMoodPrompt(e.target.value)}
              placeholder="Describe stage visual mood…"
              className="flex-1 min-w-[200px] bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
            <select
              aria-label="Backdrop Model"
              value={visualModelId}
              onChange={(e) => setVisualModelId(e.target.value)}
              className="bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-neutral-200 max-w-[220px]"
            >
              <option value="auto">Auto Online Failover</option>
              {providers
                .filter((p) => p.categories.includes('visual_composition'))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.requiresOnline && !p.configured ? ' (Key not set)' : ''}
                  </option>
                ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={applyVisualToAll}
                onChange={(e) => setApplyVisualToAll(e.target.checked)}
                className="accent-[#D4A853]"
              />
              Apply to all slides
            </label>
            <button
              type="submit"
              disabled={generatingVisual || generatingMsgTheme}
              className="px-3.5 py-1.5 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {generatingVisual ? 'Composing…' : 'Compose Backdrop'}
            </button>
          </form>
          {visualFailoverNote && <p className="text-xs text-amber-300">{visualFailoverNote}</p>}
          {visualStatus && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#D4A853]">
              <span>{visualStatus}</span>
              {visualShowOfflineOffer && onSwitchToOffline && (
                <button
                  type="button"
                  onClick={() => {
                    setVisualShowOfflineOffer(false);
                    setVisualStatus(null);
                    setVisualModelId('local-offline-svg');
                    onSwitchToOffline();
                  }}
                  className="px-2.5 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-[11px] font-semibold"
                >
                  Switch to Offline Mode
                </button>
              )}
            </div>
          )}
        </>
      ),
    },
    {
      id: 'church-dictionary',
      title: 'Church Vocabulary & Pronunciation Dictionary',
      icon: <BookA className="w-3.5 h-3.5 text-[#D4A853]" />,
      subtitle: `${dictionary.length} terms`,
      className: 'lg:col-span-5',
      bodyClassName: 'p-5 space-y-4',
      content: (
        <>
          <p className="text-xs text-neutral-400">
            Improves recognition of Nigerian/African names, biblical terms, local languages (Yoruba, Hausa, Igbo, Pidgin), and church-specific expressions.
          </p>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!term.trim()) return;
              await onAddDictionaryEntry({
                term: term.trim(),
                pronunciationHint: hint.trim() || term.trim(),
                category: dictCat,
              });
              setTerm('');
              setHint('');
            }}
            className="space-y-2"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Term (e.g. Chukwuemeka)"
                className="bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={dictCat}
                onChange={(e) => setDictCat(e.target.value as DictionaryEntry['category'])}
                className="bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
              >
                <option value="pastor">Pastor / Speaker</option>
                <option value="biblical">Biblical Name</option>
                <option value="local_language">Local Language</option>
                <option value="song_phrase">Song Phrase</option>
                <option value="church">Church Term</option>
              </select>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="Pronunciation / Context Hint"
                className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </form>

          <div className="divide-y divide-white/8 max-h-[360px] overflow-y-auto pr-1">
            {dictionary.map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-white">{entry.term}</span>
                  <p className="text-[11px] text-neutral-400">{entry.pronunciationHint}</p>
                </div>
                <span className="text-[11px] text-neutral-500">{entry.category.replace('_', ' ')}</span>
              </div>
            ))}
          </div>
        </>
      ),
    },
    {
      id: 'church-identity',
      title: 'Church Identity',
      className: 'lg:col-span-5',
      bodyClassName: 'p-5 space-y-2',
      content: (
        <div className="grid grid-cols-1 gap-2">
          <input
            type="text"
            defaultValue={serviceState.churchName}
            onBlur={(e) => onUpdateSettings({ churchName: e.target.value })}
            placeholder="Church Name"
            className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            defaultValue={serviceState.serviceTitle}
            onBlur={(e) => onUpdateSettings({ serviceTitle: e.target.value })}
            placeholder="Service Title"
            className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
          />
        </div>
      ),
    },
    {
      id: 'windows-builder',
      title: 'Standalone Windows Desktop (.exe) Builder',
      icon: <Download className="w-3.5 h-3.5 text-[#D4A853]" />,
      accentBorderClass: 'border-[#D4A853]/30',
      className: 'lg:col-span-5',
      bodyClassName: 'p-5 space-y-2.5',
      content: (
        <>
          <p className="text-[11px] text-neutral-400 leading-relaxed">
            Includes the full GLORYFLOW AI broadcast workspace, complete 66-book offline Bibles, offline hymnal library, cloud AI transcription &amp; failover engines, and <span className="text-neutral-200">desktop/build-windows-exe.ps1</span>. Lightweight offline models can be uploaded and assigned manually anytime inside Settings.
          </p>
          <button
            type="button"
            disabled={downloadingBundle}
            onClick={handleDownloadBundle}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            {downloadingBundle ? 'Preparing Bundle…' : 'Download Windows Builder (.zip)'}
          </button>
          {bundleStatus && <p className="text-[11px] text-[#D4A853]">{bundleStatus}</p>}
        </>
      ),
    },
  ];

  return (
    <WorkspaceTileBoard
      boardId="settings-main"
      tiles={settingsTiles}
      gridClassName="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
      boardLabel="Settings"
    />
  );
}
