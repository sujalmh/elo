import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import {
  createReadingEntry,
  getReadingOverview,
  logReadingSession,
  searchBooks,
  updateReadingEntry,
} from '@/api/endpoints';
import type {
  BookSearchResult,
  ReadingEntry,
  ReadingOverviewResponse,
  ReadingRecommendation,
  ReadingStatus,
} from '@/api/contracts';
import { colors, fonts, shadows } from '@/theme/tokens';
import {
  Badge,
  Btn,
  Card,
  Chip,
  ErrorBanner,
  ErrorState,
  Field,
  NoticeBanner,
  ProgressBar,
  Screen,
  SectionHeader,
  Sheet,
  Txt,
} from '@/components/ui';
import { LeafCheck } from '@/components/icons';
import { Reveal } from '@/components/painted/Motion';
import { formatMinutes, formatProofDate } from '@/lib/format';

const STATUS_LABEL: Record<ReadingStatus, string> = {
  want: 'Want to read',
  reading: 'Reading',
  finished: 'Finished',
};

function BookCover({ entry, size = 'md' }: { entry: ReadingEntry; size?: 'sm' | 'md' }) {
  const small = size === 'sm';
  if (entry.coverUrl) {
    return (
      <Image
        source={{ uri: entry.coverUrl }}
        style={[styles.cover, small && styles.coverSm]}
        resizeMode="cover"
      />
    );
  }
  return (
    <View style={[styles.cover, styles.coverFallback, small && styles.coverSm]}>
      <Txt style={{ fontSize: small ? 18 : 26 }}>📖</Txt>
    </View>
  );
}

function StatPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statPill}>
      <Txt style={styles.statValue} numberOfLines={1}>
        {value}
      </Txt>
      <Txt variant="tiny" numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

