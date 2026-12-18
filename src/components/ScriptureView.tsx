import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileUp,
  Search,
} from 'lucide-react';
import type {
  BibleTranslationCatalogItem,
  BibleVerseRecord,
  ProjectionSlide,
} from '../../shared/types.ts';

interface ScriptureViewProps {
  translations: string[];
  bibleCatalog: BibleTranslationCatalogItem[];
  books: string[];
  primaryTranslation?: string;
  dualTranslationEnabled: boolean;
  onToggleDualTranslation: () => Promise<void>;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onRefreshState: () => Promise<void>;
}

export function ScriptureView({
  translations,
  bibleCatalog,
  books,
  primaryTranslation,
  dualTranslationEnabled,
  onToggleDualTranslation,
  onProjectSlide,
  onRefreshState,
}: ScriptureViewProps) {
  const [query, setQuery] = useState('John 3:16');
  const [translation, setTranslation] = useState(primaryTranslation || translations[0] || 'KJV');
  const [secondaryTranslation, setSecondaryTranslation] = useState('WEB');

  useEffect(() => {
    if (primaryTranslation && translations.includes(primaryTranslation)) {
      setTranslation(primaryTranslation);
    }
  }, [primaryTranslation, translations]);
  const [results, setResults] = useState<Array<BibleVerseRecord & { score: number }>>([]);
  const [showImport, setShowImport] = useState(false);
  const [showOfflinePacks, setShowOfflinePacks] = useState(false);
  const [showLicensedSection, setShowLicensedSection] = useState(false);
  const [importFormat, setImportFormat] = useState<'json' | 'csv' | 'usfm' | 'osis'>('csv');
  const [importTransName, setImportTransName] = useState('NIV');
  const [importContent, setImportContent] = useState('');
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { installedBibles, licensedBibles, totalOfflineVerses } = useMemo(() => {
    const installed = bibleCatalog.filter((b) => b.cachedVerseCount >= 1000);
    const licensed = bibleCatalog.filter((b) => b.cachedVerseCount < 1000);
    const total = installed.reduce((sum, b) => sum + b.cachedVerseCount, 0);
    return { installedBibles: installed, licensedBibles: licensed, totalOfflineVerses: total };
  }, [bibleCatalog]);

  async function searchBible(q = query, t = translation) {
    const resp = await fetch('/api/bible/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, translation: t }),
    });
    const data = (await resp.json()) as { results: Array<BibleVerseRecord & { score: number }> };
    setResults(data.results || []);
  }

  async function handleSelectImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.svg')) {
      setStatusMsg('SVG files are not supported for Bible imports.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setStatusMsg('Bible file exceeds the 12 MB upload limit.');
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'json') setImportFormat('json');
    else if (ext === 'usfm' || ext === 'sfm') setImportFormat('usfm');
    else if (ext === 'osis' || ext === 'xml') setImportFormat('osis');
    else setImportFormat('csv');
    const text = await file.text();
    setImportContent(text);
    setImportFileName(file.name);
    setStatusMsg(`Loaded ${file.name} — review the translation code and click Import Verses.`);
  }

  async function projectVerse(v: BibleVerseRecord, target: 'live' | 'preview') {
    let secondaryBody: string | undefined;
    let subtitle = `${v.book} ${v.chapter}:${v.verse} · ${v.translation}`;

    if (dualTranslationEnabled && secondaryTranslation !== v.translation) {
      const resp = await fetch('/api/bible/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: `${v.book} ${v.chapter}:${v.verse}`,
          translation: secondaryTranslation,
        }),
      });
      const data = (await resp.json()) as { results: BibleVerseRecord[] };
      if (data.results?.[0]) {
        secondaryBody = data.results[0].text;
        subtitle = `${v.book} ${v.chapter}:${v.verse} · ${v.translation} / ${secondaryTranslation}`;
      }
    }

    await onProjectSlide(
      {
        id: `slide-bib-${v.book}-${v.chapter}-${v.verse}-${Date.now()}`,
        type: 'scripture',
        title: `${v.book} ${v.chapter}:${v.verse}`,
        body: v.text,
        secondaryBody,
        subtitle,
        themeId: 'theme-scripture',
        verifiedSource: `Verified Bible Store (${v.translation})`,
        confidence: 1.0,
        timestamp: new Date().toISOString(),
      },
      target
    );
  }

  async function stepVerse(v: BibleVerseRecord, delta: number) {
    const nextVerseNum = Math.max(1, v.verse + delta);
    const q = `${v.book} ${v.chapter}:${nextVerseNum}`;
    setQuery(q);
    await searchBible(q, translation);
    const resp = await fetch('/api/bible/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, translation }),
    });
    const data = (await resp.json()) as { results: BibleVerseRecord[] };
    if (data.results?.[0]) {
      await projectVerse(data.results[0], 'live');
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    const resp = await fetch('/api/bible/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: importFormat,
        translationName: importTransName,
        content: importContent,
      }),
    });
    const data = (await resp.json()) as { importedCount?: number; error?: string };
    if (!resp.ok) {
      setStatusMsg(data.error || 'Import failed');
      return;
    }
    setStatusMsg(`Imported ${data.importedCount} verified verses into ${importTransName}.`);
    setShowImport(false);
    setImportContent('');
    await onRefreshState();
  }

  return (
    <div className="space-y-5">
      {/* Verified Scripture Search Bar */}
      <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white inline-flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-[#D4A853]" />
              Verified Bible Library ({installedBibles.length || translations.length} Installed Offline)
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {installedBibles.length > 0
                ? `${installedBibles.length} full Bibles (${totalOfflineVerses.toLocaleString()} verses) are already installed offline — ready to search and project with no import needed.`
                : 'All projected scripture text is retrieved verbatim from local offline Bibles — never AI-synthesized.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleDualTranslation}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap ${
                dualTranslationEnabled
                  ? 'bg-[#D4A853] text-[#0B0D11] border-[#D4A853]'
                  : 'bg-[#0B0D11] text-neutral-300 border-white/10'
              }`}
            >
              Parallel Translations: {dualTranslationEnabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => setShowOfflinePacks(!showOfflinePacks)}
              className="px-3 py-1.5 rounded-md bg-emerald-950/35 hover:bg-emerald-900/40 border border-emerald-500/35 text-xs text-emerald-100 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              Offline Bibles ({installedBibles.length || translations.length} Ready)
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            searchBible();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5"
        >
          <div className="md:col-span-6 relative">
            <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Enter reference or spoken phrase (e.g. "Romans eight twenty-eight" or "we walk by faith")'
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md pl-8 pr-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4A853]"
            />
          </div>
          <div className="md:col-span-2">
            <select
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white"
            >
              {installedBibles.length > 0 ? (
                <>
                  <optgroup label={`Installed Offline (${installedBibles.length})`}>
                    {installedBibles.map((b) => (
                      <option key={b.code} value={b.code}>
                        Primary: {b.code}
                      </option>
                    ))}
                  </optgroup>
                  {licensedBibles.length > 0 && (
                    <optgroup label="Licensed (Optional / Fallback)">
                      {licensedBibles.map((b) => (
                        <option key={b.code} value={b.code}>
                          Primary: {b.code}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </>
              ) : (
                translations.map((t) => (
                  <option key={t} value={t}>
                    Primary: {t}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              value={secondaryTranslation}
              onChange={(e) => setSecondaryTranslation(e.target.value)}
              className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white"
            >
              {installedBibles.length > 0 ? (
                <>
                  <optgroup label={`Installed Offline (${installedBibles.length})`}>
                    {installedBibles.map((b) => (
                      <option key={b.code} value={b.code}>
                        Parallel: {b.code}
                      </option>
                    ))}
                  </optgroup>
                  {licensedBibles.length > 0 && (
                    <optgroup label="Licensed (Optional / Fallback)">
                      {licensedBibles.map((b) => (
                        <option key={b.code} value={b.code}>
                          Parallel: {b.code}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </>
              ) : (
                translations.map((t) => (
                  <option key={t} value={t}>
                    Parallel: {t}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full py-2 px-4 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-xs font-semibold"
            >
              Search Scripture
            </button>
          </div>
        </form>

        {/* Quick Book Jump Chips */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {books.slice(0, 14).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => {
                const q = `${b} 1:1`;
                setQuery(q);
                searchBible(q, translation);
              }}
              className="px-2.5 py-1 rounded text-[11px] bg-[#0B0D11] hover:bg-white/10 text-neutral-300 border border-white/8"
            >
              {b}
            </button>
          ))}
        </div>

        {statusMsg && <p className="text-xs text-[#D4A853]">{statusMsg}</p>}
      </section>

      {showOfflinePacks && (
        <section className="bg-[#12151D] border border-emerald-500/35 rounded-lg p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Installed Offline ({installedBibles.length} Ready — No Import Needed)
              </h3>
              <p className="text-xs text-neutral-400">
                All {installedBibles.length} public-domain and open-licensed Bibles ({totalOfflineVerses.toLocaleString()} verses total) are built directly into the app for instant offline projection. Click Use on any translation to search it immediately.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowOfflinePacks(false)}
              className="text-xs text-neutral-400 hover:text-white shrink-0"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
            {installedBibles.map((item) => {
              const isActive = translation === item.code;
              return (
                <div
                  key={item.code}
                  className={`bg-[#0B0D11] border rounded-md p-2.5 flex items-center justify-between gap-2 ${
                    isActive ? 'border-[#D4A853]/70' : 'border-white/10'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {item.code} · {item.language}
                    </p>
                    <p className="text-[11px] text-neutral-400 truncate">{item.name}</p>
                    <p className="text-[10px] font-mono-tabular text-emerald-400">
                      Installed · {item.cachedVerseCount.toLocaleString()} verses
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTranslation(item.code);
                      if (query.trim()) void searchBible(query, item.code);
                      setStatusMsg(`Switched search translation to ${item.code} (installed offline).`);
                    }}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold shrink-0 ${
                      isActive
                        ? 'bg-[#D4A853] text-[#0B0D11]'
                        : 'bg-white/10 hover:bg-white/15 text-white'
                    }`}
                  >
                    {isActive ? 'Active' : 'Use'}
                  </button>
                </div>
              );
            })}
          </div>

          {licensedBibles.length > 0 && (
            <div className="border-t border-white/10 pt-3 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowLicensedSection(!showLicensedSection)}
                className="w-full flex items-center justify-between text-left text-xs text-neutral-300 hover:text-white"
              >
                <span className="font-medium">
                  Licensed Translations (Optional — Bring Your Own File · {licensedBibles.length})
                </span>
                {showLicensedSection ? (
                  <ChevronUp className="w-4 h-4 text-neutral-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-neutral-400" />
                )}
              </button>
              {showLicensedSection && (
                <>
                  <p className="text-[11px] text-neutral-400">
                    Publisher-copyrighted editions cannot be pre-bundled without a license. Selecting one automatically falls back to the closest installed offline Bible (such as BSB, WEB, MKJV, ASV, T4T, or FBV), or you can load your church&apos;s licensed file below.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {licensedBibles.map((item) => (
                      <div
                        key={item.code}
                        className="bg-[#0B0D11] border border-white/8 rounded-md p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-neutral-200 truncate">
                            {item.code} · {item.language}
                          </p>
                          <p className="text-[11px] text-neutral-500 truncate">{item.name}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setImportTransName(item.code);
                            setImportFileName(null);
                            setShowImport(true);
                          }}
                          className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-neutral-300 text-[10px] shrink-0"
                        >
                          Load File
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {showImport && (
        <form
          onSubmit={handleImport}
          className="bg-[#12151D] border border-[#D4A853]/40 rounded-lg p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Load Licensed Bible File (USFM / OSIS / CSV / JSON)</h3>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json,.usfm,.sfm,.osis,.xml,.txt"
                onChange={handleSelectImportFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-white inline-flex items-center gap-1.5"
              >
                <FileUp className="w-3.5 h-3.5 text-[#D4A853]" />
                {importFileName ? `File: ${importFileName}` : 'Choose File from PC'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={importFormat}
              onChange={(e) => setImportFormat(e.target.value as 'json' | 'csv' | 'usfm' | 'osis')}
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            >
              <option value="csv">CSV (Book,Chapter,Verse,Text)</option>
              <option value="usfm">USFM (\id, \c, \v)</option>
              <option value="osis">OSIS XML (&lt;verse osisID=...&gt;)</option>
              <option value="json">JSON Array</option>
            </select>
            <input
              type="text"
              value={importTransName}
              onChange={(e) => setImportTransName(e.target.value)}
              placeholder="Translation Code (e.g. NIV, ESV, NLT, AMP)"
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
          </div>
          <textarea
            rows={4}
            required
            value={importContent}
            onChange={(e) => setImportContent(e.target.value)}
            placeholder='Choose a file above or paste USFM, OSIS XML, JSON, or CSV lines e.g.: John,3,16,"For God so loved the world..."'
            className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-tabular"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowImport(false);
                setImportFileName(null);
              }}
              className="px-3 py-1.5 text-xs text-neutral-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-[#D4A853] text-[#0B0D11] text-xs font-semibold"
            >
              Import Verses
            </button>
          </div>
        </form>
      )}

      {/* Search Results */}
      <section className="bg-[#12151D] border border-white/10 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Verified Passage Matches</h3>
          <span className="text-xs font-mono-tabular text-neutral-400">
            {results.length} results
          </span>
        </div>

        {results.length === 0 ? (
          <p className="text-xs text-neutral-500 py-8 text-center">
            Search by spoken reference (e.g. “Psalms 23:1”) or phrase (“all things work together for good”) across {translations.slice(0, 12).join(', ')}, and more.
          </p>
        ) : (
          <div className="divide-y divide-white/8">
            {results.map((v) => (
              <div
                key={`${v.translation}-${v.book}-${v.chapter}-${v.verse}`}
                className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1 max-w-3xl">
                  <div className="flex items-center gap-2 text-xs text-neutral-400">
                    <span className="font-semibold text-[#D4A853]">
                      {v.book} {v.chapter}:{v.verse}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{v.translation}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{Math.round(v.score * 100)}% match</span>
                  </div>
                  <p className="text-sm text-neutral-100 leading-relaxed">{v.text}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label="Previous verse"
                    onClick={() => stepVerse(v, -1)}
                    className="p-1.5 rounded bg-[#0B0D11] border border-white/10 text-neutral-300 hover:text-white"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next verse"
                    onClick={() => stepVerse(v, 1)}
                    className="p-1.5 rounded bg-[#0B0D11] border border-white/10 text-neutral-300 hover:text-white"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => projectVerse(v, 'preview')}
                    className="px-3 py-1.5 rounded text-xs bg-white/5 hover:bg-white/10 text-white border border-white/10"
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => projectVerse(v, 'live')}
                    className="px-3 py-1.5 rounded text-xs bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] font-semibold"
                  >
                    Go Live
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
