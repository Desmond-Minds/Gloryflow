import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Eye,
  Music,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildChronologicalHymnCues,
  buildChronologicalHymnSlide,
  findHymnCueIndexForSlide,
} from '../../shared/slideUtils.ts';
import type { ProjectionSlide, SongRecord, SongSection } from '../../shared/types.ts';

interface PreviewSongHymnDeckProps {
  songs: SongRecord[];
  totalSongCount: number;
  hymnalEditions: Array<{ name: string; count: number }>;
  liveSlide: ProjectionSlide;
  liveSyncedSong: SongRecord | null;
  buildSongSlide: (song: SongRecord, sectionIdx: number) => ProjectionSlide;
  onProjectSlide: (slide?: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onCreateSong?: (song: SongRecord) => Promise<void>;
  embeddedInTile?: boolean;
}

interface DraftSectionBlock {
  id: string;
  type: SongSection['type'];
  label: string;
  text: string;
}

const MUSIC_LANGUAGES = [
  'English',
  'Yoruba',
  'Igbo',
  'Hausa',
  'Nigerian Pidgin',
  'French',
  'Swahili',
  'Twi',
  'Spanish',
  'Portuguese',
  'Bilingual / Multilingual',
  'Custom',
];

const SECTION_TYPE_OPTIONS: Array<{ value: SongSection['type']; label: string }> = [
  { value: 'verse', label: 'Verse' },
  { value: 'chorus', label: 'Chorus' },
  { value: 'pre_chorus', label: 'Pre-Chorus' },
  { value: 'bridge', label: 'Bridge' },
  { value: 'refrain', label: 'Refrain' },
  { value: 'stanza', label: 'Stanza' },
  { value: 'tag', label: 'Tag / Outro' },
];

const HEADER_REGEX =
  /^[\[\(\s*#-]*(verse|stanza|chorus|pre[-\s]?chorus|bridge|refrain|tag|outro|intro|vamp|hook|coda|v|c|b|s)(?:\s*(\d+))?[\]\)\s*:-]*$/i;

function classifyHeader(rawType: string, num?: string): { type: SongSection['type']; label: string } {
  const t = rawType.toLowerCase().replace(/[\s-]+/g, '');
  if (t === 'chorus' || t === 'c' || t === 'hook') {
    return { type: 'chorus', label: num ? `Chorus ${num}` : 'Chorus' };
  }
  if (t === 'prechorus') {
    return { type: 'pre_chorus', label: num ? `Pre-Chorus ${num}` : 'Pre-Chorus' };
  }
  if (t === 'bridge' || t === 'b') {
    return { type: 'bridge', label: num ? `Bridge ${num}` : 'Bridge' };
  }
  if (t === 'refrain') {
    return { type: 'refrain', label: num ? `Refrain ${num}` : 'Refrain' };
  }
  if (t === 'stanza' || t === 's') {
    return { type: 'stanza', label: num ? `Stanza ${num}` : 'Stanza 1' };
  }
  if (t === 'tag' || t === 'outro' || t === 'vamp' || t === 'coda') {
    const pretty = t === 'outro' ? 'Outro' : t === 'vamp' ? 'Vamp' : 'Tag';
    return { type: 'tag', label: num ? `${pretty} ${num}` : pretty };
  }
  return { type: 'verse', label: num ? `Verse ${num}` : 'Verse 1' };
}

/**
 * Parses pasted lyrics (with or without section headers like [Verse 1], Chorus:, Stanza 2, Bridge)
 * into cleanly arranged music sections ready for 1-click Live projection.
 */
function parseRawSongToBlocks(raw: string, isHymn = false): DraftSectionBlock[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const blocks: DraftSectionBlock[] = [];
  let current: { type: SongSection['type']; label: string; lines: string[] } | null = null;
  let autoVerseCount = 0;

  const pushCurrent = () => {
    if (!current) return;
    const cleanLines = current.lines.map((l) => l.trim()).filter(Boolean);
    if (cleanLines.length > 0) {
      blocks.push({
        id: `sec-${Date.now()}-${blocks.length}-${Math.random().toString(36).slice(2, 6)}`,
        type: current.type,
        label: current.label,
        text: cleanLines.join('\n'),
      });
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      // Blank line splits unlabeled paragraphs into separate stanzas/verses
      pushCurrent();
      continue;
    }

    const headerMatch = line.match(HEADER_REGEX);
    if (headerMatch) {
      pushCurrent();
      const { type, label } = classifyHeader(headerMatch[1], headerMatch[2]);
      current = { type, label, lines: [] };
      continue;
    }

    // Inline header like "Chorus: You are here moving in our midst"
    const inlineMatch = line.match(
      /^(verse\s*\d*|stanza\s*\d*|chorus|pre[-\s]?chorus|bridge|refrain|tag|outro)\s*:\s*(.+)$/i
    );
    if (inlineMatch) {
      pushCurrent();
      const parts = inlineMatch[1].trim().split(/\s+/);
      const { type, label } = classifyHeader(parts[0], parts[1]);
      current = { type, label, lines: [inlineMatch[2].trim()] };
      continue;
    }

    if (!current) {
      autoVerseCount += 1;
      current = {
        type: isHymn ? 'stanza' : 'verse',
        label: isHymn ? `Stanza ${autoVerseCount}` : `Verse ${autoVerseCount}`,
        lines: [line],
      };
    } else {
      current.lines.push(line);
    }
  }
  pushCurrent();

  // Deduplicate identical auto-labels like two "Verse 1" headers
  const labelCounts = new Map<string, number>();
  return blocks.map((b) => {
    const count = (labelCounts.get(b.label) || 0) + 1;
    labelCounts.set(b.label, count);
    if (count > 1 && !/\d+$/.test(b.label)) {
      return { ...b, label: `${b.label} ${count}` };
    }
    return b;
  });
}

function getSectionAccent(type: SongSection['type']): string {
  switch (type) {
    case 'chorus':
    case 'refrain':
      return 'text-emerald-300';
    case 'bridge':
      return 'text-sky-300';
    case 'pre_chorus':
      return 'text-amber-300';
    case 'tag':
      return 'text-purple-300';
    default:
      return 'text-[#D4A853]';
  }
}

export function PreviewSongHymnDeck({
  songs,
  totalSongCount,
  hymnalEditions,
  liveSlide,
  liveSyncedSong,
  buildSongSlide,
  onProjectSlide,
  onCreateSong,
  embeddedInTile = false,
}: PreviewSongHymnDeckProps) {
  const [deckMode, setDeckMode] = useState<'select' | 'paste'>('select');
  const [query, setQuery] = useState('');
  const [hymnNumberQuery, setHymnNumberQuery] = useState('');
  const [editionFilter, setEditionFilter] = useState('all');
  const [searchResults, setSearchResults] = useState<SongRecord[]>(songs);
  const [selectedSong, setSelectedSong] = useState<SongRecord | null>(liveSyncedSong || songs[0] || null);
  const [lastClickedSectionId, setLastClickedSectionId] = useState<string | null>(null);

  // Structured Song Paste Box state
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteArtist, setPasteArtist] = useState('');
  const [pasteLanguage, setPasteLanguage] = useState('English');
  const [customLanguage, setCustomLanguage] = useState('');
  const [pasteCategory, setPasteCategory] = useState<SongRecord['category']>('contemporary');
  const [rawLyricsPaste, setRawLyricsPaste] = useState('');
  const [draftBlocks, setDraftBlocks] = useState<DraftSectionBlock[]>([
    { id: 'init-v1', type: 'verse', label: 'Verse 1', text: '' },
    { id: 'init-ch', type: 'chorus', label: 'Chorus', text: '' },
  ]);
  const [savingPaste, setSavingPaste] = useState(false);
  const [pasteStatus, setPasteStatus] = useState<string | null>(null);

  const lastSyncedSongIdRef = useRef<string | null>(liveSyncedSong?.id || null);

  // Auto-sync the stanza deck whenever AI detects or projects a new hymn/song,
  // while still letting the operator manually pick any other hymn from the dropdown.
  useEffect(() => {
    if (!selectedSong && (liveSyncedSong || songs[0])) {
      setSelectedSong(liveSyncedSong || songs[0] || null);
      lastSyncedSongIdRef.current = liveSyncedSong?.id || null;
      return;
    }
    if (liveSyncedSong && liveSyncedSong.id !== lastSyncedSongIdRef.current) {
      lastSyncedSongIdRef.current = liveSyncedSong.id;
      setSelectedSong(liveSyncedSong);
    }
  }, [liveSyncedSong, songs, selectedSong]);

  // Live search across the entire hymn & song library (supports dual search: Hymn # or Title/Lyrics)
  useEffect(() => {
    const numQ = hymnNumberQuery.trim().replace(/^#/, '');
    const textQ = query.trim();
    const effectiveQ = numQ ? `#${numQ}${textQ ? ` ${textQ}` : ''}` : textQ;
    if (!effectiveQ && editionFilter === 'all') {
      setSearchResults(songs);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: effectiveQ,
          edition: editionFilter,
          limit: '40',
        });
        const resp = await fetch(`/api/songs/search?${params.toString()}`);
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as { songs: SongRecord[] };
        if (!cancelled) {
          const list = json.songs || [];
          setSearchResults(list);
          // Auto-select exact hymn number match when searching by number
          if (numQ && list.length > 0) {
            const exact = list.find((s) => String(s.hymnNumber || '') === numQ) || list[0];
            if (exact) setSelectedSong(exact);
          }
        }
      } catch {
        if (!cancelled) {
          const lower = textQ.toLowerCase();
          setSearchResults(
            songs.filter(
              (s) =>
                (!numQ || String(s.hymnNumber || '') === numQ) &&
                (!lower ||
                  s.title.toLowerCase().includes(lower) ||
                  String(s.hymnNumber || '').includes(lower) ||
                  s.openingLine.toLowerCase().includes(lower))
            )
          );
        }
      }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, hymnNumberQuery, editionFilter, songs]);

  const activeSong = selectedSong || liveSyncedSong || searchResults[0] || songs[0] || null;

  const activeSongCues = useMemo(
    () => (activeSong ? buildChronologicalHymnCues(activeSong, 2) : []),
    [activeSong]
  );

  const activeLiveCueIndex = useMemo(() => {
    if (!activeSong) return -1;
    const isSameSong =
      liveSlide.songId === activeSong.id || liveSlide.title === activeSong.title;
    if (!isSameSong) return -1;
    return findHymnCueIndexForSlide(activeSong, liveSlide, undefined, 2);
  }, [activeSong, liveSlide]);

  const activeLiveSectionIndex = useMemo(() => {
    if (!activeSong) return -1;
    const isSameSong =
      liveSlide.songId === activeSong.id || liveSlide.title === activeSong.title;
    if (!isSameSong) return -1;
    if (liveSlide.sectionId) {
      const byId = activeSong.sections.findIndex((sec) => sec.id === liveSlide.sectionId);
      if (byId >= 0) return byId;
    }
    if (activeLiveCueIndex >= 0 && activeSongCues[activeLiveCueIndex]) {
      return activeSongCues[activeLiveCueIndex].sectionIndex;
    }
    return activeSong.sections.findIndex(
      (sec) =>
        sec.id === lastClickedSectionId ||
        liveSlide.subtitle?.startsWith(sec.label) ||
        liveSlide.body.trim() === sec.lines.join('\n').trim()
    );
  }, [activeSong, liveSlide, lastClickedSectionId, activeLiveCueIndex, activeSongCues]);

  const handleTapStanzaLive = (song: SongRecord, idx: number) => {
    const sec = song.sections[idx];
    if (!sec) return;
    setLastClickedSectionId(sec.id);
    const slide = buildSongSlide(song, idx);
    void onProjectSlide(slide, 'live');
  };

  const handleStepStanza = (delta: -1 | 1) => {
    if (!activeSong || activeSongCues.length === 0) return;
    const cur = activeLiveCueIndex >= 0 ? activeLiveCueIndex : 0;
    const nextCueIdx = Math.max(0, Math.min(activeSongCues.length - 1, cur + delta));
    const nextSlide = buildChronologicalHymnSlide(activeSong, nextCueIdx, 2);
    if (!nextSlide) return;
    if (nextSlide.sectionId) setLastClickedSectionId(nextSlide.sectionId);
    void onProjectSlide(nextSlide, 'live');
  };

  const handleAutoArrangeRaw = (rawText = rawLyricsPaste) => {
    const parsed = parseRawSongToBlocks(rawText, pasteCategory === 'hymn');
    if (parsed.length === 0) {
      setPasteStatus('Paste lyrics first, then click Auto-Arrange.');
      return;
    }
    setDraftBlocks(parsed);
    // Auto-fill title from first lyric line if operator hasn't typed a title yet
    if (!pasteTitle.trim() && parsed[0]?.text) {
      const firstLine = parsed[0].text.split('\n')[0]?.trim().slice(0, 48) || '';
      if (firstLine) setPasteTitle(firstLine);
    }
    setPasteStatus(`Arranged into ${parsed.length} music sections — tap Load & Save to project.`);
  };

  const addDraftSection = (type: SongSection['type']) => {
    const countOfType = draftBlocks.filter((b) => b.type === type).length + 1;
    const baseName =
      type === 'verse'
        ? `Verse ${countOfType}`
        : type === 'stanza'
        ? `Stanza ${countOfType}`
        : type === 'chorus'
        ? countOfType === 1
          ? 'Chorus'
          : `Chorus ${countOfType}`
        : type === 'pre_chorus'
        ? 'Pre-Chorus'
        : type === 'bridge'
        ? countOfType === 1
          ? 'Bridge'
          : `Bridge ${countOfType}`
        : type === 'refrain'
        ? 'Refrain'
        : 'Tag / Outro';
    setDraftBlocks((prev) => [
      ...prev,
      {
        id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        label: baseName,
        text: '',
      },
    ]);
  };

  const moveDraftBlock = (idx: number, dir: -1 | 1) => {
    setDraftBlocks((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleLoadAndSavePastedSong = async (saveToLibrary: boolean) => {
    // If operator pasted directly into rawLyricsPaste without pressing Auto-Arrange, parse automatically!
    let blocksToUse = draftBlocks.filter((b) => b.text.trim().length > 0);
    if (blocksToUse.length === 0 && rawLyricsPaste.trim()) {
      blocksToUse = parseRawSongToBlocks(rawLyricsPaste, pasteCategory === 'hymn');
      setDraftBlocks(blocksToUse);
    }
    if (blocksToUse.length === 0) {
      setPasteStatus('Add at least one Verse, Chorus, or Stanza with lyrics.');
      return;
    }

    const finalLanguage =
      pasteLanguage === 'Custom' ? customLanguage.trim() || 'English' : pasteLanguage;
    const title =
      pasteTitle.trim() ||
      blocksToUse[0].text.split('\n')[0]?.trim().slice(0, 48) ||
      'Untitled Song';

    const sections: SongSection[] = blocksToUse.map((b, idx) => ({
      id: `sec-pasted-${Date.now()}-${idx}`,
      type: b.type,
      label: b.label.trim() || `Section ${idx + 1}`,
      lines: b.text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    }));

    const newSong: SongRecord = {
      id: `song-custom-${Date.now()}`,
      title,
      artistOrAuthor: pasteArtist.trim() || 'Church Worship',
      category: pasteCategory,
      language: finalLanguage,
      openingLine: sections[0]?.lines[0] || title,
      copyright: 'Custom Pasted Lyrics',
      source: 'Operator Quick Paste',
      defaultArrangement: sections.map((s) => s.label),
      sections,
    };

    // Immediately load into the 1-Click Live Stanza Deck so zero wait!
    setSelectedSong(newSong);
    setLastClickedSectionId(null);
    setDeckMode('select');
    setPasteStatus(null);

    if (saveToLibrary && onCreateSong) {
      setSavingPaste(true);
      try {
        await onCreateSong(newSong);
      } catch {
        // Keep the song loaded in the deck even if save fails
      } finally {
        setSavingPaste(false);
      }
    }
  };

  return (
    <div
      className={
        embeddedInTile
          ? 'flex-1 flex flex-col space-y-2'
          : 'flex-1 flex flex-col space-y-2 pt-1 border-t border-white/8'
      }
    >
      {/* Header Row: Mode Switcher + Push Preview Live */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex items-center p-0.5 rounded bg-[#0B0D11] border border-white/10">
          <button
            type="button"
            onClick={() => setDeckMode('select')}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 transition-colors ${
              deckMode === 'select'
                ? 'bg-[#D4A853] text-[#0B0D11]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Music className="w-3 h-3" />
            Song / Hymn
          </button>
          <button
            type="button"
            onClick={() => setDeckMode('paste')}
            className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 transition-colors ${
              deckMode === 'paste'
                ? 'bg-emerald-400 text-[#0B0D11]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <ClipboardPaste className="w-3 h-3" />
            + Paste Song
          </button>
        </div>

        <button
          type="button"
          onClick={() => void onProjectSlide()}
          className="text-[11px] text-[#D4A853] hover:underline font-medium whitespace-nowrap"
        >
          Push Preview Live →
        </button>
      </div>

      {/* MODE 1: SONG / HYMN SELECTOR + 1-CLICK LIVE STANZAS */}
      {deckMode === 'select' && (
        <div className="space-y-2 flex-1 flex flex-col">
          {/* Search (Title/Lyrics + Fast Hymn #) + Edition Filter */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              value={hymnNumberQuery}
              onChange={(e) => setHymnNumberQuery(e.target.value.replace(/[^0-9#]/g, ''))}
              placeholder="#No."
              title="Jump by Hymn Number (e.g. 120)"
              className="w-[58px] shrink-0 bg-[#0B0D11] border border-white/15 rounded px-1.5 py-1 text-[11px] font-mono-tabular text-[#D4A853] placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
            />
            <div className="relative flex-1 min-w-0">
              <Search className="w-3 h-3 text-neutral-500 absolute left-2 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${totalSongCount.toLocaleString()} hymns & songs (title, lyrics)…`}
                className="w-full bg-[#0B0D11] border border-white/15 rounded pl-7 pr-2 py-1 text-[11px] text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
              />
            </div>
            {hymnalEditions.length > 0 && (
              <select
                aria-label="Filter by Hymnal"
                value={editionFilter}
                onChange={(e) => setEditionFilter(e.target.value)}
                className="max-w-[110px] bg-[#0B0D11] border border-white/15 rounded px-1.5 py-1 text-[10px] text-neutral-300 focus:border-[#D4A853] focus:outline-none"
              >
                <option value="all">All</option>
                {hymnalEditions.map((ed) => (
                  <option key={ed.name} value={ed.name}>
                    {ed.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Song / Hymn Dropdown Selector */}
          <select
            aria-label="Select Song or Hymn"
            value={activeSong?.id || ''}
            onChange={(e) => {
              const found =
                searchResults.find((s) => s.id === e.target.value) ||
                songs.find((s) => s.id === e.target.value) ||
                null;
              if (found) {
                setSelectedSong(found);
                setLastClickedSectionId(null);
              }
            }}
            className="w-full bg-[#0B0D11] border border-[#D4A853]/35 rounded px-2 py-1.5 text-xs text-white font-medium focus:border-[#D4A853] focus:outline-none"
          >
            {activeSong && !searchResults.some((s) => s.id === activeSong.id) && (
              <option value={activeSong.id}>
                {activeSong.hymnNumber ? `#${activeSong.hymnNumber} · ` : ''}
                {activeSong.title} ({activeSong.language})
              </option>
            )}
            {searchResults.map((sg) => (
              <option key={sg.id} value={sg.id}>
                {sg.hymnNumber ? `#${sg.hymnNumber} · ` : ''}
                {sg.title}
                {sg.hymnalEdition ? ` — ${sg.hymnalEdition}` : ` (${sg.language})`}
              </option>
            ))}
          </select>

          {/* Active Song / Hymn Info + 1-Click Stanza Grid */}
          {activeSong ? (
            <div className="space-y-1.5 flex-1">
              <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                <span className="truncate">
                  <strong className="text-neutral-200">{activeSong.title}</strong>
                  {' · '}
                  <span>{activeSong.language}</span>
                  {' · '}
                  <span className="text-emerald-400 font-semibold">Click any stanza to go LIVE</span>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {activeLiveCueIndex >= 0 && activeSongCues.length > 1 && (
                    <span className="text-[10px] font-mono-tabular text-[#D4A853] mr-0.5">
                      {activeLiveCueIndex + 1}/{activeSongCues.length}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={activeLiveCueIndex === 0}
                    onClick={() => handleStepStanza(-1)}
                    className="px-1.5 py-0.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-neutral-200 disabled:opacity-40"
                    title="Previous line (chronological)"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={
                      activeLiveCueIndex >= 0 && activeLiveCueIndex >= activeSongCues.length - 1
                    }
                    onClick={() => handleStepStanza(1)}
                    className="px-1.5 py-0.5 rounded bg-[#0B0D11] hover:bg-white/10 border border-white/10 text-neutral-200 disabled:opacity-40"
                    title="Next line (chronological)"
                  >
                    Next
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 max-h-[175px] overflow-y-auto pr-1">
                {activeSong.sections.map((sec, idx) => {
                  const isLiveNow = idx === activeLiveSectionIndex;
                  return (
                    <div
                      key={sec.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleTapStanzaLive(activeSong, idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleTapStanzaLive(activeSong, idx);
                        }
                      }}
                      title={`Click to send ${sec.label} straight to Live Stage`}
                      className={`group relative text-left p-2 rounded border cursor-pointer transition-all active:scale-[0.98] ${
                        isLiveNow
                          ? 'bg-[#D4A853]/18 border-[#D4A853] shadow-sm'
                          : 'bg-[#0B0D11] hover:bg-white/10 border-white/10 hover:border-[#D4A853]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span
                          className={`text-[11px] font-bold truncate ${
                            isLiveNow ? 'text-[#F6D379]' : getSectionAccent(sec.type)
                          }`}
                        >
                          {idx + 1}. {sec.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {isLiveNow ? (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-extrabold uppercase tracking-wider text-emerald-300">
                              <Radio className="w-2.5 h-2.5" />
                              LIVE
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onProjectSlide(buildSongSlide(activeSong, idx), 'preview');
                              }}
                              title="Load into Preview only"
                              aria-label={`Preview ${sec.label}`}
                              className="p-0.5 rounded text-neutral-500 hover:text-white hover:bg-white/10 opacity-70 group-hover:opacity-100"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[10px] text-neutral-300 line-clamp-2 leading-snug whitespace-pre-line">
                        {sec.lines.join('\n')}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-neutral-500 py-4 text-center">
              No songs matched. Try another search or click + Paste Song.
            </p>
          )}
        </div>
      )}

      {/* MODE 2: STRUCTURED SONG PASTE BOX (Title · Language · Verses · Chorus · Bridge) */}
      {deckMode === 'paste' && (
        <div className="bg-[#0B0D11] border border-emerald-500/30 rounded-md p-2.5 space-y-2 max-h-[340px] overflow-y-auto pr-1.5">
          {/* Title, Music Language & Category */}
          <div className="grid grid-cols-12 gap-1.5">
            <div className="col-span-12 sm:col-span-6">
              <label className="block text-[10px] text-neutral-400 mb-0.5">Title</label>
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="e.g. Way Maker"
                className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1 text-[11px] text-white placeholder:text-neutral-500 focus:border-[#D4A853] focus:outline-none"
              />
            </div>
            <div className="col-span-6 sm:col-span-3">
              <label className="block text-[10px] text-neutral-400 mb-0.5">Music Language</label>
              <select
                aria-label="Music Language"
                value={pasteLanguage}
                onChange={(e) => setPasteLanguage(e.target.value)}
                className="w-full bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-[#D4A853] font-medium focus:border-[#D4A853] focus:outline-none"
              >
                {MUSIC_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-6 sm:col-span-3">
              <label className="block text-[10px] text-neutral-400 mb-0.5">Style</label>
              <select
                aria-label="Song Style"
                value={pasteCategory}
                onChange={(e) => setPasteCategory(e.target.value as SongRecord['category'])}
                className="w-full bg-[#12151D] border border-white/15 rounded px-1.5 py-1 text-[11px] text-neutral-200 focus:border-[#D4A853] focus:outline-none"
              >
                <option value="contemporary">Worship</option>
                <option value="hymn">Hymn</option>
                <option value="nigerian_praise">Praise</option>
                <option value="african_worship">African Worship</option>
                <option value="choir">Choir</option>
                <option value="chorus">Chorus</option>
              </select>
            </div>
            {pasteLanguage === 'Custom' && (
              <div className="col-span-12 sm:col-span-6">
                <input
                  type="text"
                  value={customLanguage}
                  onChange={(e) => setCustomLanguage(e.target.value)}
                  placeholder="Enter music language (e.g. Ewe, Lingala, Zulu)…"
                  className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1 text-[11px] text-white placeholder:text-neutral-500"
                />
              </div>
            )}
            <div className={pasteLanguage === 'Custom' ? 'col-span-12 sm:col-span-6' : 'col-span-12'}>
              <input
                type="text"
                value={pasteArtist}
                onChange={(e) => setPasteArtist(e.target.value)}
                placeholder="Artist / Composer (optional)"
                className="w-full bg-[#12151D] border border-white/10 rounded px-2 py-1 text-[10px] text-neutral-200 placeholder:text-neutral-500"
              />
            </div>
          </div>

          {/* Quick Paste Full Lyrics & Auto-Arrange */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-semibold text-neutral-300">
                Paste Full Lyrics (Auto-splits Verse / Chorus / Bridge / Stanza)
              </label>
              <button
                type="button"
                onClick={() => handleAutoArrangeRaw()}
                className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1"
              >
                <Sparkles className="w-2.5 h-2.5" />
                Auto-Arrange
              </button>
            </div>
            <textarea
              rows={3}
              value={rawLyricsPaste}
              onChange={(e) => setRawLyricsPaste(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text');
                if (pasted && pasted.trim().length > 16) {
                  setTimeout(() => handleAutoArrangeRaw(pasted), 30);
                }
              }}
              placeholder={'Paste full song here, e.g.:\n[Verse 1]\nYou are here moving in our midst…\n\n[Chorus]\nWay maker, miracle worker…'}
              className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-[11px] text-white placeholder:text-neutral-500 focus:border-emerald-400 focus:outline-none resize-y"
            />
          </div>

          {/* Structured Music Sections Editor (Verses, Chorus, Pre-Chorus, Bridge, Refrain, Stanza) */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[10px] font-semibold text-neutral-300">
                Arranged Sections ({draftBlocks.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {(['verse', 'chorus', 'pre_chorus', 'bridge', 'stanza'] as SongSection['type'][]).map(
                  (t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => addDraftSection(t)}
                      className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/12 border border-white/10 text-[9px] text-neutral-200 inline-flex items-center gap-0.5"
                    >
                      <Plus className="w-2.5 h-2.5 text-[#D4A853]" />
                      {t === 'pre_chorus'
                        ? 'Pre-Ch'
                        : t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              {draftBlocks.map((block, idx) => (
                <div
                  key={block.id}
                  className="bg-[#12151D] border border-white/10 rounded p-1.5 space-y-1"
                >
                  <div className="flex items-center gap-1">
                    <select
                      aria-label={`Section ${idx + 1} type`}
                      value={block.type}
                      onChange={(e) => {
                        const nextType = e.target.value as SongSection['type'];
                        const pretty =
                          SECTION_TYPE_OPTIONS.find((o) => o.value === nextType)?.label || 'Verse';
                        setDraftBlocks((prev) =>
                          prev.map((item) =>
                            item.id === block.id ? { ...item, type: nextType, label: pretty } : item
                          )
                        );
                      }}
                      className="bg-[#0B0D11] border border-white/10 rounded px-1 py-0.5 text-[10px] text-[#D4A853] font-semibold"
                    >
                      {SECTION_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={block.label}
                      onChange={(e) =>
                        setDraftBlocks((prev) =>
                          prev.map((item) =>
                            item.id === block.id ? { ...item, label: e.target.value } : item
                          )
                        )
                      }
                      className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                    />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveDraftBlock(idx, -1)}
                      aria-label="Move section up"
                      className="p-0.5 text-neutral-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draftBlocks.length - 1}
                      onClick={() => moveDraftBlock(idx, 1)}
                      aria-label="Move section down"
                      className="p-0.5 text-neutral-400 hover:text-white disabled:opacity-30"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftBlocks((prev) => prev.filter((item) => item.id !== block.id))
                      }
                      aria-label="Remove section"
                      className="p-0.5 text-neutral-500 hover:text-red-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={block.text}
                    onChange={(e) =>
                      setDraftBlocks((prev) =>
                        prev.map((item) =>
                          item.id === block.id ? { ...item, text: e.target.value } : item
                        )
                      )
                    }
                    placeholder={`Enter ${block.label} lyrics…`}
                    className="w-full bg-[#0B0D11] border border-white/10 rounded px-2 py-1 text-[11px] text-neutral-200 placeholder:text-neutral-500 resize-y focus:border-[#D4A853] focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {pasteStatus && <p className="text-[10px] text-emerald-300">{pasteStatus}</p>}

          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setPasteTitle('');
                setPasteArtist('');
                setRawLyricsPaste('');
                setDraftBlocks([
                  { id: `v1-${Date.now()}`, type: 'verse', label: 'Verse 1', text: '' },
                  { id: `ch-${Date.now()}`, type: 'chorus', label: 'Chorus', text: '' },
                ]);
                setPasteStatus(null);
              }}
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] text-neutral-300"
            >
              Clear
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={savingPaste}
                onClick={() => void handleLoadAndSavePastedSong(true)}
                className="px-3 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[10px] font-bold active:scale-95 transition-transform disabled:opacity-50"
              >
                {savingPaste ? 'Saving…' : 'Save & Open 1-Click Live Deck'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
