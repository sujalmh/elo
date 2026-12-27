'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import {
  API,
  type BookSearchResult,
  type CreateReadingEntryRequest,
  type CrewReadingResponse,
  type LogReadingSessionRequest,
  type ReadingEntry,
  type ReadingPrivacyRequest,
  type ReadingPrivacyResponse,
  type ReadingRecommendation,
  type ReadingSession,
  type ReadingStatus,
  type UpdateReadingEntryRequest,
} from '@/lib/contracts';
import { Button } from '@/components/ui/Button';
import { Medallion } from '@/components/brand/Medallion';
import { formatProofDate } from '@/components/skill/overviewFallback';
import { useReadingDialog } from './useReadingDialog';
import {
  READING_STATUS_LABEL,
  READING_TABS,
  applySessionLocally,
  authorsLine,
  bookTileTone,
  clampInt,
  isReadingSkillName,
  mergeReadingEntry,
  previewSearchResults,
  progressPercent,
  type ReadingOverviewWithPrivacy,
  type ReadingPrivacyResponseWithPublic,
  type ReadingPrivacyState,
} from './readingTypes';
import styles from './ReadingSection.module.css';

function BookGlyph() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4.5 6.5c3.6-1.3 7-1.1 9.5 1v14c-2.5-2.1-5.9-2.3-9.5-1V6.5Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M23.5 6.5c-3.6-1.3-7-1.1-9.5 1v14c2.5-2.1 5.9-2.3 9.5-1V6.5Z"
        fill="var(--cream, #fbf1de)"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BookCover({
  title,
  coverUrl,
  tone,
  variant = 'md',
}: {
  title: string;
  coverUrl: string | null;
  tone: string;
  variant?: 'md' | 'lg' | 'sm';
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [coverUrl]);

  return (
    <span
      className={`${styles.cover} ${styles[`cover${variant === 'lg' ? 'Lg' : variant === 'sm' ? 'Sm' : 'Md'}`]}`}
      data-tone={tone}
      aria-hidden="true"
    >
      <span className={styles.coverGlyph}>
        <BookGlyph />
      </span>
      <span className={styles.coverInitial}>{title.trim().slice(0, 1).toUpperCase() || 'E'}</span>
      {coverUrl && !broken ? (
        <img
          className={styles.coverImage}
          src={coverUrl}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : null}
    </span>
  );
}

function ProgressBar({ pct }: { pct: number }) {
  return (
    <span className={styles.progressTrack} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span className={styles.progressFill} style={{ width: `${pct}%` }} />
    </span>
  );
}

function Stars({ rating }: { rating: number | null }) {
  if (!rating) return null;
  return (
    <span className={styles.stars} aria-label={`Rated ${rating} out of 5`}>
      {'★'.repeat(Math.min(5, Math.max(1, rating)))}
      <span className={styles.starEmpty}>{'★'.repeat(5 - Math.min(5, Math.max(1, rating)))}</span>
    </span>
  );
}

interface EditorTarget {
  entryId: string;
  mode: 'current' | 'shelf';
}

export interface ReadingSectionProps {
  skillId: string;
  skillName: string;
  preview?: boolean;
  previewReading?: ReadingOverviewWithPrivacy | null;
  previewCrewReading?: CrewReadingResponse | null;
}

/**
 * Books inside the Reading skill. Hides completely until the reading overview
 * API responds; preview uses fixtures and simulates every mutation locally.
 */
export function ReadingSection({
  skillId,
  skillName,
  preview = false,
  previewReading = null,
  previewCrewReading = null,
}: ReadingSectionProps) {
  const [overview, setOverview] = useState<ReadingOverviewWithPrivacy | null>(
    preview ? previewReading : null,
  );
  const [crew, setCrew] = useState<CrewReadingResponse | null>(
    preview ? previewCrewReading : null,
  );
  const [reloadKey, setReloadKey] = useState(0);
  const seqRef = useRef(0);

  const [shelfTab, setShelfTab] = useState<ReadingStatus>('reading');
  const [expandedBookId, setExpandedBookId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [editCurrentPage, setEditCurrentPage] = useState('');
  const [editTotalPages, setEditTotalPages] = useState('');
  const [editStatus, setEditStatus] = useState<ReadingStatus>('reading');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editReviewNote, setEditReviewNote] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [shelfBusyId, setShelfBusyId] = useState<string | null>(null);

  const [logOpen, setLogOpen] = useState(false);
  const [logTargetId, setLogTargetId] = useState<string | null>(null);
  const [logPages, setLogPages] = useState('');
  const [logMinutes, setLogMinutes] = useState('');
  const [logNote, setLogNote] = useState('');
  const [logError, setLogError] = useState<string | null>(null);
  const [logSaving, setLogSaving] = useState(false);
  const logDialogRef = useRef<HTMLDialogElement | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<BookSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchUnavailable, setSearchUnavailable] = useState(false);
  const [resultStatuses, setResultStatuses] = useState<Record<number, ReadingStatus>>({});
  const [manualTitle, setManualTitle] = useState('');
  const [manualAuthors, setManualAuthors] = useState('');
  const [manualPages, setManualPages] = useState('');
  const [manualStatus, setManualStatus] = useState<'want' | 'reading'>('want');
  const [addError, setAddError] = useState<string | null>(null);
  const [addSaving, setAddSaving] = useState(false);
  const addDialogRef = useRef<HTMLDialogElement | null>(null);

  const [recAdded, setRecAdded] = useState<Record<string, boolean>>({});
  const [recError, setRecError] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [privacySaving, setPrivacySaving] = useState(false);

  const closeLog = useCallback(() => {
    if (logSaving) return;
    setLogOpen(false);
    setLogError(null);
  }, [logSaving]);

  const closeAdd = useCallback(() => {
    if (addSaving) return;
    setAddOpen(false);
    setAddError(null);
  }, [addSaving]);

  useReadingDialog(logDialogRef, logOpen);
  useReadingDialog(addDialogRef, addOpen);

  /* Real mode: fetch only for the Reading skill, fail quietly on 404/network. */
  useEffect(() => {
    if (preview || !isReadingSkillName(skillName)) {
      setOverview(preview ? previewReading : null);
      setCrew(preview ? previewCrewReading : null);
      return undefined;
    }
    if (!skillId) {
      setOverview(null);
      setCrew(null);
      return undefined;
    }

    const seq = ++seqRef.current;
    const controller = new AbortController();
    setOverview(null);
    setCrew(null);
    setLogOpen(false);
    setAddOpen(false);
    setEditor(null);
    setExpandedBookId(null);

    (async () => {
      try {
        const res = await fetch(`${API.readingOverview}?skillId=${encodeURIComponent(skillId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok || seq !== seqRef.current) return;
        const data = (await res.json().catch(() => null)) as ReadingOverviewWithPrivacy | null;
        if (!data || typeof data !== 'object' || !Array.isArray(data.shelf) || seq !== seqRef.current) {
          return;
        }
        setOverview({ ...data, shareReadingPublic: Boolean(data.shareReadingPublic) });

        try {
          const crewRes = await fetch(API.crewReading, {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!crewRes.ok || seq !== seqRef.current) return;
          const crewData = (await crewRes.json().catch(() => null)) as CrewReadingResponse | null;
          if (crewData && Array.isArray(crewData.members) && seq === seqRef.current) {
            setCrew(crewData);
          }
        } catch {
          // Crew reads are optional; keep them hidden.
        }
      } catch {
        // Backend is not live yet: hide all Reading UI, no error box.
      }
    })();

    return () => {
      seqRef.current += 1;
      controller.abort();
    };
  }, [skillId, skillName, preview, previewReading, previewCrewReading, reloadKey]);

  /* Debounced book search — local samples in preview, graceful fallback in real mode. */
  useEffect(() => {
    if (!addOpen) return undefined;
    const query = searchQuery.trim();
    if (!query) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchUnavailable(false);
      return undefined;
    }

    setSearchLoading(true);
    setSearchUnavailable(false);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (preview) {
        setSearchResults(previewSearchResults(query));
        setSearchLoading(false);
        return;
      }
      (async () => {
        try {
          const res = await fetch(`${API.booksSearch}?q=${encodeURIComponent(query)}`, {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!res.ok) throw new Error('unavailable');
          const data = (await res.json().catch(() => null)) as { results?: BookSearchResult[] } | null;
          if (!data || !Array.isArray(data.results)) throw new Error('unavailable');
          setSearchResults(data.results);
          setSearchLoading(false);
        } catch {
          if (controller.signal.aborted) return;
          setSearchResults([]);
          setSearchUnavailable(true);
          setSearchLoading(false);
        }
      })();
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addOpen, searchQuery, preview]);

  /* Background re-sync after a successful mutation, without disrupting local UI. */
  const refreshQuietly = () => {
    if (preview || !skillId) return;
    const seq = seqRef.current;
    (async () => {
      try {
        const res = await fetch(`${API.readingOverview}?skillId=${encodeURIComponent(skillId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok || seq !== seqRef.current) return;
        const data = (await res.json().catch(() => null)) as ReadingOverviewWithPrivacy | null;
        if (data && Array.isArray(data.shelf) && seq === seqRef.current) {
          setOverview({ ...data, shareReadingPublic: Boolean(data.shareReadingPublic) });
        }
      } catch {
        // Local optimistic state stays as-is.
      }
    })();
  };

  const applyPatchLocally = (entryId: string, patch: UpdateReadingEntryRequest): void => {
    setOverview((prev) => {
      if (!prev) return prev;
      const update = (entry: ReadingEntry): ReadingEntry => {
        if (entry.id !== entryId) return entry;
        const currentPage = patch.currentPage ?? entry.currentPage;
        const totalPages = patch.totalPages ?? entry.totalPages;
        const status = patch.status ?? entry.status;
        return {
          ...entry,
          currentPage,
          totalPages,
          status,
          progressPct: progressPercent(currentPage, totalPages),
          rating: patch.rating !== undefined ? patch.rating : entry.rating,
          reviewNote: patch.reviewNote !== undefined ? patch.reviewNote : entry.reviewNote,
          finishedAt: status === 'finished' ? entry.finishedAt ?? new Date().toISOString() : entry.finishedAt,
          updatedAt: new Date().toISOString(),
        };
      };
      const shelf = prev.shelf.map(update);
      const current = prev.current ? update(prev.current) : null;
      const finishedIds = new Set<string>();
      for (const item of shelf) if (item.status === 'finished') finishedIds.add(item.id);
      if (current?.status === 'finished') finishedIds.add(current.id);
      return { ...prev, current, shelf, finishedCount: finishedIds.size };
    });
  };

  const patchEntry = async (
    entryId: string,
    patch: UpdateReadingEntryRequest,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (preview) {
      applyPatchLocally(entryId, patch);
      return { ok: true };
    }
    try {
      const res = await fetch(API.readingEntry(entryId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => null)) as { entry?: ReadingEntry; error?: { message?: string } } | null;
      if (!res.ok || !data?.entry) {
        return { ok: false, error: data?.error?.message || 'Could not save that change just now.' };
      }
      setOverview((prev) => (prev ? mergeReadingEntry(prev, data.entry as ReadingEntry) : prev));
      refreshQuietly();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not reach Elo. Check your connection and try again.' };
    }
  };

  const openEditor = (entry: ReadingEntry, mode: 'current' | 'shelf') => {
    setEditor({ entryId: entry.id, mode });
    setEditCurrentPage(String(entry.currentPage ?? 0));
    setEditTotalPages(entry.totalPages != null ? String(entry.totalPages) : '');
    setEditStatus(entry.status);
    setEditRating(entry.rating);
    setEditReviewNote(entry.reviewNote ?? '');
    setEditError(null);
  };

  const editorEntry = editor && overview
    ? overview.shelf.find((item) => item.id === editor.entryId) ??
      (overview.current?.id === editor.entryId ? overview.current : null)
    : null;

  const saveProgress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || editSaving) return;
    const currentPage = clampInt(editCurrentPage, 0, 5000);
    const totalPages = editTotalPages.trim() === '' ? null : clampInt(editTotalPages, 1, 5000);
    if (currentPage == null || (editTotalPages.trim() !== '' && totalPages == null)) {
      setEditError('Enter a page number between 0 and 5000.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    /* Finishing a book means it is complete: snap progress to the last page (100%) so a
       finished book never keeps a stale partial position like "12 of 323, 4%". */
    const knownTotal = totalPages ?? editorEntry?.totalPages ?? null;
    const savedPage =
      editStatus === 'finished' && knownTotal != null && currentPage < knownTotal
        ? knownTotal
        : currentPage;
    const patch: UpdateReadingEntryRequest = {
      currentPage: savedPage,
      status: editStatus,
      ...(totalPages != null ? { totalPages } : {}),
    };
    const result = await patchEntry(editor.entryId, patch);
    setEditSaving(false);
    if (!result.ok) {
      setEditError(result.error ?? 'Could not save progress.');
      return;
    }
    if (editor.mode === 'shelf') setExpandedBookId(editor.entryId);
  };

  const saveReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || editSaving) return;
    setEditSaving(true);
    setEditError(null);
    const patch: UpdateReadingEntryRequest = {
      rating: editRating,
      reviewNote: editReviewNote.trim() ? editReviewNote.trim().slice(0, 400) : null,
    };
    const result = await patchEntry(editor.entryId, patch);
    setEditSaving(false);
    if (!result.ok) setEditError(result.error ?? 'Could not save your rating and note.');
  };

  const openLogSheet = (entryId: string | null) => {
    const targetId = entryId ?? overview?.current?.id ?? null;
    if (!targetId) return;
    setLogTargetId(targetId);
    setLogPages('');
    setLogMinutes('');
    setLogNote('');
    setLogError(null);
    setLogOpen(true);
  };

  const submitLog = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (logSaving || !overview || !logTargetId) return;
    const pages = clampInt(logPages, 1, 2000);
    const minutes = logMinutes.trim() === '' ? null : clampInt(logMinutes, 1, 600);
    const note = logNote.trim() ? logNote.trim().slice(0, 200) : undefined;
    if (pages == null) {
      setLogError('Enter the pages you read, between 1 and 2000.');
      return;
    }
    if (logMinutes.trim() !== '' && minutes == null) {
      setLogError('Enter minutes between 1 and 600, or leave it blank.');
      return;
    }
    if (note && note.length > 200) {
      setLogError('Keep your note to 200 characters or fewer.');
      return;
    }
    setLogSaving(true);
    setLogError(null);
    const body: LogReadingSessionRequest = { pages, ...(minutes != null ? { minutes } : {}), ...(note ? { note } : {}) };

    if (preview) {
      const entry =
        overview.shelf.find((item) => item.id === logTargetId) ??
        (overview.current?.id === logTargetId ? overview.current : null);
      if (!entry) {
        setLogSaving(false);
        setLogError('That book is no longer on your shelf.');
        return;
      }
      const todayIso = new Date().toISOString().slice(0, 10);
      const nextPage = Math.min(entry.totalPages ?? Number.MAX_SAFE_INTEGER, entry.currentPage + pages);
      const updated: ReadingEntry = {
        ...entry,
        currentPage: nextPage,
        progressPct: progressPercent(nextPage, entry.totalPages),
        updatedAt: new Date().toISOString(),
      };
      const session: ReadingSession = {
        id: `fx-rs-${Date.now()}`,
        entryId: entry.id,
        bookTitle: entry.title,
        pages,
        minutes: minutes ?? 0,
        note: note ?? null,
        proofDate: todayIso,
        checkinId: null,
        createdAt: new Date().toISOString(),
      };
      setOverview((prev) => (prev ? applySessionLocally(prev, session, updated, minutes) : prev));
      setLogSaving(false);
      setLogOpen(false);
      return;
    }

    try {
      const res = await fetch(API.readingSessions(logTargetId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as
        | { session?: ReadingSession; entry?: ReadingEntry; error?: { message?: string } }
        | null;
      if (!res.ok || !data?.session || !data?.entry) {
        setLogError(data?.error?.message || 'Could not log that reading just now. Please try again.');
        setLogSaving(false);
        return;
      }
      setOverview((prev) =>
        prev ? applySessionLocally(prev, data.session as ReadingSession, data.entry as ReadingEntry, minutes) : prev,
      );
      setLogSaving(false);
      setLogOpen(false);
      refreshQuietly();
    } catch {
      setLogError('Could not reach Elo. Check your connection and try again.');
      setLogSaving(false);
    }
  };

  const submitEntry = async (
    payload: CreateReadingEntryRequest,
  ): Promise<{ ok: boolean; entry?: ReadingEntry; error?: string }> => {
    if (preview) {
      const title = payload.manual?.title?.trim() ?? payload.bookId ?? 'Untitled book';
      const authors = payload.manual?.authors ?? [];
      const totalPages = payload.manual?.totalPages ?? null;
      const entry: ReadingEntry = {
        id: `fx-read-${Date.now()}`,
        skillId,
        bookId: payload.bookId ?? null,
        title,
        authors,
        coverUrl: null,
        totalPages,
        currentPage: 0,
        progressPct: null,
        status: payload.status ?? 'want',
        rating: null,
        reviewNote: null,
        startedAt: payload.status === 'reading' ? new Date().toISOString() : null,
        finishedAt: null,
        updatedAt: new Date().toISOString(),
      };
      setOverview((prev) => {
        if (!prev) return prev;
        const withEntry = mergeReadingEntry(prev, entry);
        return prev.current == null && entry.status === 'reading'
          ? { ...withEntry, current: entry }
          : withEntry;
      });
      return { ok: true, entry };
    }

    try {
      const res = await fetch(API.readingEntries, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as
        | { entry?: ReadingEntry; error?: { message?: string } }
        | null;
      if (!res.ok || !data?.entry) {
        return { ok: false, error: data?.error?.message || 'Could not add that book just now.' };
      }
      const entry = data.entry;
      setOverview((prev) => {
        if (!prev) return prev;
        const withEntry = mergeReadingEntry(prev, entry);
        return prev.current == null && entry.status === 'reading'
          ? { ...withEntry, current: entry }
          : withEntry;
      });
      refreshQuietly();
      return { ok: true, entry };
    } catch {
      return { ok: false, error: 'Could not reach Elo. Check your connection and try again.' };
    }
  };

  const addFromSearch = async (result: BookSearchResult, index: number) => {
    if (addSaving) return;
    setAddSaving(true);
    setAddError(null);
    const status = resultStatuses[index] ?? 'want';
    const outcome = await submitEntry({
      skillId,
      bookId: result.bookId,
      status,
    });
    setAddSaving(false);
    if (!outcome.ok) {
      setAddError(outcome.error ?? 'Could not add that book.');
      return;
    }
    setManualTitle('');
    setManualAuthors('');
    setManualPages('');
    setSearchQuery('');
    setSearchResults([]);
    setAddOpen(false);
  };

  const addManual = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addSaving) return;
    const title = manualTitle.trim();
    const totalPages = manualPages.trim() === '' ? undefined : clampInt(manualPages, 1, 5000);
    if (!title || title.length > 120) {
      setAddError('Enter a book title (up to 120 characters).');
      return;
    }
    if (manualPages.trim() !== '' && totalPages == null) {
      setAddError('Enter total pages between 1 and 5000, or leave it blank.');
      return;
    }
    setAddSaving(true);
    setAddError(null);
    const authors = manualAuthors
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    const outcome = await submitEntry({
      skillId,
      manual: { title, ...(authors.length ? { authors } : {}), ...(totalPages ? { totalPages } : {}) },
      status: manualStatus,
    });
    setAddSaving(false);
    if (!outcome.ok) {
      setAddError(outcome.error ?? 'Could not add that book.');
      return;
    }
    setManualTitle('');
    setManualAuthors('');
    setManualPages('');
    setManualStatus('want');
    setAddOpen(false);
  };

  const addRecommendation = async (rec: ReadingRecommendation) => {
    if (recAdded[rec.bookId] || addSaving) return;
    setAddSaving(true);
    setRecError(null);
    const outcome = await submitEntry({ skillId, bookId: rec.bookId, status: 'want' });
    setAddSaving(false);
    if (!outcome.ok) {
      setRecError(outcome.error ?? 'Could not add that book.');
      return;
    }
    setRecAdded((prev) => ({ ...prev, [rec.bookId]: true }));
  };

  const changeStatus = async (entry: ReadingEntry, status: ReadingStatus) => {
    if (shelfBusyId) return;
    setShelfBusyId(entry.id);
    setEditError(null);
    const result = await patchEntry(entry.id, { status });
    setShelfBusyId(null);
    if (result.ok) {
      setEditor(null);
      if (status !== 'reading') {
        setExpandedBookId((current) => (current === entry.id ? null : current));
      }
    } else setEditError(result.error ?? 'Could not move that book.');
  };

  const changePrivacy = async (key: keyof ReadingPrivacyState, value: boolean) => {
    if (!overview || privacySaving) return;
    const next: ReadingPrivacyState = {
      shareReading: overview.shareReading,
      shareReadingPublic: Boolean(overview.shareReadingPublic),
      [key]: value,
    };
    setPrivacyError(null);
    if (preview) {
      setOverview({ ...overview, ...next });
      return;
    }
    setPrivacySaving(true);
    try {
      const res = await fetch(API.readingPrivacy, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        /* Local widened body until contracts include shareReadingPublic. */
        body: JSON.stringify(next as ReadingPrivacyRequest),
      });
      const data = (await res.json().catch(() => null)) as
        | (ReadingPrivacyResponse & Partial<ReadingPrivacyResponseWithPublic>)
        | null;
      if (!res.ok || !data) {
        setPrivacyError('Could not save that privacy choice. Please try again.');
        setPrivacySaving(false);
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              shareReading: data.shareReading,
              shareReadingPublic: Boolean(data.shareReadingPublic),
            }
          : prev,
      );
      setPrivacySaving(false);
    } catch {
      setPrivacyError('Could not save that privacy choice. Please try again.');
      setPrivacySaving(false);
    }
  };

  /* ALL hooks are above this boundary; hidden until the reading API confirms. */
  if (!overview) return null;

  const current = overview.current;
  const currentPct = current
    ? current.progressPct ?? progressPercent(current.currentPage, current.totalPages) ?? 0
    : 0;
  const shelfCounts: Record<ReadingStatus, number> = { want: 0, reading: 0, finished: 0 };
  for (const item of overview.shelf) shelfCounts[item.status] += 1;
  const shownBooks = overview.shelf.filter((item) => item.status === shelfTab);
  const privacy: ReadingPrivacyState = {
    shareReading: overview.shareReading,
    shareReadingPublic: Boolean(overview.shareReadingPublic),
  };

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>, close: () => void) => {
    event.preventDefault();
    close();
  };
  const handleBackdropClick = (
    event: ReactMouseEvent<HTMLDialogElement>,
    dialogRef: RefObject<HTMLDialogElement | null>,
    close: () => void,
  ) => {
    if (event.target === dialogRef.current) close();
  };

  return (
    <div className={styles.reading} data-testid="reading-section">
      {/* 1) Reading header + stats */}
      <section className={styles.section} aria-labelledby="reading-title" data-testid="reading-header">
        <div className={styles.headRow}>
          <h2 id="reading-title" className={styles.title}>
            Reading
          </h2>
          <Button
            type="button"
            variant="secondary"
            size="md"
            data-testid="reading-add-open"
            onClick={() => {
              setAddError(null);
              setSearchUnavailable(false);
              setAddOpen(true);
            }}
          >
            Add a book
          </Button>
        </div>
        <div className={styles.statsCard}>
          <dl className={styles.statsGrid}>
            <div className={styles.statCell}>
              <dt>Pages this week</dt>
              <dd>{overview.pagesThisWeek}</dd>
            </div>
            <div className={styles.statCell}>
              <dt>Minutes this week</dt>
              <dd>{overview.minutesThisWeek}</dd>
            </div>
            <div className={styles.statCell}>
              <dt>Pages a day, 7 days</dt>
              <dd>{overview.pagesPerDay7d}</dd>
            </div>
            <div className={styles.statCell}>
              <dt>Active days this week</dt>
              <dd>{overview.activeDaysThisWeek}</dd>
            </div>
            <div className={styles.statCell}>
              <dt>Finished books</dt>
              <dd>{overview.finishedCount}</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* 2) Current book hero */}
      <section className={styles.section} aria-labelledby="reading-current-title" data-testid="reading-current">
        <h3 id="reading-current-title" className={styles.subTitle}>
          Current book
        </h3>
        {current ? (
          <div className={styles.currentCard}>
            <div className={styles.currentTop}>
              <BookCover
                title={current.title}
                coverUrl={current.coverUrl}
                tone={bookTileTone(current.title)}
                variant="lg"
              />
              <div className={styles.currentCopy}>
                <p className={styles.bookTitle}>{current.title}</p>
                {authorsLine(current.authors) ? (
                  <p className={styles.bookAuthors}>{authorsLine(current.authors)}</p>
                ) : null}
                <div className={styles.progressLine}>
                  <ProgressBar pct={currentPct} />
                  <span className={styles.progressText}>
                    p. {current.currentPage} of {current.totalPages ?? '—'}, {currentPct}%
                  </span>
                </div>
              </div>
            </div>
            <div className={styles.buttonRow}>
              <Button
                type="button"
                variant="primary"
                size="md"
                data-testid="reading-log-open"
                onClick={() => openLogSheet(current.id)}
              >
                Log reading
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                data-testid="reading-update-open"
                onClick={() =>
                  editor?.entryId === current.id && editor.mode === 'current'
                    ? setEditor(null)
                    : openEditor(current, 'current')
                }
              >
                Update progress
              </Button>
            </div>
            {editor && editor.mode === 'current' && editor.entryId === current.id ? (
              <ProgressEditor
                editor={editor}
                entry={current}
                status={editStatus}
                currentPage={editCurrentPage}
                totalPages={editTotalPages}
                rating={editRating}
                reviewNote={editReviewNote}
                error={editError}
                saving={editSaving}
                onStatus={setEditStatus}
                onCurrentPage={setEditCurrentPage}
                onTotalPages={setEditTotalPages}
                onRating={setEditRating}
                onReviewNote={setEditReviewNote}
                onSaveProgress={saveProgress}
                onSaveReview={saveReview}
                onClose={() => {
                  setEditor(null);
                  setEditError(null);
                }}
              />
            ) : null}
          </div>
        ) : (
          <div className={styles.emptyCard}>
            <p className={styles.emptyLine}>No book in progress yet.</p>
            <Button
              type="button"
              variant="primary"
              size="md"
              data-testid="reading-find-book"
              onClick={() => {
                setAddError(null);
                setAddOpen(true);
              }}
            >
              Find a book
            </Button>
          </div>
        )}
      </section>

      {/* 3) Bookshelf */}
      <section className={styles.section} aria-labelledby="reading-shelf-title" data-testid="reading-shelf">
        <div className={styles.headRow}>
          <h3 id="reading-shelf-title" className={styles.subTitle}>
            Bookshelf
          </h3>
          <span className={styles.shelfMeta}>{overview.shelf.length} books</span>
        </div>
        <div className={styles.tabs} role="group" aria-label="Bookshelf status">
          {READING_TABS.map((status) => {
            const active = shelfTab === status;
            return (
              <button
                key={status}
                type="button"
                className={styles.tab}
                aria-pressed={active}
                aria-current={active ? 'true' : undefined}
                data-testid={`reading-tab-${status}`}
                onClick={() => {
                  setShelfTab(status);
                  setExpandedBookId(null);
                  setEditor(null);
                }}
              >
                {READING_STATUS_LABEL[status]} <span className={styles.tabCount}>{shelfCounts[status]}</span>
              </button>
            );
          })}
        </div>
        {shownBooks.length === 0 ? (
          <p className={styles.quietLine}>No books here yet.</p>
        ) : (
          <ul className={styles.bookList}>
            {shownBooks.map((entry) => {
              const expanded = expandedBookId === entry.id;
              const pct = entry.progressPct ?? progressPercent(entry.currentPage, entry.totalPages) ?? 0;
              return (
                <li
                  key={entry.id}
                  className={styles.bookItem}
                  data-testid={`reading-book-${entry.id}`}
                >
                  <button
                    type="button"
                    className={styles.bookRow}
                    aria-expanded={expanded}
                    onClick={() => {
                      setExpandedBookId(expanded ? null : entry.id);
                      setEditor(null);
                      setEditError(null);
                    }}
                  >
                    <BookCover
                      title={entry.title}
                      coverUrl={entry.coverUrl}
                      tone={bookTileTone(entry.title)}
                      variant="sm"
                    />
                    <span className={styles.bookRowCopy}>
                      <span className={styles.bookRowTitle}>{entry.title}</span>
                      {authorsLine(entry.authors) ? (
                        <span className={styles.bookRowAuthors}>{authorsLine(entry.authors)}</span>
                      ) : null}
                      {entry.status === 'finished' ? (
                        <span className={styles.bookRowMeta}>
                          <Stars rating={entry.rating} />
                          {entry.reviewNote ? <span className={styles.reviewPeek}>{entry.reviewNote}</span> : null}
                        </span>
                      ) : entry.status === 'reading' ? (
                        <span className={styles.bookRowMeta}>
                          p. {entry.currentPage} of {entry.totalPages ?? '—'}, {pct}%
                        </span>
                      ) : (
                        <span className={styles.bookRowMeta}>On your list</span>
                      )}
                    </span>
                  </button>
                  {expanded ? (
                    <div className={styles.bookActions}>
                      <div className={styles.actionRow} role="group" aria-label={`Move ${entry.title}`}>
                        {READING_TABS.filter((status) => status !== entry.status).map((status) => (
                          <button
                            key={status}
                            type="button"
                            className={styles.miniBtn}
                            disabled={shelfBusyId === entry.id}
                            data-testid={`reading-move-${entry.id}-${status}`}
                            onClick={() => void changeStatus(entry, status)}
                          >
                            Move to {READING_STATUS_LABEL[status]}
                          </button>
                        ))}
                      </div>
                      {entry.status === 'reading' ? (
                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className={styles.miniBtn}
                            data-testid={`reading-shelf-update-${entry.id}`}
                            onClick={() =>
                              editor?.entryId === entry.id && editor.mode === 'shelf'
                                ? setEditor(null)
                                : openEditor(entry, 'shelf')
                            }
                          >
                            Update progress
                          </button>
                          <button
                            type="button"
                            className={styles.miniBtn}
                            data-testid={`reading-shelf-log-${entry.id}`}
                            onClick={() => openLogSheet(entry.id)}
                          >
                            Log reading
                          </button>
                        </div>
                      ) : null}
                      {editor && editor.mode === 'shelf' && editor.entryId === entry.id ? (
                        <ProgressEditor
                          editor={editor}
                          entry={entry}
                          status={editStatus}
                          currentPage={editCurrentPage}
                          totalPages={editTotalPages}
                          rating={editRating}
                          reviewNote={editReviewNote}
                          error={editError}
                          saving={editSaving}
                          onStatus={setEditStatus}
                          onCurrentPage={setEditCurrentPage}
                          onTotalPages={setEditTotalPages}
                          onRating={setEditRating}
                          onReviewNote={setEditReviewNote}
                          onSaveProgress={saveProgress}
                          onSaveReview={saveReview}
                          onClose={() => {
                            setEditor(null);
                            setEditError(null);
                          }}
                        />
                      ) : null}
                      {entry.status === 'finished' ? (
                        <FinishedControls entry={entry} patchEntry={patchEntry} />
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 4) Recent reading sessions */}
      <section className={styles.section} aria-labelledby="reading-sessions-title" data-testid="reading-sessions">
        <h3 id="reading-sessions-title" className={styles.subTitle}>
          Recent reading
        </h3>
        {overview.recentSessions.length === 0 ? (
          <p className={styles.quietLine}>Log a session and it will show up here.</p>
        ) : (
          <ul className={styles.sessionList}>
            {overview.recentSessions.slice(0, 6).map((session) => (
              <li key={session.id} className={styles.sessionRow}>
                <span className={styles.sessionMain}>
                  <strong>{session.bookTitle}</strong>
                  <span className={styles.sessionMeta}>
                    {session.pages} {session.pages === 1 ? 'page' : 'pages'}
                    {session.minutes > 0 ? `, ${session.minutes} min` : ''}, {formatProofDate(session.proofDate)}
                  </span>
                  {session.note ? <span className={styles.sessionNote}>{session.note}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 5) Recommendations */}
      {overview.recommendations.length > 0 ? (
        <section className={styles.section} aria-labelledby="reading-recs-title" data-testid="reading-recs">
          <h3 id="reading-recs-title" className={styles.subTitle}>
            Next to read
          </h3>
          <ul className={styles.recList}>
            {overview.recommendations.map((rec, index) => {
              const added = Boolean(recAdded[rec.bookId]) ||
                overview.shelf.some((item) => item.bookId && item.bookId === rec.bookId);
              return (
                <li key={rec.bookId} className={styles.recCard} data-testid={`reading-rec-${index}`}>
                  <BookCover
                    title={rec.title}
                    coverUrl={rec.coverUrl}
                    tone={bookTileTone(rec.title)}
                    variant="sm"
                  />
                  <div className={styles.recCopy}>
                    <p className={styles.recTitle}>{rec.title}</p>
                    {authorsLine(rec.authors) ? (
                      <p className={styles.recAuthors}>{authorsLine(rec.authors)}</p>
                    ) : null}
                    <p className={styles.recReason}>{rec.reason}</p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      disabled={added || addSaving}
                      data-testid={`reading-rec-add-${index}`}
                      onClick={() => void addRecommendation(rec)}
                    >
                      {added ? 'Added' : 'Add to Want'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          {recError ? (
            <p className={styles.inlineError} role="alert">
              {recError}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* 6) Crew reads */}
      {crew && crew.members.length > 0 ? (
        <section className={styles.section} aria-labelledby="reading-crew-title" data-testid="reading-crew">
          <h3 id="reading-crew-title" className={styles.subTitle}>
            Crew reads
          </h3>
          <ul className={styles.crewList}>
            {crew.members.map((member, index) => (
              <li key={`${member.displayName}-${index}`} className={styles.crewCard}>
                <Medallion initial={member.displayName.slice(0, 1)} color={member.avatarColor} size="sm" />
                <div className={styles.crewCopy}>
                  <p className={styles.crewName}>
                    {member.displayName}
                    {member.isMe ? ' (you)' : ''}
                  </p>
                  {member.current ? (
                    <p className={styles.crewBook}>
                      Reading {member.current.title}
                      {member.current.progressPct != null ? `, ${member.current.progressPct}%` : ''}
                    </p>
                  ) : (
                    <p className={styles.crewBook}>No book in progress</p>
                  )}
                  <p className={styles.crewMeta}>
                    {member.pagesPerDay7d} {member.pagesPerDay7d === 1 ? 'page' : 'pages'} a day,{' '}
                    {member.finishedCount} finished
                  </p>
                  {member.finishedBooks.map((book, bookIndex) => (
                    <p key={`${book.title}-${bookIndex}`} className={styles.crewFinished}>
                      {book.title}
                      {book.rating ? `, ${book.rating}/5` : ''}
                      {book.note ? `. ${book.note}` : ''}
                    </p>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 7) Reading privacy */}
      <section className={styles.section} aria-labelledby="reading-privacy-title" data-testid="reading-privacy">
        <h3 id="reading-privacy-title" className={styles.subTitle}>
          Reading privacy
        </h3>
        <div className={styles.privacyCard}>
          <label className={styles.privacyRow}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={privacy.shareReading}
              disabled={privacySaving}
              data-testid="reading-share-crew"
              onChange={(event) => void changePrivacy('shareReading', event.target.checked)}
            />
            <span className={styles.privacyCopy}>
              <span className={styles.privacyLabel}>Share my reading with my Crew</span>
              <span className={styles.privacyHelper}>
                Crewmates can see your current book, pace and finished books. Turn off to hide it from them.
              </span>
            </span>
          </label>
          <label className={styles.privacyRow}>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={privacy.shareReadingPublic}
              disabled={privacySaving}
              data-testid="reading-share-public"
              onChange={(event) => void changePrivacy('shareReadingPublic', event.target.checked)}
            />
            <span className={styles.privacyCopy}>
              <span className={styles.privacyLabel}>Show my reading on public Proof Cards</span>
              <span className={styles.privacyHelper}>
                Off by default. Only you can opt in — your public Proof Card never mentions books unless this is on.
              </span>
            </span>
          </label>
          {privacyError ? (
            <p className={styles.inlineError} role="alert">
              {privacyError}
            </p>
          ) : null}
        </div>
      </section>

      {/* Log reading bottom sheet */}
      <dialog
        ref={logDialogRef}
        className={styles.dialog}
        aria-labelledby="reading-log-title"
        aria-modal="true"
        data-testid="reading-log-sheet"
        onCancel={(event) => handleDialogCancel(event, closeLog)}
        onClick={(event) => handleBackdropClick(event, logDialogRef, closeLog)}
      >
        <div className={styles.sheet}>
          <span className={styles.tape} aria-hidden="true" />
          <h2 id="reading-log-title" className={styles.sheetTitle} tabIndex={-1}>
            Log reading
          </h2>
          <form className={styles.sheetForm} onSubmit={submitLog} noValidate>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Pages read</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={2000}
                className={styles.input}
                value={logPages}
                data-autofocus="true"
                data-testid="reading-log-pages"
                onChange={(event) => setLogPages(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Minutes (optional)</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={600}
                className={styles.input}
                value={logMinutes}
                data-testid="reading-log-minutes"
                onChange={(event) => setLogMinutes(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Note (optional)</span>
              <textarea
                rows={3}
                maxLength={200}
                className={styles.textarea}
                value={logNote}
                data-testid="reading-log-note"
                onChange={(event) => setLogNote(event.target.value)}
              />
            </label>
            <p className={styles.helper}>
              Pages update your current book&apos;s progress. Add a practice photo in Today&apos;s Log what you did after.
            </p>
            {logError ? (
              <p className={styles.inlineError} role="alert" data-testid="reading-log-error">
                {logError}
              </p>
            ) : null}
            <div className={styles.sheetActions}>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                full
                disabled={logSaving}
                data-testid="reading-log-save"
              >
                {logSaving ? 'Saving…' : 'Save reading'}
              </Button>
              <Button
                type="button"
                variant="underline"
                size="md"
                full
                disabled={logSaving}
                data-testid="reading-log-cancel"
                onClick={closeLog}
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      </dialog>

      {/* Add a book bottom sheet */}
      <dialog
        ref={addDialogRef}
        className={styles.dialog}
        aria-labelledby="reading-add-title"
        aria-modal="true"
        data-testid="reading-add-sheet"
        onCancel={(event) => handleDialogCancel(event, closeAdd)}
        onClick={(event) => handleBackdropClick(event, addDialogRef, closeAdd)}
      >
        <div className={styles.sheet}>
          <span className={styles.tape} aria-hidden="true" />
          <div className={styles.sheetHead}>
            <h2 id="reading-add-title" className={styles.sheetTitle} tabIndex={-1}>
              Add a book
            </h2>
            <button
              type="button"
              className={styles.closeBtn}
              data-testid="reading-add-close"
              onClick={closeAdd}
              aria-label="Close"
            >
              Close
            </button>
          </div>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Find a book</span>
            <input
              type="search"
              className={styles.input}
              placeholder="Title or author"
              value={searchQuery}
              data-autofocus="true"
              data-testid="reading-search-input"
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </label>
          {searchLoading ? <p className={styles.helper} role="status">Looking for books…</p> : null}
          {searchUnavailable ? (
            <p className={styles.helper} role="status">
              Search isn&apos;t available right now. Add the book below.
            </p>
          ) : null}
          {searchResults.length > 0 ? (
            <ul className={styles.searchList}>
              {searchResults.map((result, index) => (
                <li
                  key={`${result.bookId}-${index}`}
                  className={styles.searchRow}
                  data-testid={`reading-search-result-${index}`}
                >
                  <BookCover
                    title={result.title}
                    coverUrl={result.coverUrl}
                    tone={bookTileTone(result.title)}
                    variant="sm"
                  />
                  <div className={styles.searchCopy}>
                    <p className={styles.searchTitle}>{result.title}</p>
                    {authorsLine(result.authors) ? (
                      <p className={styles.searchMeta}>{authorsLine(result.authors)}</p>
                    ) : null}
                    <p className={styles.searchMeta}>
                      {result.pageCount ? `${result.pageCount} pages` : null}
                      {result.pageCount && result.firstPublishYear ? ', ' : ''}
                      {result.firstPublishYear ? `first published ${result.firstPublishYear}` : null}
                    </p>
                    <div className={styles.searchActions}>
                      <select
                        className={styles.select}
                        aria-label={`Status for ${result.title}`}
                        value={resultStatuses[index] ?? 'want'}
                        onChange={(event) =>
                          setResultStatuses((prev) => ({
                            ...prev,
                            [index]: event.target.value as 'want' | 'reading',
                          }))
                        }
                      >
                        <option value="want">Want</option>
                        <option value="reading">Reading</option>
                      </select>
                      <Button
                        type="button"
                        variant="primary"
                        size="md"
                        disabled={addSaving}
                        data-testid={`reading-add-result-${index}`}
                        onClick={() => void addFromSearch(result, index)}
                      >
                        Add
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <form className={styles.sheetForm} onSubmit={addManual} noValidate>
            <h3 className={styles.sheetSubTitle}>Add it yourself</h3>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Title</span>
              <input
                type="text"
                maxLength={120}
                className={styles.input}
                value={manualTitle}
                data-testid="reading-manual-title"
                onChange={(event) => setManualTitle(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Authors (comma separated, optional)</span>
              <input
                type="text"
                className={styles.input}
                value={manualAuthors}
                data-testid="reading-manual-authors"
                onChange={(event) => setManualAuthors(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Total pages (optional)</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={5000}
                className={styles.input}
                value={manualPages}
                data-testid="reading-manual-pages"
                onChange={(event) => setManualPages(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Status</span>
              <select
                className={styles.select}
                value={manualStatus}
                data-testid="reading-manual-status"
                onChange={(event) => setManualStatus(event.target.value as 'want' | 'reading')}
              >
                <option value="want">Want</option>
                <option value="reading">Reading</option>
              </select>
            </label>
            {addError ? (
              <p className={styles.inlineError} role="alert" data-testid="reading-add-error">
                {addError}
              </p>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              full
              disabled={addSaving}
              data-testid="reading-manual-add"
            >
              {addSaving ? 'Adding…' : 'Add book'}
            </Button>
          </form>
        </div>
      </dialog>
    </div>
  );
}

function ProgressEditor({
  editor,
  entry,
  status,
  currentPage,
  totalPages,
  rating,
  reviewNote,
  error,
  saving,
  onStatus,
  onCurrentPage,
  onTotalPages,
  onRating,
  onReviewNote,
  onSaveProgress,
  onSaveReview,
  onClose,
}: {
  editor: EditorTarget;
  entry: ReadingEntry;
  status: ReadingStatus;
  currentPage: string;
  totalPages: string;
  rating: number | null;
  reviewNote: string;
  error: string | null;
  saving: boolean;
  onStatus: (status: ReadingStatus) => void;
  onCurrentPage: (value: string) => void;
  onTotalPages: (value: string) => void;
  onRating: (value: number | null) => void;
  onReviewNote: (value: string) => void;
  onSaveProgress: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onSaveReview: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onClose: () => void;
}) {
  const showReview = status === 'finished' || entry.status === 'finished';
  return (
    <div className={styles.editor} data-testid={`reading-editor-${editor.mode}`}>
      <form className={styles.editorForm} onSubmit={onSaveProgress} noValidate>
        <p className={styles.editorTitle}>Update progress</p>
        <div className={styles.editorGrid}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Current page</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={5000}
              className={styles.input}
              value={currentPage}
              data-testid={`reading-edit-page-${editor.mode}`}
              onChange={(event) => onCurrentPage(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Total pages (optional)</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={5000}
              className={styles.input}
              value={totalPages}
              data-testid={`reading-edit-total-${editor.mode}`}
              onChange={(event) => onTotalPages(event.target.value)}
            />
          </label>
        </div>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Status</span>
          <select
            className={styles.select}
            value={status}
            data-testid={`reading-edit-status-${editor.mode}`}
            onChange={(event) => onStatus(event.target.value as ReadingStatus)}
          >
            {READING_TABS.map((tab) => (
              <option key={tab} value={tab}>
                {READING_STATUS_LABEL[tab]}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.actionRow}>
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={saving}
            data-testid={`reading-edit-save-${editor.mode}`}
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" variant="underline" size="md" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
      {showReview ? (
        <form className={styles.editorForm} onSubmit={onSaveReview} noValidate>
          <p className={styles.editorTitle}>Rating and note</p>
          <div className={styles.ratingRow} role="group" aria-label="Rating out of 5">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                className={styles.ratingBtn}
                aria-pressed={rating === value}
                aria-label={`Rate ${value} out of 5`}
                data-testid={`reading-edit-rating-${editor.mode}-${value}`}
                onClick={() => onRating(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Review note (optional)</span>
            <textarea
              rows={2}
              maxLength={400}
              className={styles.textarea}
              value={reviewNote}
              data-testid={`reading-edit-review-${editor.mode}`}
              onChange={(event) => onReviewNote(event.target.value)}
            />
          </label>
          <Button
            type="submit"
            variant="secondary"
            size="md"
            disabled={saving}
            data-testid={`reading-edit-review-save-${editor.mode}`}
          >
            Save rating and note
          </Button>
        </form>
      ) : null}
      {error ? (
        <p className={styles.inlineError} role="alert" data-testid="reading-edit-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function FinishedControls({
  entry,
  patchEntry,
}: {
  entry: ReadingEntry;
  patchEntry: (entryId: string, patch: UpdateReadingEntryRequest) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [rating, setRating] = useState<number | null>(entry.rating);
  const [note, setNote] = useState(entry.reviewNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState(false);

  useEffect(() => {
    setRating(entry.rating);
    setNote(entry.reviewNote ?? '');
  }, [entry.rating, entry.reviewNote]);

  const saveRating = async (value: number) => {
    setRating(value);
    setBusy(true);
    setError(null);
    const result = await patchEntry(entry.id, { rating: value });
    setBusy(false);
    if (!result.ok) setError(result.error ?? 'Could not save your rating.');
  };

  const saveNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await patchEntry(entry.id, {
      reviewNote: note.trim() ? note.trim().slice(0, 400) : null,
    });
    setBusy(false);
    if (result.ok) setEditingNote(false);
    else setError(result.error ?? 'Could not save your note.');
  };

  return (
    <div className={styles.finishedControls}>
      <div className={styles.ratingRow} role="group" aria-label={`Rating for ${entry.title}`}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            className={styles.ratingBtn}
            aria-pressed={rating === value}
            aria-label={`Rate ${value} out of 5`}
            disabled={busy}
            data-testid={`reading-rating-${entry.id}-${value}`}
            onClick={() => void saveRating(value)}
          >
            {value}
          </button>
        ))}
      </div>
      {editingNote ? (
        <form onSubmit={saveNote} noValidate>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Review note</span>
            <textarea
              rows={2}
              maxLength={400}
              className={styles.textarea}
              value={note}
              data-testid={`reading-note-input-${entry.id}`}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className={styles.actionRow}>
            <Button type="submit" variant="secondary" size="md" disabled={busy}>
              Save note
            </Button>
            <Button type="button" variant="underline" size="md" onClick={() => setEditingNote(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className={styles.miniBtn}
          data-testid={`reading-note-edit-${entry.id}`}
          onClick={() => setEditingNote(true)}
        >
          {entry.reviewNote ? 'Edit note' : 'Add a note'}
        </button>
      )}
      {error ? <p className={styles.inlineError} role="alert">{error}</p> : null}
    </div>
  );
}
