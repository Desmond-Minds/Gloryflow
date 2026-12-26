import { useEffect, useRef, useState } from 'react';
import { BookOpen, FileText, Music2, Plus, Search, Trash2, Upload, X, Zap } from 'lucide-react';
import {
  buildChronologicalHymnCues,
  buildChronologicalHymnSlide,
  findHymnCueIndexForPosition,
} from '../../shared/slideUtils.ts';
import type { ProjectionSlide, SongRecord, UploadedHymnalInfo } from '../../shared/types.ts';

interface WorshipHymnalViewProps {
  songs: SongRecord[];
  totalSongCount: number;
  hymnalEditions: Array<{ name: string; count: number }>;
  uploadedHymnals?: UploadedHymnalInfo[];
  activeSongId: string | null;
  activeSectionId: string | null;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onCreateSong: (song: SongRecord) => Promise<void>;
  onHymnLibraryChanged?: (payload: {
    songs?: SongRecord[];
    totalSongCount?: number;
    hymnalEditions?: Array<{ name: string; count: number }>;
    uploadedHymnals?: UploadedHymnalInfo[];
  }) => void;
}

export function WorshipHymnalView({
  songs,
  totalSongCount,
  hymnalEditions,
  uploadedHymnals = [],
  activeSongId,
  activeSectionId,
  onProjectSlide,
  onCreateSong,
  onHymnLibraryChanged,
}: WorshipHymnalViewProps) {
  const [search, setSearch] = useState('');
  const [hymnNumberSearch, setHymnNumberSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'hymn' | 'worship'>('all');
  const [editionFilter, setEditionFilter] = useState<string>('all');
  const [displayedSongs, setDisplayedSongs] = useState<SongRecord[]>(songs);
  const [totalMatched, setTotalMatched] = useState<number>(totalSongCount);
  const [isSearching, setIsSearching] = useState(false);
  const [pinnedSong, setPinnedSong] = useState<SongRecord | null>(songs[0] || null);

  // Live lyric alignment bench state
  const [sungLineInput, setSungLineInput] = useState('');
  const [alignResult, setAlignResult] = useState<{
    songTitle: string;
    sectionLabel: string;
    lineIndex: number;
    nextLineText: string | null;
    confidence: number;
    matchedTokens: string[];
  } | null>(null);

  // Add new song drawer
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newCategory, setNewCategory] = useState<SongRecord['category']>('contemporary');
  const [newLanguage, setNewLanguage] = useState('English');
  const [newLyricsText, setNewLyricsText] = useState('');

  // Upload Hymnal drawer (JSON / XML / TXT)
  const [showUploadHymnal, setShowUploadHymnal] = useState(false);
  const [hymnalNameInput, setHymnalNameInput] = useState('');
  const [hymnalFormat, setHymnalFormat] = useState<'auto' | 'json' | 'xml' | 'txt'>('auto');
  const [hymnalFileName, setHymnalFileName] = useState('');
  const [hymnalRawText, setHymnalRawText] = useState('');
  const [uploadingHymnal, setUploadingHymnal] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const hymnalFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const numQ = hymnNumberSearch.trim().replace(/^#/, '');
    const textQ = search.trim();
    const effectiveQ = numQ ? `#${numQ}${textQ ? ` ${textQ}` : ''}` : textQ;
    if (!effectiveQ && categoryFilter === 'all' && editionFilter === 'all') {
      setDisplayedSongs(songs);
      setTotalMatched(totalSongCount);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: effectiveQ,
          edition: editionFilter,
          category: categoryFilter,
          limit: '100',
        });
        const resp = await fetch(`/api/songs/search?${params.toString()}`);
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          songs: SongRecord[];
          totalMatched: number;
        };
        if (!cancelled) {
          setDisplayedSongs(json.songs);
          setTotalMatched(json.totalMatched);
          if (numQ && json.songs.length > 0) {
            const exact =
              json.songs.find((s) => String(s.hymnNumber || '') === numQ) || json.songs[0];
            if (exact) setPinnedSong(exact);
          }
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, hymnNumberSearch, categoryFilter, editionFilter, songs, totalSongCount]);

  const selectedSong = pinnedSong || displayedSongs[0] || songs[0];

  async function testLyricAlignment(e: React.FormEvent) {
    e.preventDefault();
    if (!sungLineInput.trim()) return;
    const resp = await fetch('/api/songs/align', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sungPhrase: sungLineInput, songId: activeSongId }),
    });
    const data = (await resp.json()) as {
      match: {
        song: SongRecord;
        section: SongRecord['sections'][0];
        lineIndex: number;
        nextLineText: string | null;
        confidence: number;
        matchedTokens: string[];
      } | null;
    };

    if (data.match) {
      setPinnedSong(data.match.song);
      setAlignResult({
        songTitle: data.match.song.title,
        sectionLabel: data.match.section.label,
        lineIndex: data.match.lineIndex,
        nextLineText: data.match.nextLineText,
        confidence: data.match.confidence,
        matchedTokens: data.match.matchedTokens,
      });
      const cues = buildChronologicalHymnCues(data.match.song, 2);
      const cueIdx = findHymnCueIndexForPosition(
        cues,
        data.match.section.id,
        data.match.lineIndex
      );
      const slide = buildChronologicalHymnSlide(data.match.song, cueIdx, 2);
      if (slide) {
        await onProjectSlide({ ...slide, confidence: data.match.confidence }, 'live');
      }
    } else {
      setAlignResult(null);
    }
  }

  async function handleSelectHymnalFile(file: File) {
    setUploadFeedback(null);
    setHymnalFileName(file.name);
    const inferredName = file.name
      .replace(/\.(json|xml|txt)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    if (!hymnalNameInput.trim() && inferredName) {
      setHymnalNameInput(inferredName);
    }
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext === 'json' || ext === 'xml' || ext === 'txt') {
      setHymnalFormat(ext);
    }
    try {
      const text = await file.text();
      setHymnalRawText(text);
    } catch {
      setUploadFeedback({ ok: false, text: 'Could not read that file.' });
    }
  }

  async function handleUploadHymnalSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hymnalRawText.trim()) {
      setUploadFeedback({
        ok: false,
        text: 'Choose a JSON, XML, or TXT hymnal file (or paste content) first.',
      });
      return;
    }
    setUploadingHymnal(true);
    setUploadFeedback(null);
    try {
      const name = hymnalNameInput.trim() || hymnalFileName.replace(/\.(json|xml|txt)$/i, '') || 'Uploaded Hymnal';
      const useRaw = hymnalRawText.length > 750_000;
      const resp = useRaw
        ? await fetch(
            `/api/songs/upload-hymnal-raw?${new URLSearchParams({
              hymnalName: name,
              format: hymnalFormat,
              filename: hymnalFileName || `${name}.${hymnalFormat === 'auto' ? 'txt' : hymnalFormat}`,
            }).toString()}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
              body: hymnalRawText,
            }
          )
        : await fetch('/api/songs/upload-hymnal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              hymnalName: name,
              format: hymnalFormat,
              filename: hymnalFileName || undefined,
              content: hymnalRawText,
            }),
          });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        hymnal?: UploadedHymnalInfo;
        importedCount?: number;
        songs?: SongRecord[];
        totalSongCount?: number;
        hymnalEditions?: Array<{ name: string; count: number }>;
        uploadedHymnals?: UploadedHymnalInfo[];
      };
      if (!resp.ok || !json.ok) {
        setUploadFeedback({ ok: false, text: json.error || 'Could not import hymnal file.' });
        return;
      }
      onHymnLibraryChanged?.({
        songs: json.songs,
        totalSongCount: json.totalSongCount,
        hymnalEditions: json.hymnalEditions,
        uploadedHymnals: json.uploadedHymnals,
      });
      if (json.hymnal?.name) {
        setEditionFilter(json.hymnal.name);
        setCategoryFilter('hymn');
      }
      setUploadFeedback({
        ok: true,
        text: `Imported ${json.importedCount || 0} hymn(s) into "${json.hymnal?.name || name}". Voice detection and search are now active for this hymnal.`,
      });
      setHymnalRawText('');
      setHymnalFileName('');
      setHymnalNameInput('');
    } catch (err) {
      setUploadFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Hymnal upload failed.',
      });
    } finally {
      setUploadingHymnal(false);
    }
  }

  async function handleDeleteUploadedHymnal(id: string) {
    setUploadFeedback(null);
    try {
      const resp = await fetch(`/api/songs/uploaded-hymnal/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        songs?: SongRecord[];
        totalSongCount?: number;
        hymnalEditions?: Array<{ name: string; count: number }>;
        uploadedHymnals?: UploadedHymnalInfo[];
      };
      if (!resp.ok || !json.ok) {
        setUploadFeedback({ ok: false, text: json.error || 'Could not remove hymnal.' });
        return;
      }
      setConfirmDeleteId(null);
      setEditionFilter('all');
      onHymnLibraryChanged?.({
        songs: json.songs,
        totalSongCount: json.totalSongCount,
        hymnalEditions: json.hymnalEditions,
        uploadedHymnals: json.uploadedHymnals,
      });
      setUploadFeedback({ ok: true, text: 'Removed uploaded hymnal from library.' });
    } catch (err) {
      setUploadFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    }
  }

  async function handleSaveNewSong(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newLyricsText.trim()) return;
    const blocks = newLyricsText
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
    const sections = blocks.map((block, idx) => {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const first = lines[0]?.toLowerCase() || '';
      const hasHeader = /^(verse|chorus|bridge|stanza|refrain|tag)/i.test(first);
      const label = hasHeader ? lines[0] : `Section ${idx + 1}`;
      const bodyLines = hasHeader ? lines.slice(1) : lines;
      return {
        id: `sec-${idx + 1}`,
        label,
        type: (label.toLowerCase().includes('chorus')
          ? 'chorus'
          : label.toLowerCase().includes('bridge')
          ? 'bridge'
          : label.toLowerCase().includes('refrain')
          ? 'refrain'
          : 'verse') as SongRecord['sections'][0]['type'],
        lines: bodyLines.length ? bodyLines : lines,
      };
    });

    const created: SongRecord = {
      id: `song-${Date.now()}`,
      title: newTitle.trim(),
      artistOrAuthor: newAuthor.trim() || 'Church Library',
      category: newCategory,
      language: newLanguage,
      openingLine: sections[0]?.lines[0] || '',
      copyright: 'Church Custom Collection',
      source: 'Local Church Songbook',
      defaultArrangement: sections.map((s) => s.id),
      sections,
    };

    await onCreateSong(created);
    setPinnedSong(created);
    setShowAddForm(false);
    setNewTitle('');
    setNewAuthor('');
    setNewLyricsText('');
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Library List */}
      <div className="lg:col-span-4 bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Songs & Hymnals</h2>
            <p className="text-[11px] text-neutral-400 font-mono-tabular">
              {totalSongCount.toLocaleString()} offline hymns & worship songs
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowUploadHymnal((v) => !v);
                setShowAddForm(false);
              }}
              className={`px-2 py-1 rounded text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap border transition-colors ${
                showUploadHymnal
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#0B0D11] hover:bg-white/10 border-white/15 text-neutral-200'
              }`}
              title="Upload a hymnal book in JSON, XML, or TXT format"
            >
              <Upload className="w-3.5 h-3.5 text-[#D4A853]" />
              Upload Hymnal
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(!showAddForm);
                setShowUploadHymnal(false);
              }}
              className="px-2.5 py-1 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Song
            </button>
          </div>
        </div>

        {/* Dual Fast Search: Hymn Number + Title / Lyrics */}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            inputMode="numeric"
            value={hymnNumberSearch}
            onChange={(e) => setHymnNumberSearch(e.target.value.replace(/[^0-9#]/g, ''))}
            placeholder="#No."
            title="Jump directly by Hymn Number"
            className="w-[68px] shrink-0 bg-[#0B0D11] border border-white/10 rounded-md px-2 py-1.5 text-xs font-mono-tabular text-[#D4A853] placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
          />
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, opening line, author, or lyrics…"
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
          </div>
        </div>

        <select
          aria-label="Filter by Hymnal Edition"
          value={editionFilter}
          onChange={(e) => setEditionFilter(e.target.value)}
          className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-neutral-200 focus:outline-none focus:border-[#D4A853]"
        >
          <option value="all">
            All Editions ({totalSongCount.toLocaleString()})
          </option>
          {hymnalEditions.map((ed) => (
            <option key={ed.name} value={ed.name}>
              {ed.name} ({ed.count.toLocaleString()})
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-1 bg-[#0B0D11] rounded-md border border-white/5">
          {(
            [
              ['all', 'All'],
              ['worship', 'Worship & Praise'],
              ['hymn', 'Hymnals'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setCategoryFilter(val)}
              className={`flex-1 py-1 text-xs font-medium rounded transition-colors ${
                categoryFilter === val
                  ? 'bg-white/10 text-white'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-[11px] text-neutral-500">
          <span>
            {isSearching
              ? 'Searching offline library…'
              : `Showing ${displayedSongs.length} of ${totalMatched.toLocaleString()} matches`}
          </span>
        </div>

        <div className="divide-y divide-white/8 max-h-[500px] overflow-y-auto pr-1">
          {displayedSongs.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              No hymns or songs matched that search.
            </p>
          ) : (
            displayedSongs.map((s) => {
              const isSelected = selectedSong?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setPinnedSong(s)}
                  className={`w-full text-left py-2.5 px-2.5 rounded transition-colors ${
                    isSelected ? 'bg-[#D4A853]/15' : 'hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{s.title}</span>
                    {s.hymnNumber && (
                      <span className="text-[11px] font-mono-tabular text-[#D4A853] shrink-0">
                        #{s.hymnNumber}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                    {s.hymnalEdition || s.artistOrAuthor} · {s.language}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Song Inspector + Upload Hymnal Drawer + Real-time Phonetic Alignment Bench */}
      <div className="lg:col-span-8 space-y-5">
        {showUploadHymnal && (
          <form
            onSubmit={handleUploadHymnalSubmit}
            className="bg-[#12151D] border border-[#D4A853]/40 rounded-lg p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white inline-flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#D4A853]" />
                  Upload Hymnal Book (JSON, XML, or TXT)
                </h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Import a complete hymnal (e.g. Baptist Hymnal, Methodist Hymnal, OpenLyrics XML, JSON array, or numbered TXT). Imported hymnals appear in the dropdown and work with live voice detection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadHymnal(false)}
                className="p-1 rounded text-neutral-400 hover:text-white"
                aria-label="Close hymnal uploader"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-6">
                <label className="block text-[10px] text-neutral-400 mb-1">Hymnal Book Name</label>
                <input
                  type="text"
                  value={hymnalNameInput}
                  onChange={(e) => setHymnalNameInput(e.target.value)}
                  placeholder="e.g. Baptist Hymnal, Deeper Life Hymnal"
                  className="w-full bg-[#0B0D11] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white focus:border-[#D4A853] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[10px] text-neutral-400 mb-1">File Format</label>
                <select
                  value={hymnalFormat}
                  onChange={(e) =>
                    setHymnalFormat(e.target.value as 'auto' | 'json' | 'xml' | 'txt')
                  }
                  className="w-full bg-[#0B0D11] border border-white/10 rounded px-2 py-1.5 text-xs text-white focus:border-[#D4A853] focus:outline-none"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="json">JSON (.json)</option>
                  <option value="xml">XML (.xml)</option>
                  <option value="txt">Plain Text (.txt)</option>
                </select>
              </div>
              <div className="sm:col-span-3 flex items-end">
                <input
                  ref={hymnalFileRef}
                  type="file"
                  accept=".json,.xml,.txt,application/json,application/xml,text/xml,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleSelectHymnalFile(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => hymnalFileRef.current?.click()}
                  className="w-full py-1.5 px-2.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-[#D4A853]" />
                  Choose File
                </button>
              </div>
            </div>

            {hymnalFileName && (
              <p className="text-[11px] text-emerald-300">
                Loaded file: <strong className="text-white">{hymnalFileName}</strong> (
                {(hymnalRawText.length / 1024).toFixed(1)} KB)
              </p>
            )}

            <textarea
              rows={4}
              value={hymnalRawText}
              onChange={(e) => setHymnalRawText(e.target.value)}
              placeholder={
                'Or paste JSON / XML / TXT hymnal content here.\nTXT example:\n#1 Holy, Holy, Holy\nVerse 1\nHoly, holy, holy! Lord God Almighty!\nEarly in the morning our song shall rise to Thee'
              }
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
            />

            {uploadFeedback && (
              <p
                className={`text-xs ${
                  uploadFeedback.ok ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {uploadFeedback.text}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-neutral-500">
                Supports JSON arrays/objects, OpenLyrics/OpenSong XML, and numbered TXT hymnbooks.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowUploadHymnal(false)}
                  className="px-3 py-1.5 rounded text-xs text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploadingHymnal}
                  className="px-4 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] disabled:opacity-50 text-[#0B0D11] text-xs font-semibold"
                >
                  {uploadingHymnal ? 'Importing…' : 'Import Hymnal'}
                </button>
              </div>
            </div>

            {uploadedHymnals.length > 0 && (
              <div className="pt-3 border-t border-white/8 space-y-1.5">
                <p className="text-[11px] font-semibold text-neutral-300">
                  Uploaded Custom Hymnals ({uploadedHymnals.length})
                </p>
                <div className="divide-y divide-white/8 rounded border border-white/10 bg-[#0B0D11]">
                  {uploadedHymnals.map((pack) => (
                    <div
                      key={pack.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEditionFilter(pack.name);
                          setCategoryFilter('hymn');
                        }}
                        className="text-left min-w-0 flex-1 hover:text-[#D4A853]"
                      >
                        <span className="font-semibold text-white">{pack.name}</span>
                        <span className="text-[11px] text-neutral-400 ml-2 font-mono-tabular">
                          {pack.songCount.toLocaleString()} hymns · {pack.format.toUpperCase()}
                        </span>
                      </button>
                      {confirmDeleteId === pack.id ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleDeleteUploadedHymnal(pack.id)}
                            className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded bg-white/10 text-neutral-300 text-[10px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(pack.id)}
                          title={`Delete ${pack.name}`}
                          className="p-1 rounded text-neutral-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {showAddForm && (
          <form
            onSubmit={handleSaveNewSong}
            className="bg-[#12151D] border border-[#D4A853]/40 rounded-lg p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">Add Verified Song / Hymn</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Song or Hymn Title"
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={newAuthor}
                onChange={(e) => setNewAuthor(e.target.value)}
                placeholder="Author / Artist / Hymnal Edition"
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as SongRecord['category'])}
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              >
                <option value="contemporary">Contemporary Worship</option>
                <option value="nigerian_praise">Nigerian Praise Chorus</option>
                <option value="african_worship">African Worship</option>
                <option value="hymn">Traditional Hymn</option>
              </select>
              <input
                type="text"
                value={newLanguage}
                onChange={(e) => setNewLanguage(e.target.value)}
                placeholder="Language (e.g. English, Yoruba, Igbo)"
                className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
              />
            </div>
            <textarea
              rows={5}
              required
              value={newLyricsText}
              onChange={(e) => setNewLyricsText(e.target.value)}
              placeholder={'Separate sections with a blank line. Example:\nVerse 1\nLine 1...\nLine 2...\n\nChorus\nLine 1...'}
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-tabular"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 rounded text-xs text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold"
              >
                Save to Library
              </button>
            </div>
          </form>
        )}

        {/* Real-Time Singing Phonetic Alignment Bench */}
        <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#D4A853]" />
              Real-Time Singing Lyric Alignment Engine
            </h3>
            <span className="text-[11px] text-neutral-400">
              Phonetic + Sliding-Window + Continuity Bias
            </span>
          </div>
          <form onSubmit={testLyricAlignment} className="flex gap-2">
            <input
              type="text"
              value={sungLineInput}
              onChange={(e) => setSungLineInput(e.target.value)}
              placeholder='Type partial sung lyric (e.g. "even when i dont see it youre working" or "then sings my soul")'
              className="flex-1 min-w-0 bg-[#0B0D11] border border-white/10 rounded-md px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Sync & Project
            </button>
          </form>

          {alignResult && (
            <div className="text-xs bg-[#0B0D11] border border-white/10 rounded p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-white">{alignResult.songTitle}</span>
                <span className="text-neutral-400">
                  {' '}
                  · {alignResult.sectionLabel} · Line {alignResult.lineIndex + 1}
                </span>
                {alignResult.nextLineText && (
                  <p className="text-[11px] text-[#D4A853] mt-0.5">
                    Predicted next line: {alignResult.nextLineText}
                  </p>
                )}
              </div>
              <span className="font-mono-tabular text-emerald-400">
                {Math.round(alignResult.confidence * 100)}% match
              </span>
            </div>
          )}
        </section>

        {/* Song / Hymnal Section Cards */}
        {selectedSong && (
          <section className="bg-[#12151D] border border-white/10 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 pb-3">
              <div>
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  {selectedSong.category === 'hymn' ? (
                    <BookOpen className="w-4 h-4 text-[#D4A853]" />
                  ) : (
                    <Music2 className="w-4 h-4 text-[#D4A853]" />
                  )}
                  {selectedSong.title}
                </h2>
                <p className="text-xs text-neutral-400 mt-1">
                  {selectedSong.artistOrAuthor}
                  {selectedSong.hymnalEdition && ` · ${selectedSong.hymnalEdition}`}
                  {selectedSong.hymnNumber && ` #${selectedSong.hymnNumber}`}
                  {selectedSong.tune && ` · Tune: ${selectedSong.tune}`}
                  {selectedSong.meter && ` · Meter: ${selectedSong.meter}`}
                  {` · ${selectedSong.copyright}`}
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-neutral-400">
                {selectedSong.sections.length} sections
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(() => {
                const cues = buildChronologicalHymnCues(selectedSong, 2);
                return selectedSong.sections.map((sec) => {
                  const isLive =
                    activeSongId === selectedSong.id && activeSectionId === sec.id;
                  const startCueIdx = findHymnCueIndexForPosition(cues, sec.id, 0);

                  return (
                    <div
                      key={sec.id}
                      className={`p-3.5 rounded-md border transition-colors flex flex-col justify-between gap-3 ${
                        isLive
                          ? 'bg-[#D4A853]/10 border-[#D4A853]/50'
                          : 'bg-[#0B0D11] border-white/10'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#D4A853]">{sec.label}</span>
                          {isLive && <span className="text-[11px] text-emerald-400">On Stage</span>}
                        </div>
                        <p className="text-xs text-neutral-200 whitespace-pre-line leading-relaxed">
                          {sec.lines.join('\n')}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-white/5">
                        <button
                          type="button"
                          onClick={() => {
                            const slide = buildChronologicalHymnSlide(
                              selectedSong,
                              startCueIdx,
                              2
                            );
                            if (slide) void onProjectSlide(slide, 'preview');
                          }}
                          className="px-2.5 py-1 rounded text-xs bg-white/5 hover:bg-white/10 text-neutral-200"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const slide = buildChronologicalHymnSlide(
                              selectedSong,
                              startCueIdx,
                              2
                            );
                            if (slide) void onProjectSlide(slide, 'live');
                          }}
                          className="px-2.5 py-1 rounded text-xs bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] font-medium"
                        >
                          Go Live
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
