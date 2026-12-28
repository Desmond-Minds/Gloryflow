import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BibleTranslationCatalogItem,
  BibleVerseRecord,
  ProjectionSlide,
} from '../../shared/types.ts';
import { WorkspaceTileBoard, type WorkspaceTileConfig } from './WorkspaceTileBoard.tsx';

interface ScriptureViewProps {
  translations: string[];
  bibleCatalog: BibleTranslationCatalogItem[];
  books: string[];
  primaryTranslation?: string;
  dualTranslationEnabled: boolean;
  onToggleDualTranslation: () => Promise<void>;
  onProjectSlide: (slide: ProjectionSlide, target?: 'live' | 'preview') => Promise<void>;
  onRefreshState: () => Promise<void>;
  onBibleLibraryChanged?: (payload: {
    bibleTranslations?: string[];
    bibleCatalog?: BibleTranslationCatalogItem[];
    bibleBooks?: string[];
  }) => void;
  onSetActivePrimaryTranslation?: (code: string) => Promise<void>;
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
  onBibleLibraryChanged,
  onSetActivePrimaryTranslation,
}: ScriptureViewProps) {
  const [query, setQuery] = useState('John 3:16');
  const [translation, setTranslation] = useState(primaryTranslation || translations[0] || 'KJV');
  const [secondaryTranslation, setSecondaryTranslation] = useState('WEB');
  const prevPrimaryRef = useRef<string | undefined>(primaryTranslation);

  useEffect(() => {
    if (
      primaryTranslation &&
      primaryTranslation !== prevPrimaryRef.current &&
      translations.includes(primaryTranslation)
    ) {
      setTranslation(primaryTranslation);
    } else if (translations.length > 0 && !translations.includes(translation)) {
      setTranslation(primaryTranslation && translations.includes(primaryTranslation) ? primaryTranslation : translations[0]);
    }
    prevPrimaryRef.current = primaryTranslation;
  }, [primaryTranslation, translations, translation]);
  const [results, setResults] = useState<Array<BibleVerseRecord & { score: number }>>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');
  const [lastSearchedTranslation, setLastSearchedTranslation] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [showOfflinePacks, setShowOfflinePacks] = useState(false);
  const [importFormat, setImportFormat] = useState<
    'auto' | 'json' | 'xml' | 'csv' | 'tsv' | 'usfm' | 'osis' | 'txt'
  >('auto');
  const [importTransName, setImportTransName] = useState('NIV');
  const [importContent, setImportContent] = useState('');
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importFileMeta, setImportFileMeta] = useState<{ name: string; sizeBytes: number } | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editNewCode, setEditNewCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editLanguage, setEditLanguage] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [isDeletingCode, setIsDeletingCode] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'success' | 'error'>('info');
  const [selectedBook, setSelectedBook] = useState<string>('John');
  const [selectedChapter, setSelectedChapter] = useState<number>(3);
  const [selectedVerse, setSelectedVerse] = useState<number>(16);
  const [chapterVerseCounts, setChapterVerseCounts] = useState<number[]>([51, 25, 36]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedFileRef = useRef<File | null>(null);
  const resultsSectionRef = useRef<HTMLElement | null>(null);
  const chapterCacheRef = useRef<Map<string, number[]>>(new Map());
  const didInitSearchRef = useRef(false);

  // Keep Book/Chapter/Verse dropdown limits synced to the active translation & book
  useEffect(() => {
    let cancelled = false;
    const cacheKey = `${translation.toUpperCase()}|${selectedBook}`;
    const cached = chapterCacheRef.current.get(cacheKey);
    if (cached && cached.length > 0) {
      setChapterVerseCounts(cached);
      setSelectedChapter((prev) => (prev > cached.length ? 1 : Math.max(1, prev)));
      return;
    }

    void fetch(
      `/api/bible/chapters?book=${encodeURIComponent(selectedBook)}&translation=${encodeURIComponent(translation)}`
    )
      .then(async (resp) => {
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as { chapters?: number[] };
        if (!cancelled && Array.isArray(json.chapters) && json.chapters.length > 0) {
          chapterCacheRef.current.set(cacheKey, json.chapters);
          setChapterVerseCounts(json.chapters);
          setSelectedChapter((prev) => (prev > json.chapters!.length ? 1 : Math.max(1, prev)));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedBook, translation]);

  const maxChapter = Math.max(1, chapterVerseCounts.length);
  const safeChapter = Math.min(Math.max(1, selectedChapter), maxChapter);
  const maxVerse = Math.max(1, chapterVerseCounts[safeChapter - 1] || 31);
  const safeVerse = selectedVerse === 0 ? 0 : Math.min(Math.max(1, selectedVerse), maxVerse);

  useEffect(() => {
    if (selectedVerse > maxVerse) {
      setSelectedVerse(1);
    }
  }, [maxVerse, selectedVerse]);

  function formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
  }

  const { installedBibles, uploadedBibles, builtInBibles, totalOfflineVerses } = useMemo(() => {
    const uploaded = bibleCatalog.filter((b) => b.isUserUploaded && b.cachedVerseCount > 0);
    const builtIn = bibleCatalog.filter((b) => !b.isUserUploaded && b.cachedVerseCount > 0);
    const installed = [...uploaded, ...builtIn];
    const total = installed.reduce((sum, b) => sum + b.cachedVerseCount, 0);
    return {
      installedBibles: installed,
      uploadedBibles: uploaded,
      builtInBibles: builtIn,
      totalOfflineVerses: total,
    };
  }, [bibleCatalog]);

  const targetIsUploaded = useMemo(() => {
    const clean = importTransName.trim().toLowerCase();
    return Boolean(clean && uploadedBibles.some((b) => b.code.toLowerCase() === clean));
  }, [importTransName, uploadedBibles]);

  async function searchBible(
    q = query,
    t = translation,
    opts?: { collapseDrawers?: boolean; scrollToResults?: boolean; silent?: boolean }
  ): Promise<Array<BibleVerseRecord & { score: number }>> {
    const cleanQ = q.trim();
    if (!cleanQ) {
      if (!opts?.silent) {
        setStatusTone('info');
        setStatusMsg('Enter a scripture reference (e.g. John 3:16), book name (e.g. Genesis), or phrase to search.');
      }
      return [];
    }

    if (opts?.collapseDrawers) {
      setShowOfflinePacks(false);
      setShowImport(false);
    }

    setIsSearching(true);
    try {
      const resp = await fetch('/api/bible/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: cleanQ, translation: t }),
      });
      const rawText = await resp.text();
      let data: { results?: Array<BibleVerseRecord & { score: number }>; error?: string } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { error: `Unexpected server response (HTTP ${resp.status}).` };
      }

      if (!resp.ok) {
        const errMsg = data.error || `Scripture search failed (HTTP ${resp.status}).`;
        if (!opts?.silent) {
          setStatusTone('error');
          setStatusMsg(errMsg);
        }
        return [];
      }

      const matched = data.results || [];
      setResults(matched);
      setHasSearched(true);
      setLastSearchedQuery(cleanQ);
      setLastSearchedTranslation(t);

      if (!opts?.silent) {
        if (matched.length === 0) {
          setStatusTone('info');
          setStatusMsg(
            `No verses matched "${cleanQ}" in ${t}. Try another reference (e.g. "Genesis 1:1"), shorter phrase, or switch translation.`
          );
        } else {
          setStatusTone('success');
          setStatusMsg(
            `Found ${matched.length} ${matched.length === 1 ? 'verse' : 'verses'} for "${cleanQ}" in ${t}.`
          );
        }
      }

      if (opts?.scrollToResults) {
        requestAnimationFrame(() => {
          resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      return matched;
    } catch (err) {
      if (!opts?.silent) {
        setStatusTone('error');
        setStatusMsg(
          err instanceof Error
            ? `Scripture search error: ${err.message}`
            : 'Could not reach the scripture search service. Please try again.'
        );
      }
      return [];
    } finally {
      setIsSearching(false);
    }
  }

  useEffect(() => {
    if (didInitSearchRef.current) return;
    didInitSearchRef.current = true;
    if (query.trim()) {
      void searchBible(query, translation, { silent: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSelectImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setShowImport(true);

    const lowerName = file.name.toLowerCase();
    const blockedExts = [
      '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp3', '.mp4', '.wav',
      '.exe', '.dll', '.zip', '.7z', '.rar', '.pdf', '.sqlite', '.sqlite3', '.db', '.bblx',
    ];
    if (blockedExts.some((bx) => lowerName.endsWith(bx))) {
      selectedFileRef.current = null;
      setImportFileMeta(null);
      setImportFileName(null);
      const msg = `${file.name} is not a text-based Bible format. Please upload JSON, XML (OSIS / Zefania / USX / OpenSong), USFM, CSV, TSV, or TXT.`;
      setImportError(msg);
      setStatusTone('error');
      setStatusMsg(msg);
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      selectedFileRef.current = null;
      setImportFileMeta(null);
      setImportFileName(null);
      const msg = `${file.name} (${formatFileSize(file.size)}) exceeds the 50 MB upload limit.`;
      setImportError(msg);
      setStatusTone('error');
      setStatusMsg(msg);
      return;
    }

    // Check only the first 4 KB for binary null bytes so large files never freeze the browser
    const headText = await file.slice(0, 4096).text();
    if (headText.includes('\u0000')) {
      selectedFileRef.current = null;
      setImportFileMeta(null);
      setImportFileName(null);
      const msg = `${file.name} appears to be a binary file. Please convert it to JSON, XML (OSIS/Zefania/USX), USFM, CSV, TSV, or TXT first.`;
      setImportError(msg);
      setStatusTone('error');
      setStatusMsg(msg);
      return;
    }

    const ext = lowerName.split('.').pop() || '';
    if (ext === 'json') setImportFormat('json');
    else if (ext === 'osis') setImportFormat('osis');
    else if (ext === 'xml' || ext === 'usx' || ext === 'zefania') setImportFormat('xml');
    else if (ext === 'usfm' || ext === 'sfm') setImportFormat('usfm');
    else if (ext === 'tsv') setImportFormat('tsv');
    else if (ext === 'csv') setImportFormat('csv');
    else setImportFormat('auto');

    // Auto-suggest translation code from filename (e.g. NIV.json -> NIV, NKJV_bible.xml -> NKJV)
    const baseName = file.name.replace(/\.[^.]+$/, '');
    const codeGuess = baseName.match(
      /\b(NIV|NKJV|ESV|NLT|NASB|CSB|HCSB|AMP|MSG|NRSV|RSV|KJV|WEB|ASV|BSB|NET|YLT|GNT|CEV|GNB|TPT|LB|ERV|CJB|NCV)\b/i
    );
    if (codeGuess) {
      setImportTransName(codeGuess[1].toUpperCase());
    } else if (/^[a-z0-9_-]{2,12}$/i.test(baseName)) {
      setImportTransName(baseName.toUpperCase());
    }

    selectedFileRef.current = file;
    setImportFileName(file.name);
    setImportFileMeta({ name: file.name, sizeBytes: file.size });
    if (file.size <= 20 * 1024) {
      const preview = await file.text();
      setImportContent(preview);
    } else {
      // Avoid dumping multi-MB files into a controlled textarea (prevents React lag/freeze)
      setImportContent('');
    }
    setStatusTone('info');
    setStatusMsg(
      `Ready: ${file.name} (${formatFileSize(file.size)}). Confirm the translation code and click "Import & Add to Offline Library".`
    );
  }

  async function projectVerse(v: BibleVerseRecord, target: 'live' | 'preview') {
    const baseSubtitle = `${v.book} ${v.chapter}:${v.verse} · ${v.translation}`;
    const baseSlide: ProjectionSlide = {
      id: `slide-bib-${v.book}-${v.chapter}-${v.verse}-${Date.now()}`,
      type: 'scripture',
      title: `${v.book} ${v.chapter}:${v.verse}`,
      body: v.text,
      subtitle: baseSubtitle,
      themeId: 'theme-scripture',
      verifiedSource: `Verified Bible Store (${v.translation})`,
      confidence: 1.0,
      timestamp: new Date().toISOString(),
    };

    // Fire projection immediately (<10ms optimistic stage update)
    const primaryPromise = onProjectSlide(baseSlide, target);

    // If dual translation is enabled, hydrate secondary text without blocking the initial Go Live click
    if (dualTranslationEnabled && secondaryTranslation !== v.translation) {
      void fetch('/api/bible/passage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          book: v.book,
          chapter: v.chapter,
          verseStart: v.verse,
          verseEnd: v.verse,
          translation: secondaryTranslation,
          target: 'lookup',
          pinManual: false,
        }),
      })
        .then(async (resp) => {
          if (!resp.ok) return;
          const data = (await resp.json()) as { passage?: { combinedText: string } };
          if (data.passage?.combinedText) {
            await onProjectSlide(
              {
                ...baseSlide,
                id: `${baseSlide.id}-dual`,
                secondaryBody: data.passage.combinedText,
                subtitle: `${v.book} ${v.chapter}:${v.verse} · ${v.translation} / ${secondaryTranslation}`,
              },
              target
            );
          }
        })
        .catch(() => {});
    }

    await primaryPromise;
  }

  async function stepVerse(v: BibleVerseRecord, delta: number) {
    const nextVerseNum = Math.max(1, v.verse + delta);
    const q = `${v.book} ${v.chapter}:${nextVerseNum}`;
    setQuery(q);
    setSelectedBook(v.book);
    setSelectedChapter(v.chapter);
    setSelectedVerse(nextVerseNum);
    const matched = await searchBible(q, translation, { silent: true });
    if (matched[0]) {
      await projectVerse(matched[0], 'live');
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    const cleanCode = importTransName.trim();
    if (!cleanCode) {
      setImportError('Please enter a translation code (for example: NIV, NKJV, ESV, AMP).');
      return;
    }
    const selectedFile = selectedFileRef.current;
    if (!selectedFile && !importContent.trim()) {
      setImportError('Please choose a Bible file from your computer or paste Bible content first.');
      return;
    }

    setIsImporting(true);
    setImportError(null);
    try {
      let resp: Response;
      if (selectedFile) {
        const qs = new URLSearchParams({
          format: importFormat,
          translationName: cleanCode,
          fileName: selectedFile.name,
        });
        if (replaceExisting) qs.set('replace', 'true');
        resp = await fetch(`/api/bible/import-raw?${qs.toString()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          body: selectedFile,
        });
      } else {
        resp = await fetch('/api/bible/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            format: importFormat,
            translationName: cleanCode,
            content: importContent,
            fileName: importFileName || undefined,
            replace: replaceExisting,
          }),
        });
      }

      const rawText = await resp.text();
      let data: {
        importedCount?: number;
        detectedFormat?: string;
        replaced?: boolean;
        translationName?: string;
        translations?: string[];
        bibleCatalog?: BibleTranslationCatalogItem[];
        books?: string[];
        error?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {
          error:
            resp.status === 413
              ? 'File is too large for upload (limit is 50 MB).'
              : `Server returned an unexpected response (HTTP ${resp.status}).`,
        };
      }

      if (!resp.ok) {
        const errMsg = data.error || `Import failed (HTTP ${resp.status}).`;
        setImportError(errMsg);
        setStatusTone('error');
        setStatusMsg(errMsg);
        return;
      }

      const savedCode = data.translationName || cleanCode;
      const updatedInstalledCount = data.bibleCatalog
        ? data.bibleCatalog.filter((b) => b.cachedVerseCount > 0 || b.isUserUploaded).length
        : installedBibles.length + 1;

      chapterCacheRef.current.clear();
      if (data.translations || data.bibleCatalog || data.books) {
        onBibleLibraryChanged?.({
          bibleTranslations: data.translations,
          bibleCatalog: data.bibleCatalog,
          bibleBooks: data.books,
        });
      }
      setTranslation(savedCode);
      void onRefreshState();

      setShowImport(false);
      setShowOfflinePacks(true);
      setReplaceExisting(false);
      selectedFileRef.current = null;
      setImportFileMeta(null);
      setImportContent('');
      setImportFileName(null);
      setImportError(null);
      setStatusTone('success');
      setStatusMsg(
        `${data.replaced ? 'Replaced' : 'Added'} ${savedCode} (${(data.importedCount || 0).toLocaleString()} verses${
          data.detectedFormat ? `, ${data.detectedFormat.toUpperCase()}` : ''
        }) in Offline Bible Library — ${updatedInstalledCount} Installed Offline & ready in all Bible pickers.`
      );
    } catch (err) {
      const errMsg =
        err instanceof Error ? `Upload failed: ${err.message}` : 'Upload failed due to a network error.';
      setImportError(errMsg);
      setStatusTone('error');
      setStatusMsg(errMsg);
    } finally {
      setIsImporting(false);
    }
  }

  function startEditUploaded(item: BibleTranslationCatalogItem) {
    setConfirmDeleteCode(null);
    setEditingCode(item.code);
    setEditNewCode(item.code);
    setEditName(item.name);
    setEditLanguage(item.language);
  }

  function startReplaceUploaded(item: BibleTranslationCatalogItem) {
    setEditingCode(null);
    setConfirmDeleteCode(null);
    setImportTransName(item.code);
    setReplaceExisting(true);
    setImportError(null);
    setImportFileMeta(null);
    setImportFileName(null);
    setImportContent('');
    selectedFileRef.current = null;
    setShowImport(true);
    setStatusTone('info');
    setStatusMsg(
      `Replace mode active for ${item.code}. Choose your corrected Bible file and click "Replace Offline Bible".`
    );
  }

  async function handleSaveEditUploaded(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCode) return;
    setIsSavingEdit(true);
    try {
      const resp = await fetch(`/api/bible/uploaded/${encodeURIComponent(editingCode)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newCode: editNewCode.trim(),
          name: editName.trim(),
          language: editLanguage.trim(),
        }),
      });
      const data = (await resp.json()) as {
        updated?: { code: string; name: string; language: string };
        translations?: string[];
        bibleCatalog?: BibleTranslationCatalogItem[];
        books?: string[];
        error?: string;
      };
      if (!resp.ok) {
        setStatusTone('error');
        setStatusMsg(data.error || 'Could not update uploaded Bible.');
        return;
      }
      const nextCode = data.updated?.code || editNewCode.trim();
      chapterCacheRef.current.clear();
      if (data.translations || data.bibleCatalog || data.books) {
        onBibleLibraryChanged?.({
          bibleTranslations: data.translations,
          bibleCatalog: data.bibleCatalog,
          bibleBooks: data.books,
        });
      }
      if (translation.toLowerCase() === editingCode.toLowerCase()) {
        setTranslation(nextCode);
      }
      setEditingCode(null);
      void onRefreshState();
      setStatusTone('success');
      setStatusMsg(`Updated uploaded offline Bible "${nextCode}".`);
    } catch (err) {
      setStatusTone('error');
      setStatusMsg(err instanceof Error ? err.message : 'Failed to update uploaded Bible.');
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleDeleteUploaded(code: string) {
    setIsDeletingCode(code);
    try {
      const resp = await fetch(`/api/bible/uploaded/${encodeURIComponent(code)}`, {
        method: 'DELETE',
      });
      const data = (await resp.json()) as {
        deletedCode?: string;
        removedVerses?: number;
        translations?: string[];
        bibleCatalog?: BibleTranslationCatalogItem[];
        books?: string[];
        error?: string;
      };
      if (!resp.ok) {
        setStatusTone('error');
        setStatusMsg(data.error || 'Failed to delete uploaded Bible.');
        return;
      }
      chapterCacheRef.current.clear();
      if (data.translations || data.bibleCatalog || data.books) {
        onBibleLibraryChanged?.({
          bibleTranslations: data.translations,
          bibleCatalog: data.bibleCatalog,
          bibleBooks: data.books,
        });
      }
      if (translation.toLowerCase() === code.toLowerCase()) {
        setTranslation('KJV');
      }
      setConfirmDeleteCode(null);
      if (editingCode?.toLowerCase() === code.toLowerCase()) {
        setEditingCode(null);
      }
      void onRefreshState();
      const remaining = data.bibleCatalog
        ? data.bibleCatalog.filter((b) => b.cachedVerseCount > 0 || b.isUserUploaded).length
        : Math.max(0, installedBibles.length - 1);
      setStatusTone('success');
      setStatusMsg(
        `Deleted uploaded Bible "${data.deletedCode || code}" (${(data.removedVerses || 0).toLocaleString()} verses removed) — ${remaining} Installed Offline.`
      );
    } catch (err) {
      setStatusTone('error');
      setStatusMsg(err instanceof Error ? err.message : 'Failed to delete uploaded Bible.');
    } finally {
      setIsDeletingCode(null);
    }
  }

  const tiles: WorkspaceTileConfig[] = [
    {
      id: 'bible-search',
      title: `Verified Bible Library (${installedBibles.length || translations.length} Installed Offline)`,
      icon: <BookMarked className="w-4 h-4 text-[#D4A853]" />,
      headerActions: (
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
            onClick={() => setShowImport((v) => !v)}
            className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5 text-[#D4A853]" />
            Upload Bible File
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
      ),
      content: (
        <div className="space-y-4">
          <p className="text-xs text-neutral-400">
            {installedBibles.length > 0
              ? `${installedBibles.length} full Bibles (${totalOfflineVerses.toLocaleString()} verses) are already installed offline — ready to search and project with no import needed.`
              : 'All projected scripture text is retrieved verbatim from local offline Bibles — never AI-synthesized.'}
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void searchBible(query, translation, { collapseDrawers: true, scrollToResults: true });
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
                onChange={(e) => {
                  const nextTrans = e.target.value;
                  setTranslation(nextTrans);
                  if (query.trim()) {
                    void searchBible(query, nextTrans);
                  }
                }}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white"
              >
                {installedBibles.length > 0 ? (
                  <>
                    {uploadedBibles.length > 0 && (
                      <optgroup label={`Uploaded Offline (${uploadedBibles.length})`}>
                        {uploadedBibles.map((b) => (
                          <option key={b.code} value={b.code}>
                            Primary: {b.code}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={`Built-in Offline (${builtInBibles.length})`}>
                      {builtInBibles.map((b) => (
                        <option key={b.code} value={b.code}>
                          Primary: {b.code}
                        </option>
                      ))}
                    </optgroup>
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
                    {uploadedBibles.length > 0 && (
                      <optgroup label={`Uploaded Offline (${uploadedBibles.length})`}>
                        {uploadedBibles.map((b) => (
                          <option key={b.code} value={b.code}>
                            Parallel: {b.code}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={`Built-in Offline (${builtInBibles.length})`}>
                      {builtInBibles.map((b) => (
                        <option key={b.code} value={b.code}>
                          Parallel: {b.code}
                        </option>
                      ))}
                    </optgroup>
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
                disabled={isSearching}
                className="w-full py-2 px-4 rounded-md bg-[#D4A853] hover:bg-[#e1b96b] disabled:opacity-60 text-[#0B0D11] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isSearching ? 'Searching…' : 'Search Scripture'}
              </button>
            </div>
          </form>

          {/* Book, Chapter & Verse Dropdown Selectors */}
          <div className="grid grid-cols-2 md:grid-cols-12 gap-2.5 items-end pt-0.5">
            <div className="col-span-2 md:col-span-5">
              <label className="block text-[10px] text-neutral-400 mb-1">
                Book <span className="text-neutral-500">({books.length || 66})</span>
              </label>
              <select
                aria-label="Select Bible book"
                value={selectedBook}
                onChange={(e) => {
                  const nextBook = e.target.value;
                  setSelectedBook(nextBook);
                  setSelectedChapter(1);
                  setSelectedVerse(1);
                  const nextQuery = `${nextBook} 1:1`;
                  setQuery(nextQuery);
                  void searchBible(nextQuery, translation, { collapseDrawers: true });
                }}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#D4A853]"
              >
                {(books.length > 0 ? books : ['Genesis', 'Psalms', 'John', 'Romans', 'Revelation']).map(
                  (bk) => (
                    <option key={bk} value={bk}>
                      {bk}
                    </option>
                  )
                )}
              </select>
            </div>
            <div className="col-span-1 md:col-span-2">
              <label className="block text-[10px] text-neutral-400 mb-1">
                Chapter <span className="text-neutral-500">({maxChapter})</span>
              </label>
              <select
                aria-label="Select chapter"
                value={safeChapter}
                onChange={(e) => {
                  const nextChap = Number(e.target.value);
                  setSelectedChapter(nextChap);
                  const nextVerse = selectedVerse === 0 ? 0 : 1;
                  setSelectedVerse(nextVerse);
                  const nextQuery =
                    nextVerse === 0 ? `${selectedBook} ${nextChap}` : `${selectedBook} ${nextChap}:${nextVerse}`;
                  setQuery(nextQuery);
                  void searchBible(nextQuery, translation, { collapseDrawers: true });
                }}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white font-mono-tabular focus:outline-none focus:border-[#D4A853]"
              >
                {Array.from({ length: maxChapter }, (_, idx) => idx + 1).map((c) => (
                  <option key={c} value={c}>
                    Chapter {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-1 md:col-span-3">
              <label className="block text-[10px] text-neutral-400 mb-1">
                Verse <span className="text-neutral-500">(1–{maxVerse})</span>
              </label>
              <select
                aria-label="Select verse"
                value={safeVerse}
                onChange={(e) => {
                  const nextVerse = Number(e.target.value);
                  setSelectedVerse(nextVerse);
                  const nextQuery =
                    nextVerse === 0
                      ? `${selectedBook} ${safeChapter}`
                      : `${selectedBook} ${safeChapter}:${nextVerse}`;
                  setQuery(nextQuery);
                  void searchBible(nextQuery, translation, { collapseDrawers: true });
                }}
                className="w-full bg-[#0B0D11] border border-white/10 rounded-md px-2.5 py-2 text-xs text-white font-mono-tabular focus:outline-none focus:border-[#D4A853]"
              >
                <option value={0}>All verses (1–{maxVerse})</option>
                {Array.from({ length: maxVerse }, (_, idx) => idx + 1).map((v) => (
                  <option key={v} value={v}>
                    Verse {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 md:col-span-2">
              <button
                type="button"
                disabled={isSearching}
                onClick={() => {
                  const nextQuery =
                    safeVerse === 0
                      ? `${selectedBook} ${safeChapter}`
                      : `${selectedBook} ${safeChapter}:${safeVerse}`;
                  setQuery(nextQuery);
                  void searchBible(nextQuery, translation, {
                    collapseDrawers: true,
                    scrollToResults: true,
                  });
                }}
                className="w-full py-2 px-3 rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-60 border border-white/15 text-xs font-medium text-white cursor-pointer"
              >
                Open Passage
              </button>
            </div>
          </div>

          {/* Quick Book Jump Chips */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {books.slice(0, 14).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  const q = `${b} 1:1`;
                  setSelectedBook(b);
                  setSelectedChapter(1);
                  setSelectedVerse(1);
                  setQuery(q);
                  void searchBible(q, translation, { collapseDrawers: true, scrollToResults: true });
                }}
                className="px-2.5 py-1 rounded text-[11px] bg-[#0B0D11] hover:bg-white/10 text-neutral-300 border border-white/8"
              >
                {b}
              </button>
            ))}
          </div>

          {statusMsg && (
            <div
              className={`text-xs rounded-md px-3 py-2 border flex items-start gap-2 ${
                statusTone === 'success'
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                  : statusTone === 'error'
                  ? 'bg-red-950/40 border-red-500/40 text-red-200'
                  : 'bg-[#0B0D11] border-[#D4A853]/30 text-[#D4A853]'
              }`}
            >
              {statusTone === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
              ) : statusTone === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
              ) : null}
              <span>{statusMsg}</span>
            </div>
          )}
        </div>
      ),
    },
    {
      id: 'offline-packs',
      title: `Installed Offline (${installedBibles.length} Ready — No Import Needed)`,
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-400" />,
      accentBorderClass: 'border-emerald-500/35',
      hidden: !showOfflinePacks,
      headerActions: (
        <button
          type="button"
          onClick={() => setShowOfflinePacks(false)}
          className="text-xs text-neutral-400 hover:text-white shrink-0"
        >
          Close
        </button>
      ),
      content: (
        <div className="space-y-4">
          <p className="text-xs text-neutral-400">
            All {installedBibles.length} public-domain and open-licensed Bibles ({totalOfflineVerses.toLocaleString()} verses total) are built directly into the app for instant offline projection. Click Use on any translation to search it immediately.
          </p>

          {uploadedBibles.length > 0 && (
            <div className="bg-[#0B0D11]/80 border border-[#D4A853]/35 rounded-md p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#D4A853]">
                  Uploaded Offline Bibles ({uploadedBibles.length}) — Edit, Replace File, or Delete
                </p>
              </div>
              <div className="space-y-2">
                {uploadedBibles.map((item) => {
                  const isActive = translation === item.code;
                  const isEditing = editingCode === item.code;
                  const isConfirmingDelete = confirmDeleteCode === item.code;
                  const isDeleting = isDeletingCode === item.code;
                  return (
                    <div
                      key={item.code}
                      className={`bg-[#12151D] border rounded-md p-2.5 space-y-2 ${
                        isActive ? 'border-[#D4A853]/70' : 'border-white/10'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {item.code} · {item.language}
                          </p>
                          <p className="text-[11px] text-neutral-400 truncate">{item.name}</p>
                          <p className="text-[10px] font-mono-tabular text-emerald-400">
                            Uploaded Offline · {item.cachedVerseCount.toLocaleString()} verses
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setTranslation(item.code);
                              if (query.trim()) void searchBible(query, item.code);
                              setStatusTone('info');
                              setStatusMsg(`Switched search translation to ${item.code} (uploaded offline).`);
                            }}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                              isActive
                                ? 'bg-[#D4A853] text-[#0B0D11]'
                                : 'bg-white/10 hover:bg-white/15 text-white'
                            }`}
                          >
                            {isActive ? 'Active' : 'Use'}
                          </button>
                          {onSetActivePrimaryTranslation && (
                            <button
                              type="button"
                              onClick={async () => {
                                setTranslation(item.code);
                                await onSetActivePrimaryTranslation(item.code);
                                setStatusTone('success');
                                setStatusMsg(
                                  `${item.code} is now the active Live & Bible Picker default across the app.`
                                );
                              }}
                              className={`px-2 py-1 rounded text-[11px] font-medium border ${
                                primaryTranslation?.toLowerCase() === item.code.toLowerCase()
                                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                                  : 'bg-white/5 hover:bg-white/15 border-white/10 text-neutral-200'
                              }`}
                            >
                              {primaryTranslation?.toLowerCase() === item.code.toLowerCase()
                                ? 'Live Default ✓'
                                : 'Set Live Default'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingCode(null) : startEditUploaded(item))}
                            title="Rename code or edit display name"
                            className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-neutral-200 text-[11px] inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3 text-[#D4A853]" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => startReplaceUploaded(item)}
                            title="Upload a new file to overwrite this Bible's verses"
                            className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-neutral-200 text-[11px] inline-flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3 text-emerald-400" />
                            Replace File
                          </button>
                          {isConfirmingDelete ? (
                            <>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => void handleDeleteUploaded(item.code)}
                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                {isDeleting && <Loader2 className="w-3 h-3 animate-spin" />}
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteCode(null)}
                                className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-neutral-300 text-[11px]"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCode(null);
                                setConfirmDeleteCode(item.code);
                              }}
                              title="Delete this uploaded offline Bible"
                              className="px-2 py-1 rounded bg-red-950/50 hover:bg-red-900/60 border border-red-500/35 text-red-200 text-[11px] inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3 text-red-400" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <form
                          onSubmit={handleSaveEditUploaded}
                          className="border-t border-white/10 pt-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                        >
                          <div className="sm:col-span-3">
                            <label className="block text-[10px] text-neutral-400 mb-1">
                              Translation Code
                            </label>
                            <input
                              type="text"
                              required
                              disabled={isSavingEdit}
                              value={editNewCode}
                              onChange={(e) => setEditNewCode(e.target.value)}
                              placeholder="e.g. NIV, NKJV"
                              className="w-full bg-[#0B0D11] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[10px] text-neutral-400 mb-1">
                              Display Name
                            </label>
                            <input
                              type="text"
                              disabled={isSavingEdit}
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="New International Version"
                              className="w-full bg-[#0B0D11] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] text-neutral-400 mb-1">
                              Language
                            </label>
                            <input
                              type="text"
                              disabled={isSavingEdit}
                              value={editLanguage}
                              onChange={(e) => setEditLanguage(e.target.value)}
                              placeholder="English"
                              className="w-full bg-[#0B0D11] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>
                          <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingEdit}
                              onClick={() => setEditingCode(null)}
                              className="px-2.5 py-1.5 rounded text-xs text-neutral-300 hover:text-white"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={isSavingEdit}
                              className="px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] disabled:opacity-60 text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1"
                            >
                              {isSavingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                              Save
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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
                      {item.isUserUploaded ? 'Uploaded Offline' : 'Installed'} · {item.cachedVerseCount.toLocaleString()} verses
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.isUserUploaded && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEditUploaded(item)}
                          title="Edit uploaded Bible"
                          aria-label={`Edit ${item.code}`}
                          className="p-1 rounded bg-white/8 hover:bg-white/15 text-neutral-300 hover:text-white"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCode(item.code)}
                          title="Delete uploaded Bible"
                          aria-label={`Delete ${item.code}`}
                          className="p-1 rounded bg-red-950/50 hover:bg-red-900/60 text-red-300 hover:text-red-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTranslation(item.code);
                        if (query.trim()) void searchBible(query, item.code);
                        setStatusTone('info');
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
                </div>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      id: 'import-bible',
      title: 'Upload Bible File (JSON / XML / OSIS / Zefania / USX / USFM / CSV / TSV / TXT)',
      icon: <FileUp className="w-4 h-4 text-[#D4A853]" />,
      accentBorderClass: 'border-[#D4A853]/40',
      hidden: !showImport,
      headerActions: (
        <button
          type="button"
          disabled={isImporting}
          onClick={() => fileInputRef.current?.click()}
          className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 disabled:opacity-50 border border-white/15 text-xs text-white inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <FileUp className="w-3.5 h-3.5 text-[#D4A853]" />
          {importFileMeta ? 'Change File' : 'Choose File from PC'}
        </button>
      ),
      content: (
        <form onSubmit={handleImport} className="space-y-3">
          <p className="text-[11px] text-neutral-400">
            Supports NIV, NKJV, ESV, NLT, AMP, or any licensed Bible up to 50 MB. Once imported, it is added directly to your Offline Bible Library.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.xml,.osis,.usx,.zefania,.usfm,.sfm,.csv,.tsv,.txt,application/json,application/xml,text/xml,text/csv,text/plain"
            onChange={handleSelectImportFile}
            className="hidden"
          />

          {importFileMeta && (
            <div className="flex items-center justify-between gap-2 bg-emerald-950/30 border border-emerald-500/35 rounded-md px-3 py-2 text-xs text-emerald-100">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate font-medium">{importFileMeta.name}</span>
                <span className="text-emerald-300/80 font-mono-tabular shrink-0">
                  ({formatFileSize(importFileMeta.sizeBytes)}) — ready to import
                </span>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => {
                  selectedFileRef.current = null;
                  setImportFileMeta(null);
                  setImportFileName(null);
                  setImportContent('');
                  setImportError(null);
                }}
                aria-label="Remove selected file"
                className="text-neutral-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {importError && (
            <div className="flex items-start gap-2 bg-red-950/45 border border-red-500/45 rounded-md px-3 py-2 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={importFormat}
              disabled={isImporting}
              onChange={(e) =>
                setImportFormat(
                  e.target.value as 'auto' | 'json' | 'xml' | 'csv' | 'tsv' | 'usfm' | 'osis' | 'txt'
                )
              }
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            >
              <option value="auto">Auto-detect format</option>
              <option value="json">JSON (flat, nested map, or chapters array)</option>
              <option value="xml">XML (OSIS / Zefania / USX / OpenSong / generic)</option>
              <option value="osis">OSIS XML (&lt;verse osisID=...&gt;)</option>
              <option value="usfm">USFM / SFM (\id, \c, \v)</option>
              <option value="csv">CSV (Book,Chapter,Verse,Text)</option>
              <option value="tsv">TSV (Tab-separated)</option>
              <option value="txt">Plain Text (Book Ch:Vs Text)</option>
            </select>
            <input
              type="text"
              value={importTransName}
              disabled={isImporting}
              onChange={(e) => setImportTransName(e.target.value)}
              placeholder="Translation Code (e.g. NIV, NKJV, ESV, NLT, AMP)"
              className="bg-[#0B0D11] border border-white/10 rounded px-3 py-1.5 text-xs text-white"
            />
          </div>

          {(!importFileMeta || importFileMeta.sizeBytes <= 20 * 1024) && (
            <textarea
              rows={4}
              value={importContent}
              disabled={isImporting}
              onChange={(e) => {
                setImportContent(e.target.value);
                if (selectedFileRef.current) {
                  selectedFileRef.current = null;
                  setImportFileMeta(null);
                }
              }}
              placeholder='Click "Choose File from PC" above or paste JSON, XML (OSIS/Zefania/USX), USFM, CSV, TSV, or TXT lines e.g.: John,3,16,"For God so loved the world..."'
              className="w-full bg-[#0B0D11] border border-white/10 rounded px-3 py-2 text-xs text-white font-mono-tabular"
            />
          )}

          {(targetIsUploaded || replaceExisting) && (
            <label className="flex items-center gap-2 text-xs text-amber-200 bg-amber-950/30 border border-amber-500/35 rounded-md px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                disabled={isImporting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="accent-[#D4A853]"
              />
              <span>
                Overwrite all existing verses in <strong>{importTransName.trim() || 'this translation'}</strong> (replaces previous upload instead of merging).
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-neutral-400">
              {isImporting
                ? 'Parsing, indexing, and saving to Offline Bible Library…'
                : importFileMeta
                ? `${replaceExisting ? 'Will replace' : 'Will save as'} offline pack "${importTransName.trim() || '?'}"`
                : 'Select a file above or paste Bible verses.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isImporting}
                onClick={() => {
                  setShowImport(false);
                  setReplaceExisting(false);
                  setImportFileName(null);
                  setImportFileMeta(null);
                  setImportError(null);
                  selectedFileRef.current = null;
                }}
                className="px-3 py-1.5 text-xs text-neutral-300 hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isImporting}
                className="px-4 py-1.5 rounded bg-[#D4A853] hover:bg-[#e1b96b] disabled:opacity-60 text-[#0B0D11] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isImporting
                  ? 'Uploading & Indexing…'
                  : replaceExisting
                  ? 'Replace Offline Bible'
                  : 'Import & Add to Offline Library'}
              </button>
            </div>
          </div>
        </form>
      ),
    },
    {
      id: 'passage-matches',
      title: 'Verified Passage Matches',
      icon: <Search className="w-4 h-4 text-[#D4A853]" />,
      subtitle: isSearching ? 'Searching…' : `${results.length} results`,
      content: (
        <section ref={resultsSectionRef} className="space-y-3">
          {isSearching && results.length === 0 ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-neutral-400">
              <Loader2 className="w-4 h-4 animate-spin text-[#D4A853]" />
              <span>Searching {translation}…</span>
            </div>
          ) : results.length === 0 ? (
            <p className="text-xs text-neutral-400 py-8 text-center">
              {hasSearched && lastSearchedQuery
                ? `No verses matched “${lastSearchedQuery}” in ${lastSearchedTranslation || translation}. Try another book, reference (e.g. “Genesis 1:1”), phrase, or switch the Primary translation.`
                : `Search by spoken reference (e.g. “Psalms 23:1”) or phrase (“all things work together for good”) across ${translations.slice(0, 12).join(', ')}, and more.`}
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
      ),
    },
  ];

  return (
    <WorkspaceTileBoard
      boardId="scripture-library"
      boardLabel="Scripture Library"
      gridClassName="grid grid-cols-1 gap-5"
      tiles={tiles}
    />
  );
}