export default function ReadingScreen() {
  const params = useLocalSearchParams<{ skillId?: string }>();
  const skillId = typeof params.skillId === 'string' ? params.skillId : '';
  const { bootstrap } = useAuth();
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);
  const skill = skills.find((s) => s.id === skillId);
  const skillName = skill?.name ?? 'Reading';

  const [overview, setOverview] = useState<ReadingOverviewResponse | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add book sheet
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<BookSearchResult[]>([]);
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusyId, setAddBusyId] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualAuthors, setManualAuthors] = useState('');
  const [manualPages, setManualPages] = useState('');

  // Log session sheet
  const [logOpen, setLogOpen] = useState(false);
  const [logPages, setLogPages] = useState('');
  const [logMinutes, setLogMinutes] = useState('');
  const [logNote, setLogNote] = useState('');
  const [logError, setLogError] = useState<string | null>(null);
  const [logBusy, setLogBusy] = useState(false);

  // Progress sheet
  const [progressOpen, setProgressOpen] = useState(false);
  const [editPage, setEditPage] = useState('');
  const [editTotal, setEditTotal] = useState('');
  const [editStatus, setEditStatus] = useState<ReadingStatus>('reading');
  const [editError, setEditError] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [startBusyId, setStartBusyId] = useState<string | null>(null);

  // Recommendations
  const [recBusyId, setRecBusyId] = useState<string | null>(null);
  const [recAdded, setRecAdded] = useState<Record<string, boolean>>({});
  const [recError, setRecError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!skillId) {
      setLoadError('Open Reading from your Reading skill.');
      setLoadState('error');
      return;
    }
    setLoadError(null);
    try {
      const res = await getReadingOverview(skillId);
      setOverview(res);
      setLoadState('ready');
    } catch (err) {
      setLoadError(errorMessage(err));
      setLoadState('error');
    }
  }, [skillId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const openAdd = () => {
    setQuery('');
    setResults([]);
    setSearched(false);
    setSearching(false);
    setAddError(null);
    setAddBusyId(null);
    setManualTitle('');
    setManualAuthors('');
    setManualPages('');
    setAddOpen(true);
  };

  const runSearch = async () => {
    const q = query.trim();
    if (q.length < 2) {
      setAddError('Type at least 2 characters of the title or author.');
      return;
    }
    if (searching) return;
    setAddError(null);
    setSearching(true);
    setSearched(false);
    try {
      const res = await searchBooks(q);
      setResults(res.results);
      setSearched(true);
    } catch (err) {
      setAddError(errorMessage(err));
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const addRecommendation = async (rec: ReadingRecommendation) => {
    if (recBusyId || !overview) return;
    setRecError(null);
    setRecBusyId(rec.bookId);
    try {
      await createReadingEntry({ skillId, bookId: rec.bookId, status: 'want' });
      setRecAdded((prev) => ({ ...prev, [rec.bookId]: true }));
      await load();
      setNotice(`Added “${rec.title}” to your Reading shelf.`);
    } catch (err) {
      setRecError(errorMessage(err));
    } finally {
      setRecBusyId(null);
    }
  };

  const addFromSearch = async (book: BookSearchResult) => {
    if (addBusyId || !overview) return;
    setAddError(null);
    setAddBusyId(book.bookId);
    try {
      await createReadingEntry({
        skillId,
        bookId: book.bookId,
        status: overview.current ? 'want' : 'reading',
      });
      await load();
      setAddBusyId(null);
      setAddOpen(false);
      setNotice(`Added “${book.title}” to your Reading shelf.`);
    } catch (err) {
      setAddError(errorMessage(err));
      setAddBusyId(null);
    }
  };

  const addManual = async () => {
    if (addBusyId || !overview) return;
    const title = manualTitle.trim();
    if (!title) {
      setAddError('Add a book title.');
      return;
    }
    const authors = manualAuthors
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, 5);
    const pagesRaw = manualPages.trim();
    const pages = pagesRaw ? Number(pagesRaw) : undefined;
    if (pages !== undefined && (!Number.isInteger(pages) || pages < 1 || pages > 20000)) {
      setAddError('Total pages must be a whole number between 1 and 20000.');
      return;
    }
    setAddError(null);
    setAddBusyId('manual');
    try {
      await createReadingEntry({
        skillId,
        manual: {
          title,
          ...(authors.length > 0 ? { authors } : {}),
          ...(pages !== undefined ? { totalPages: pages } : {}),
        },
        status: overview.current ? 'want' : 'reading',
      });
      await load();
      setAddBusyId(null);
      setAddOpen(false);
      setNotice(`Added “${title}” to your Reading shelf.`);
    } catch (err) {
      setAddError(errorMessage(err));
      setAddBusyId(null);
    }
  };

  const openLog = () => {
    if (!overview?.current) return;
    setLogPages('');
    setLogMinutes('');
    setLogNote('');
    setLogError(null);
    setLogOpen(true);
  };

  const submitLog = async () => {
    if (!overview?.current || logBusy) return;
    const pages = Number(logPages.trim());
    if (!logPages.trim() || !Number.isInteger(pages) || pages < 1 || pages > 5000) {
      setLogError('Enter how many pages you read (a whole number, at least 1).');
      return;
    }
    let minutes: number | undefined;
    if (logMinutes.trim()) {
      minutes = Number(logMinutes.trim());
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        setLogError('Minutes must be a whole number between 1 and 1440.');
        return;
      }
    }
    setLogError(null);
    setLogBusy(true);
    try {
      await logReadingSession(overview.current.id, {
        pages,
        ...(minutes !== undefined ? { minutes } : {}),
        ...(logNote.trim() ? { note: logNote.trim() } : {}),
      });
      await load();
      setLogBusy(false);
      setLogOpen(false);
      setNotice(`Logged ${pages} ${pages === 1 ? 'page' : 'pages'} of “${overview.current.title}”.`);
    } catch (err) {
      setLogError(errorMessage(err));
      setLogBusy(false);
    }
  };

  const openProgress = () => {
    if (!overview?.current) return;
    setEditPage(String(overview.current.currentPage));
    setEditTotal(overview.current.totalPages != null ? String(overview.current.totalPages) : '');
    setEditStatus(overview.current.status);
    setEditError(null);
    setProgressOpen(true);
  };

  const submitProgress = async () => {
    if (!overview?.current || editBusy) return;
    const page = Number(editPage.trim());
    if (!editPage.trim() || !Number.isInteger(page) || page < 0 || page > 20000) {
      setEditError('Current page must be a whole number between 0 and 20000.');
      return;
    }
    let total: number | undefined;
    if (editTotal.trim()) {
      total = Number(editTotal.trim());
      if (!Number.isInteger(total) || total < 1 || total > 20000) {
        setEditError('Total pages must be a whole number between 1 and 20000.');
        return;
      }
    }
    /* Marking a book finished means it is complete: move progress to the last page so a
       finished book never keeps a stale "4% · Page 12 of 323" reading position. */
    const knownTotal = total ?? overview.current.totalPages ?? null;
    const nextPage =
      editStatus === 'finished' && knownTotal != null && page < knownTotal ? knownTotal : page;
    setEditError(null);
    setEditBusy(true);
    try {
      await updateReadingEntry(overview.current.id, {
        currentPage: nextPage,
        ...(total !== undefined ? { totalPages: total } : {}),
        status: editStatus,
      });
      await load();
      setEditBusy(false);
      setProgressOpen(false);
      setNotice(editStatus === 'finished' ? 'Marked as finished.' : 'Progress updated.');
    } catch (err) {
      setEditError(errorMessage(err));
      setEditBusy(false);
    }
  };

  const startBook = async (entry: ReadingEntry) => {
    if (startBusyId) return;
    setStartBusyId(entry.id);
    setNotice(null);
    try {
      await updateReadingEntry(entry.id, { status: 'reading' });
      await load();
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setStartBusyId(null);
    }
  };

  if (loadState === 'loading' && !overview) {
    return (
      <Screen>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.indigo} />
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 12 }}>
            Loading your Reading shelf…
          </Txt>
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <Screen>
        <ErrorState
          title="We couldn't load Reading"
          message={loadError ?? 'Check your connection and try again.'}
          onRetry={() => {
            setLoadState('loading');
            void load();
          }}
        />
        <Btn
          label="Back"
          variant="secondary"
          size="md"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/skills' as never);
          }}
          style={{ marginTop: 12 }}
        />
      </Screen>
    );
  }

  const current = overview.current;
  const shelfOthers = overview.shelf.filter((e) => e.id !== current?.id);

  return (
    <Screen bottomPad={48}>
      <View style={styles.topRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/skills' as never);
          }}
          hitSlop={8}
          style={styles.backPill}
        >
          <Txt variant="label">‹ Back</Txt>
        </Pressable>
        <Txt variant="eyebrow">Books inside {skillName}</Txt>
        <View style={{ width: 52 }} />
      </View>

      <Txt variant="hero" style={{ marginTop: 12 }}>
        Reading
      </Txt>
      <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4 }}>
        Log pages, keep a steady pace, then take a Reading proof through the normal practice flow.
      </Txt>

      {notice ? (
        <View style={{ marginTop: 12 }}>
          <NoticeBanner tone="success" message={notice} />
        </View>
      ) : null}
      {loadError ? (
        <View style={{ marginTop: 12 }}>
          <ErrorBanner message={loadError} onRetry={() => void load()} />
        </View>
      ) : null}

      {/* 7-day pace */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.statsStrip}
        style={{ marginHorizontal: -20, marginTop: 14 }}
      >
        <StatPill label="Pages / day (7d)" value={overview.pagesPerDay7d.toFixed(1)} />
        <StatPill label="Pages this week" value={String(overview.pagesThisWeek)} />
        <StatPill label="Minutes this week" value={String(overview.minutesThisWeek)} />
        <StatPill label="Active days" value={`${overview.activeDaysThisWeek}/7`} />
        <StatPill label="Finished books" value={String(overview.finishedCount)} />
      </ScrollView>

      {/* Current book */}
      <SectionHeader
        title="Current book"
        right={
          <Pressable onPress={openAdd} hitSlop={8} accessibilityRole="button">
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              + Add book
            </Txt>
          </Pressable>
        }
      />
      {current ? (
        <Card tone="cream">
          <View style={styles.currentRow}>
            <BookCover entry={current} />
            <View style={styles.flex}>
              <Txt variant="heading" numberOfLines={3}>
                {current.title}
              </Txt>
              {current.authors.length > 0 ? (
                <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 2 }} numberOfLines={2}>
                  {current.authors.join(', ')}
                </Txt>
              ) : null}
              <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Badge label={STATUS_LABEL[current.status]} tone="leaf" />
                {current.progressPct != null ? (
                  <Txt variant="tiny">{Math.round(current.progressPct)}%</Txt>
                ) : null}
              </View>
            </View>
          </View>

          <View style={{ marginTop: 12 }}>
            <ProgressBar
              value={(current.progressPct ?? 0) / 100}
              color={colors.leaf}
              height={12}
            />
            <Txt variant="small" style={{ marginTop: 6 }}>
              {current.totalPages != null
                ? `Page ${current.currentPage} of ${current.totalPages}`
                : `Page ${current.currentPage} · no page total set`}
            </Txt>
          </View>

          <Btn
            testID="reading-log-open"
            label="Log reading session"
            onPress={openLog}
            style={{ marginTop: 14 }}
          />
          <Pressable onPress={openProgress} hitSlop={8} style={styles.linkBtn} accessibilityRole="button">
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              Edit progress or mark finished
            </Txt>
          </Pressable>
        </Card>
      ) : (
        <Card tone="marigoldSoft">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LeafCheck size={20} />
            <Txt variant="subhead">Start a book</Txt>
          </View>
          <Txt variant="body" style={{ marginTop: 6 }}>
            Search Open Library or add a book manually. Log pages as you read and Elo tracks your 7-day pace.
          </Txt>
          <Btn label="Add a book" onPress={openAdd} style={{ marginTop: 14 }} testID="reading-add-open" />
        </Card>
      )}

      {/* Shelf */}
      {shelfOthers.length > 0 ? (
        <>
          <SectionHeader title="Your shelf" caption="Want to read and finished books" />
          <Card padded={false} style={{ overflow: 'hidden' }}>
            {shelfOthers.map((entry, index) => (
              <View
                key={entry.id}
                style={[styles.shelfRow, index < shelfOthers.length - 1 && styles.rowBorder]}
              >
                <BookCover entry={entry} size="sm" />
                <View style={styles.flex}>
                  <Txt variant="bodyMedium" numberOfLines={2}>
                    {entry.title}
                  </Txt>
                  {entry.authors.length > 0 ? (
                    <Txt variant="tiny" numberOfLines={1}>
                      {entry.authors.join(', ')}
                    </Txt>
                  ) : null}
                  <View style={{ marginTop: 4 }}>
                    <Badge
                      label={STATUS_LABEL[entry.status]}
                      tone={entry.status === 'finished' ? 'leaf' : entry.status === 'reading' ? 'marigold' : 'neutral'}
                    />
                  </View>
                </View>
                {entry.status === 'want' ? (
                  <Btn
                    label={startBusyId === entry.id ? '…' : 'Start'}
                    variant="secondary"
                    size="sm"
                    full={false}
                    loading={startBusyId === entry.id}
                    onPress={() => void startBook(entry)}
                  />
                ) : entry.status === 'finished' ? (
                  <LeafCheck size={18} />
                ) : entry.status === 'reading' && entry.progressPct != null ? (
                  <Txt variant="label" color={colors.inkSoft}>
                    {Math.round(entry.progressPct)}%
                  </Txt>
                ) : null}
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {/* Recommendations (hidden when the server has none yet) */}
      {overview.recommendations.length > 0 ? (
        <>
          <SectionHeader title="Next to read" caption="Picked for you by Elo" />
          {recError ? <ErrorBanner message={recError} /> : null}
          <View style={{ gap: 10 }} testID="reading-recs">
            {overview.recommendations.slice(0, 3).map((rec, index) => {
              const added =
                Boolean(recAdded[rec.bookId]) ||
                overview.shelf.some((entry) => entry.bookId === rec.bookId) ||
                overview.current?.bookId === rec.bookId;
              const busy = recBusyId === rec.bookId;
              return (
                <Reveal key={rec.bookId} delay={index * 70} y={12}>
                <Card tone="cream" style={styles.recCard}>
                  <View style={styles.recRow} testID={`reading-rec-${index}`}>
                    {rec.coverUrl ? (
                      <Image source={{ uri: rec.coverUrl }} style={styles.recCover} resizeMode="cover" />
                    ) : (
                      <View style={[styles.recCover, styles.coverFallback]}>
                        <Txt style={{ fontSize: 18 }}>📖</Txt>
                      </View>
                    )}
                    <View style={styles.flex}>
                      <Txt variant="bodyMedium" numberOfLines={2}>
                        {rec.title}
                      </Txt>
                      {rec.authors.length > 0 ? (
                        <Txt variant="tiny" numberOfLines={1}>
                          {rec.authors.join(', ')}
                        </Txt>
                      ) : null}
                      <Txt variant="small" style={{ marginTop: 4 }}>
                        Why this? {rec.reason}
                      </Txt>
                      <Btn
                        testID={`reading-rec-add-${index}`}
                        label={added ? 'Added to shelf' : busy ? 'Adding…' : 'Add to your shelf'}
                        variant="secondary"
                        size="sm"
                        full={false}
                        loading={busy}
                        disabled={added || recBusyId !== null}
                        onPress={() => void addRecommendation(rec)}
                        style={{ marginTop: 8 }}
                      />
                    </View>
                  </View>
                </Card>
                </Reveal>
              );
            })}
          </View>
        </>
      ) : null}

      {/* Recent sessions */}
      <SectionHeader title="Recent sessions" />
      {overview.recentSessions.length === 0 ? (
        <Card tone="paper">
          <Txt variant="small">No reading sessions logged yet.</Txt>
        </Card>
      ) : (
        <Card padded={false} style={{ overflow: 'hidden' }}>
          {overview.recentSessions.slice(0, 10).map((session, index, list) => (
            <View
              key={session.id}
              style={[styles.sessionRow, index < list.length - 1 && styles.rowBorder]}
            >
              <View style={styles.sessionDate}>
                <Txt variant="label">{formatProofDate(session.proofDate)}</Txt>
              </View>
              <View style={styles.flex}>
                <Txt variant="bodyMedium" numberOfLines={1}>
                  {session.pages} {session.pages === 1 ? 'page' : 'pages'}
                  {session.minutes > 0 ? ` · ${formatMinutes(session.minutes)}` : ''}
                </Txt>
                <Txt variant="small" numberOfLines={1}>
                  {session.bookTitle}
                  {session.note?.trim() ? ` · ${session.note.trim()}` : ''}
                </Txt>
              </View>
            </View>
          ))}
        </Card>
      )}

      <Txt variant="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
        Crew reading visibility is controlled in You. Log a Reading practice from Today to take a proof.
      </Txt>

      {/* Add book sheet */}
      <Sheet
        visible={addOpen}
        onClose={() => {
          if (!addBusyId && !searching) setAddOpen(false);
        }}
        title="Add a book"
        footer={
          <Btn
            label={addBusyId === 'manual' ? 'Adding…' : 'Add manually'}
            variant="secondary"
            size="md"
            onPress={() => void addManual()}
            loading={addBusyId === 'manual'}
            disabled={!manualTitle.trim() || (addBusyId !== null && addBusyId !== 'manual')}
          />
        }
      >
        {addError ? <ErrorBanner message={addError} /> : null}
        <Field
          label="Search Open Library"
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            if (addError) setAddError(null);
          }}
          placeholder="Title or author"
          returnKeyType="search"
          onSubmitEditing={() => void runSearch()}
          editable={!searching && !addBusyId}
        />
        <Btn
          label={searching ? 'Searching…' : 'Search books'}
          variant="indigo"
          size="md"
          onPress={() => void runSearch()}
          loading={searching}
          disabled={query.trim().length < 2 || addBusyId !== null}
        />

        {searched && results.length === 0 && !searching ? (
          <Txt variant="small" style={{ marginTop: 12 }}>
            No matches found. Try a different spelling, or add the book manually below.
          </Txt>
        ) : null}

        {results.length > 0 ? (
          <View style={{ marginTop: 12 }}>
            {results.map((book) => (
              <View key={book.bookId} style={styles.resultRow}>
                {book.coverUrl ? (
                  <Image source={{ uri: book.coverUrl }} style={styles.resultCover} />
                ) : (
                  <View style={[styles.resultCover, styles.coverFallback]}>
                    <Txt style={{ fontSize: 16 }}>📖</Txt>
                  </View>
                )}
                <View style={styles.flex}>
                  <Txt variant="bodyMedium" numberOfLines={2}>
                    {book.title}
                  </Txt>
                  <Txt variant="tiny" numberOfLines={1}>
                    {book.authors.join(', ') || 'Unknown author'}
                    {book.pageCount ? ` · ${book.pageCount} pages` : ''}
                  </Txt>
                </View>
                <Btn
                  label={addBusyId === book.bookId ? '…' : 'Add'}
                  variant="secondary"
                  size="sm"
                  full={false}
                  loading={addBusyId === book.bookId}
                  disabled={addBusyId !== null}
                  onPress={() => void addFromSearch(book)}
                />
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.manualDivider} />
        <Txt variant="label" style={{ marginBottom: 8 }}>
          Add manually
        </Txt>
        <Field
          label="Book title"
          value={manualTitle}
          onChangeText={(text) => {
            setManualTitle(text);
            if (addError) setAddError(null);
          }}
          placeholder="e.g. The Almanack of Naval Ravikant"
          maxLength={200}
          editable={!addBusyId}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field
            style={styles.flex}
            label="Author(s) (optional)"
            value={manualAuthors}
            onChangeText={setManualAuthors}
            placeholder="Comma separated"
            editable={!addBusyId}
          />
          <Field
            style={{ width: 108 }}
            label="Pages"
            value={manualPages}
            onChangeText={(text) => setManualPages(text.replace(/[^0-9]/g, ''))}
            placeholder="Optional"
            keyboardType="number-pad"
            editable={!addBusyId}
          />
        </View>
      </Sheet>

      {/* Log session sheet */}
      <Sheet
        visible={logOpen}
        onClose={() => {
          if (!logBusy) setLogOpen(false);
        }}
        title="Log reading"
        footer={
          <>
            {logError ? <ErrorBanner message={logError} /> : null}
            <Btn
              testID="reading-log-submit"
              label={logBusy ? 'Saving your reading…' : 'Save reading session'}
              onPress={() => void submitLog()}
              loading={logBusy}
              disabled={!logPages.trim()}
            />
          </>
        }
      >
        {current ? (
          <Txt variant="small" style={{ marginBottom: 10 }}>
            {current.title} · page {current.currentPage}
            {current.totalPages != null ? ` of ${current.totalPages}` : ''}
          </Txt>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field
            testID="reading-log-pages"
            style={styles.flex}
            label="Pages read"
            value={logPages}
            onChangeText={(text) => {
              setLogPages(text.replace(/[^0-9]/g, ''));
              if (logError) setLogError(null);
            }}
            placeholder="e.g. 12"
            keyboardType="number-pad"
            editable={!logBusy}
          />
          <Field
            style={styles.flex}
            label="Minutes (optional)"
            value={logMinutes}
            onChangeText={(text) => setLogMinutes(text.replace(/[^0-9]/g, ''))}
            placeholder="e.g. 25"
            keyboardType="number-pad"
            editable={!logBusy}
          />
        </View>
        <Field
          label="Note (optional)"
          value={logNote}
          onChangeText={setLogNote}
          placeholder="What stood out?"
          maxLength={200}
          multiline
          inputStyle={{ minHeight: 76 }}
          editable={!logBusy}
        />
        <Txt variant="tiny">Logging pages also moves your current page forward.</Txt>
      </Sheet>

      {/* Progress sheet */}
      <Sheet
        visible={progressOpen}
        onClose={() => {
          if (!editBusy) setProgressOpen(false);
        }}
        title="Update progress"
        footer={
          <>
            {editError ? <ErrorBanner message={editError} /> : null}
            <Btn
              label={editBusy ? 'Saving…' : 'Save progress'}
              onPress={() => void submitProgress()}
              loading={editBusy}
            />
          </>
        }
      >
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field
            style={styles.flex}
            label="Current page"
            value={editPage}
            onChangeText={(text) => setEditPage(text.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            editable={!editBusy}
          />
          <Field
            style={styles.flex}
            label="Total pages"
            value={editTotal}
            onChangeText={(text) => setEditTotal(text.replace(/[^0-9]/g, ''))}
            placeholder="Optional"
            keyboardType="number-pad"
            editable={!editBusy}
          />
        </View>
        <Txt variant="label" style={{ marginBottom: 8 }}>
          Status
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['want', 'reading', 'finished'] as ReadingStatus[]).map((status) => (
            <Chip
              key={status}
              label={STATUS_LABEL[status]}
              selected={editStatus === status}
              onPress={() => {
                setEditStatus(status);
                if (status === 'finished') {
                  /* Show the finish line: move the page field to the last page (100%). */
                  const known =
                    editTotal.trim() ||
                    (overview.current?.totalPages != null ? String(overview.current.totalPages) : '');
                  if (known) setEditPage(known);
                }
              }}
              tone="marigold"
            />
          ))}
        </View>
        {editStatus === 'finished' ? (
          <Txt variant="tiny" style={{ marginTop: 10 }}>
            Finished books count as 100% read — current page moves to the last page.
          </Txt>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8 },
  backPill: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.cream,
  },
  statsStrip: { paddingHorizontal: 20, gap: 10, paddingBottom: 4 },
  statPill: {
    width: 124,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.cream,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...shadows.cardSmall,
  },
  statValue: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: colors.ink },
  cover: {
    width: 66,
    height: 96,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  coverSm: { width: 40, height: 58 },
  coverFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.marigoldSoft },
  recCard: { padding: 12 },
  recRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  recCover: {
    width: 54,
    height: 78,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  currentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  linkBtn: { alignSelf: 'center', marginTop: 12, paddingVertical: 4, paddingHorizontal: 8 },
  shelfRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  rowBorder: { borderBottomWidth: 1.5, borderBottomColor: 'rgba(27,26,47,0.10)' },
  sessionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  sessionDate: { width: 72 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1.5,
    borderBottomColor: 'rgba(27,26,47,0.08)',
  },
  resultCover: {
    width: 36,
    height: 52,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  manualDivider: {
    height: 2,
    backgroundColor: 'rgba(27,26,47,0.10)',
    marginVertical: 16,
  },
  addSearchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
});
