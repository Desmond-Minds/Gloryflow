import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  Radio,
  RotateCcw,
} from 'lucide-react';
import type { ManualScriptureReference, ServiceState } from '../../shared/types.ts';

interface ManualBibleNavigatorProps {
  serviceState: ServiceState;
  bibleBooks: string[];
  bibleTranslations: string[];
  pendingActions: Set<string>;
  onProjectManualPassage: (params: {
    book: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: string;
    target: 'preview' | 'live';
    pinManual?: boolean;
  }) => Promise<void>;
  onReturnManualRef: (
    target?: 'preview' | 'live',
    ref?: ManualScriptureReference,
    translation?: string
  ) => Promise<void>;
}

function formatManualLabel(ref: ManualScriptureReference): string {
  return ref.verseEnd > ref.verseStart
    ? `${ref.book} ${ref.chapter}:${ref.verseStart}–${ref.verseEnd}`
    : `${ref.book} ${ref.chapter}:${ref.verseStart}`;
}

export function ManualBibleNavigator({
  serviceState,
  bibleBooks,
  bibleTranslations,
  pendingActions,
  onProjectManualPassage,
  onReturnManualRef,
}: ManualBibleNavigatorProps) {
  const initialRef = serviceState.manualScriptureRef;
  const [translation, setTranslation] = useState<string>(
    initialRef?.translation || serviceState.primaryTranslation || bibleTranslations[0] || 'KJV'
  );
  useEffect(() => {
    if (bibleTranslations.length > 0 && !bibleTranslations.includes(translation)) {
      setTranslation(bibleTranslations[0]);
    }
  }, [bibleTranslations, translation]);
  const [book, setBook] = useState<string>(initialRef?.book || bibleBooks[0] || 'Genesis');
  const [chapter, setChapter] = useState<number>(initialRef?.chapter || 1);
  const [verseStart, setVerseStart] = useState<number>(initialRef?.verseStart || 1);
  const [verseEnd, setVerseEnd] = useState<number>(initialRef?.verseEnd || initialRef?.verseStart || 1);

  const [chapterVerseCounts, setChapterVerseCounts] = useState<number[]>([31]);
  const [previewText, setPreviewText] = useState<string>('');
  const [previewLabel, setPreviewLabel] = useState<string>('');
  const [previewFallback, setPreviewFallback] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState<'preview' | 'live' | 'return' | null>(null);

  const chapterCacheRef = useRef<Map<string, number[]>>(new Map());
  const lookupSeqRef = useRef(0);
  const justSentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashSent = (kind: 'preview' | 'live' | 'return') => {
    setJustSent(kind);
    if (justSentTimerRef.current) clearTimeout(justSentTimerRef.current);
    justSentTimerRef.current = setTimeout(() => setJustSent(null), 1200);
  };

  useEffect(() => {
    return () => {
      if (justSentTimerRef.current) clearTimeout(justSentTimerRef.current);
    };
  }, []);

  // Load exact chapter/verse counts whenever Book or Translation changes (cached in memory for <1ms switches)
  useEffect(() => {
    let cancelled = false;
    const cacheKey = `${translation.toUpperCase()}|${book}`;
    const cached = chapterCacheRef.current.get(cacheKey);
    if (cached && cached.length > 0) {
      setChapterVerseCounts(cached);
      setChapter((prev) => (prev > cached.length ? 1 : prev));
      return;
    }

    void fetch(
      `/api/bible/chapters?book=${encodeURIComponent(book)}&translation=${encodeURIComponent(translation)}`
    )
      .then(async (resp) => {
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as { chapters?: number[] };
        if (!cancelled && Array.isArray(json.chapters) && json.chapters.length > 0) {
          chapterCacheRef.current.set(cacheKey, json.chapters);
          setChapterVerseCounts(json.chapters);
          setChapter((prev) => (prev > json.chapters!.length ? 1 : Math.max(1, prev)));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [book, translation]);

  const maxChapter = Math.max(1, chapterVerseCounts.length);
  const maxVerse = Math.max(1, chapterVerseCounts[Math.min(chapter, maxChapter) - 1] || 31);

  // Keep verseStart and verseEnd strictly valid when changing chapter/book
  useEffect(() => {
    if (verseStart > maxVerse) {
      setVerseStart(1);
      setVerseEnd(1);
    } else if (verseEnd < verseStart) {
      setVerseEnd(verseStart);
    } else if (verseEnd > maxVerse) {
      setVerseEnd(maxVerse);
    }
  }, [maxVerse, verseStart, verseEnd]);

  // Fetch live passage text inside the navigator without touching Preview/Live stage
  const fetchPreview = useCallback(
    async (b: string, c: number, vs: number, ve: number, tr: string) => {
      const seq = ++lookupSeqRef.current;
      setIsLoadingPreview(true);
      setLocalError(null);
      try {
        const resp = await fetch('/api/bible/passage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            book: b,
            chapter: c,
            verseStart: vs,
            verseEnd: ve,
            translation: tr,
            target: 'lookup',
            pinManual: false,
          }),
        });
        const json = (await resp.json()) as {
          error?: string;
          passage?: {
            referenceLabel: string;
            combinedText: string;
            translation: string;
            fallbackFrom?: string;
          };
        };
        if (seq !== lookupSeqRef.current) return;
        if (!resp.ok || !json.passage) {
          setLocalError(json.error || `Passage not found in ${tr}.`);
          return;
        }
        setPreviewLabel(`${json.passage.referenceLabel} (${json.passage.translation})`);
        setPreviewText(json.passage.combinedText);
        setPreviewFallback(
          json.passage.fallbackFrom
            ? `Showing ${json.passage.translation} fallback for ${json.passage.fallbackFrom}`
            : null
        );
      } catch {
        if (seq === lookupSeqRef.current) {
          setLocalError('Could not load passage preview.');
        }
      } finally {
        if (seq === lookupSeqRef.current) {
          setIsLoadingPreview(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const safeC = Math.min(Math.max(1, chapter), maxChapter);
    const safeVs = Math.min(Math.max(1, verseStart), maxVerse);
    const safeVe = Math.min(Math.max(safeVs, verseEnd), Math.min(maxVerse, safeVs + 11));
    void fetchPreview(book, safeC, safeVs, safeVe, translation);
  }, [book, chapter, verseStart, verseEnd, translation, maxChapter, maxVerse, fetchPreview]);

  const handleStep = async (delta: -1 | 1, sendLive: boolean) => {
    const span = Math.max(0, verseEnd - verseStart);
    let nextBook = book;
    let nextChapter = chapter;
    let nextStart = verseStart + delta;
    let nextEnd = nextStart + span;

    if (nextStart > maxVerse) {
      if (nextChapter < maxChapter) {
        nextChapter += 1;
        nextStart = 1;
        nextEnd = 1;
      } else {
        const bIdx = bibleBooks.indexOf(book);
        if (bIdx >= 0 && bIdx < bibleBooks.length - 1) {
          nextBook = bibleBooks[bIdx + 1];
          nextChapter = 1;
          nextStart = 1;
          nextEnd = 1;
        } else {
          return;
        }
      }
    } else if (nextStart < 1) {
      if (nextChapter > 1) {
        nextChapter -= 1;
        const prevMaxV = chapterVerseCounts[nextChapter - 1] || 1;
        nextStart = prevMaxV;
        nextEnd = prevMaxV;
      } else {
        return;
      }
    } else {
      nextEnd = Math.min(maxVerse, Math.max(nextStart, nextEnd));
    }

    setBook(nextBook);
    setChapter(nextChapter);
    setVerseStart(nextStart);
    setVerseEnd(nextEnd);

    if (sendLive) {
      await onProjectManualPassage({
        book: nextBook,
        chapter: nextChapter,
        verseStart: nextStart,
        verseEnd: nextEnd,
        translation,
        target: 'live',
        pinManual: true,
      });
      flashSent('live');
    }
  };

  const applySavedRef = (ref: ManualScriptureReference) => {
    setBook(ref.book);
    setChapter(ref.chapter);
    setVerseStart(ref.verseStart);
    setVerseEnd(ref.verseEnd);
    setTranslation(ref.translation);
  };

  const manualRef = serviceState.manualScriptureRef;
  const recentRefs = (serviceState.recentManualScriptures || []).slice(0, 8);
  const isSendingLive = pendingActions.has('manual:live');
  const isSendingPreview = pendingActions.has('manual:preview');
  const isReturning = pendingActions.has('manual:return');

  return (
    <div className="bg-[#0B0D11] border border-[#D4A853]/30 rounded-md p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <BookOpen className="w-3.5 h-3.5 text-[#D4A853]" />
          <span className="text-xs font-semibold text-[#D4A853]">
            Manual Bible Selector
          </span>
          <span className="text-[10px] text-neutral-400">
            Always active — independent of Auto Mode &amp; paraphrases
          </span>
        </div>

        {manualRef && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <Bookmark className="w-3 h-3 text-emerald-400" />
            <span className="text-neutral-300">
              Pinned:{' '}
              <strong className="text-white">{formatManualLabel(manualRef)}</strong>{' '}
              <span className="text-neutral-400">({manualRef.translation})</span>
            </span>
            <button
              type="button"
              onClick={async () => {
                applySavedRef(manualRef);
                await onReturnManualRef('live', manualRef, manualRef.translation);
                flashSent('return');
              }}
              className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              {isReturning ? 'Returning…' : justSent === 'return' ? 'Returned ✓' : 'Return Live'}
            </button>
          </div>
        )}
      </div>

      {/* Interconnected Translation → Book → Chapter → From Verse → To Verse */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">Translation</label>
          <select
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white focus:border-[#D4A853] focus:outline-none"
          >
            {bibleTranslations.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="col-span-1 sm:col-span-2">
          <label className="block text-[10px] text-neutral-400 mb-1">Book (Genesis–Revelation)</label>
          <select
            value={book}
            onChange={(e) => {
              setBook(e.target.value);
              setChapter(1);
              setVerseStart(1);
              setVerseEnd(1);
            }}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white focus:border-[#D4A853] focus:outline-none"
          >
            {bibleBooks.map((bk) => (
              <option key={bk} value={bk}>
                {bk}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">
            Chapter <span className="text-neutral-500">({maxChapter})</span>
          </label>
          <select
            value={Math.min(chapter, maxChapter)}
            onChange={(e) => {
              setChapter(Number(e.target.value));
              setVerseStart(1);
              setVerseEnd(1);
            }}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from({ length: maxChapter }, (_, idx) => idx + 1).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">
            From v. <span className="text-neutral-500">({maxVerse})</span>
          </label>
          <select
            value={Math.min(verseStart, maxVerse)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVerseStart(v);
              if (verseEnd < v) setVerseEnd(v);
            }}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from({ length: maxVerse }, (_, idx) => idx + 1).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] text-neutral-400 mb-1">To v. (Range)</label>
          <select
            value={Math.min(Math.max(verseStart, verseEnd), maxVerse)}
            onChange={(e) => setVerseEnd(Number(e.target.value))}
            className="w-full bg-[#12151D] border border-white/15 rounded px-2 py-1.5 text-xs text-white font-mono-tabular focus:border-[#D4A853] focus:outline-none"
          >
            {Array.from(
              { length: Math.min(12, maxVerse - Math.min(verseStart, maxVerse) + 1) },
              (_, idx) => Math.min(verseStart, maxVerse) + idx
            ).map((v) => (
              <option key={v} value={v}>
                {v === verseStart ? `${v} (single)` : v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Instant Passage Preview & Action Controls */}
      <div className="bg-[#12151D] border border-white/10 rounded p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-[#D4A853]">
              {previewLabel || `${book} ${chapter}:${verseEnd > verseStart ? `${verseStart}–${verseEnd}` : verseStart} (${translation})`}
            </span>
            {previewFallback && (
              <span className="text-[10px] text-amber-300/90 truncate">{previewFallback}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleStep(-1, true)}
              title="Previous verse (Live)"
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-0.5 active:scale-95 transition-transform"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => void handleStep(1, true)}
              title="Next verse (Live)"
              className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-neutral-200 inline-flex items-center gap-0.5 active:scale-95 transition-transform"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={async () => {
                await onProjectManualPassage({
                  book,
                  chapter,
                  verseStart,
                  verseEnd,
                  translation,
                  target: 'preview',
                  pinManual: true,
                });
                flashSent('preview');
              }}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Eye className="w-3 h-3" />
              {isSendingPreview ? 'Loading…' : justSent === 'preview' ? 'Previewed ✓' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={async () => {
                await onProjectManualPassage({
                  book,
                  chapter,
                  verseStart,
                  verseEnd,
                  translation,
                  target: 'live',
                  pinManual: true,
                });
                flashSent('live');
              }}
              className="px-3 py-1 rounded bg-[#D4A853] hover:bg-[#e1b96b] text-[#0B0D11] text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Radio className="w-3 h-3" />
              {isSendingLive ? 'Sending…' : justSent === 'live' ? 'Live ✓' : 'Go Live'}
            </button>
          </div>
        </div>

        {localError ? (
          <p className="text-[11px] text-red-300">{localError}</p>
        ) : (
          <p className={`text-xs leading-relaxed ${isLoadingPreview ? 'text-neutral-500' : 'text-neutral-200'}`}>
            {previewText || (isLoadingPreview ? 'Loading passage…' : 'Select a book, chapter, and verse above.')}
          </p>
        )}
      </div>

      {/* Recent Manual Passages (1-Click Return) */}
      {recentRefs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] text-neutral-400 inline-flex items-center gap-1 mr-1">
            <History className="w-3 h-3" />
            Recent:
          </span>
          {recentRefs.map((ref) => {
            const label = formatManualLabel(ref);
            const isPinned =
              manualRef &&
              manualRef.book === ref.book &&
              manualRef.chapter === ref.chapter &&
              manualRef.verseStart === ref.verseStart &&
              manualRef.verseEnd === ref.verseEnd;
            return (
              <button
                key={`${ref.book}-${ref.chapter}-${ref.verseStart}-${ref.verseEnd}`}
                type="button"
                onClick={() => {
                  applySavedRef(ref);
                  void onReturnManualRef('live', ref, ref.translation);
                }}
                title={`Click to send ${label} (${ref.translation}) straight to Live`}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors active:scale-95 ${
                  isPinned
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 font-semibold'
                    : 'bg-[#12151D] hover:bg-white/10 border-white/10 text-neutral-300'
                }`}
              >
                {label} <span className="text-[10px] text-neutral-400">{ref.translation}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
