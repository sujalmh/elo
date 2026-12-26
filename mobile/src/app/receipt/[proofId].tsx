import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  Share as RNShare,
  StyleSheet,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useAuth } from '@/state/auth';
import { errorMessage, isApiError } from '@/api/client';
import { createShareCard, getReceipt, speakOllie } from '@/api/endpoints';
import {
  CHECK_KEYS,
  MAX_CUSTOM_QUOTE_CHARS,
  type CheckKey,
  type ProofStatus,
  type ReceiptResponse,
  type ShareCardResponse,
} from '@/api/contracts';
import { colors, fonts, radii } from '@/theme/tokens';
import {
  Badge,
  Btn,
  Card,
  Chip,
  ErrorBanner,
  ErrorState,
  Field,
  NoticeBanner,
  ProofTiles,
  Ribbon,
  ScoreMedallion,
  Screen,
  Sheet,
  ToggleRow,
  Txt,
  TopBar,
} from '@/components/ui';
import { CheckIcon, LeafCheck, OwlMark, VolumeIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { eventLabel, proofFailureReason } from '@/lib/format';

const PROCESSING: readonly ProofStatus[] = ['draft', 'uploaded', 'transcribing', 'phase_a', 'scoring'];

const CHECK_LABELS: Record<CheckKey, string> = {
  evidence: 'Evidence',
  explain: 'Explain',
  struggle: 'Struggle',
};

/* ------------------------------------------------------------------ */
/* Ollie voice                                                          */
/* ------------------------------------------------------------------ */

function AutoPlayButton({ url, onUnavailable }: { url: string; onUnavailable: () => void }) {
  const player = useAudioPlayer({ uri: url });
  const status = useAudioPlayerStatus(player);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    try {
      player.play();
    } catch {
      onUnavailable();
    }
  }, [player, onUnavailable]);

  const toggle = async () => {
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
        await player.seekTo(0);
      }
      player.play();
    } catch {
      onUnavailable();
    }
  };

  return (
    <Btn
      label={status.playing ? 'Stop Ollie' : 'Play Ollie again'}
      variant="secondary"
      size="md"
      onPress={() => void toggle()}
      icon={<VolumeIcon size={18} />}
    />
  );
}

function HearOllieButton({ text }: { text: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');

  const findVoice = async () => {
    if (state === 'loading' || state === 'ready') return;
    setState('loading');
    try {
      const res = await speakOllie(text);
      if (!res?.audioUrl) {
        setState('unavailable');
        return;
      }
      setUrl(res.audioUrl);
      setState('ready');
    } catch {
      setState('unavailable');
    }
  };

  if (state === 'ready' && url) {
    return <AutoPlayButton url={url} onUnavailable={() => setState('unavailable')} />;
  }

  return (
    <View>
      <Btn
        testID="receipt-hear-ollie"
        label={state === 'loading' ? 'Finding Ollie’s voice…' : 'Hear Ollie'}
        variant="secondary"
        size="md"
        onPress={() => void findVoice()}
        loading={state === 'loading'}
        icon={<VolumeIcon size={18} />}
      />
      {state === 'unavailable' ? (
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 6 }}>
          Ollie&apos;s voice isn&apos;t available right now. You can still read the note above.
        </Txt>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Painted card preview                                                 */
/* ------------------------------------------------------------------ */

interface PreviewCardProps {
  issueNo: number;
  event: string;
  score: number;
  capped: boolean;
  isRescue: boolean;
  isBaseline: boolean;
  grid: ReceiptResponse['proof']['grid'];
  uncertain?: ReceiptResponse['proof']['uncertain'];
  quote: string;
  sharerName: string;
  skillName: string | null;
  streak: number;
  beat: { k: number; of: number } | null;
  url?: string | null;
  photoUrl?: string | null;
  compact?: boolean;
}

function PaintedProofCard(props: PreviewCardProps) {
  const {
    issueNo,
    event,
    score,
    capped,
    isRescue,
    isBaseline,
    grid,
    uncertain,
    quote,
    sharerName,
    skillName,
    streak,
    beat,
    url,
    photoUrl,
    compact = false,
  } = props;
  return (
    <View style={[styles.proofCard, compact && { marginBottom: 0 }]}>
      <View style={styles.cardBand}>
        <View style={styles.flex}>
          <Txt variant="eyebrow" color={colors.cream} style={{ opacity: 0.85 }}>
            Elo · Issue {String(issueNo).padStart(2, '0')}
          </Txt>
          <Txt variant="heading" color={colors.cream} style={{ marginTop: 2 }}>
            {event}
          </Txt>
        </View>
        <Ribbon tone="marigold">{`${streak}-day streak`}</Ribbon>
      </View>

      <View style={styles.cardBody}>
        <View style={styles.cardCenter}>
          <ScoreMedallion score={score} capped={capped} size={compact ? 104 : 124} />
          <View style={styles.cardBadges}>
            {isBaseline ? <Badge label="Baseline" tone="indigo" /> : null}
            {isRescue ? <Badge label="Rescue · 6.0 cap" tone="vermilion" /> : null}
            {capped ? <Badge label="Capped" tone="marigold" /> : null}
          </View>
        </View>

        <View style={styles.cardWho}>
          <Txt variant="bodyMedium">{sharerName}</Txt>
          {skillName ? (
            <>
              <Txt variant="small" color={colors.inkSoft}>
                {' · '}
              </Txt>
              <Txt variant="bodyMedium">{skillName}</Txt>
            </>
          ) : null}
        </View>

        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={styles.cardPhoto} />
        ) : null}

        <View style={styles.cardTiles}>
          <ProofTiles grid={grid} uncertain={uncertain} />
        </View>

        {quote ? (
          <View style={styles.quoteBox}>
            <Txt variant="subhead" style={{ fontFamily: fonts.displayItalic, fontSize: 18, lineHeight: 25 }}>
              “{quote}”
            </Txt>
          </View>
        ) : null}

        <View style={styles.cardFoot}>
          <Txt variant="tiny" color={colors.inkSoft}>
            {beat ? `Beat ${beat.k} of ${beat.of} · ` : ''}
            No. {String(issueNo).padStart(2, '0')}
          </Txt>
          {url ? (
            <Txt variant="tiny" color={colors.indigo} numberOfLines={1} style={{ maxWidth: 190 }}>
              {url.replace(/^https?:\/\//, '')}
            </Txt>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Receipt screen                                                       */
/* ------------------------------------------------------------------ */

export default function ReceiptScreen() {
  const params = useLocalSearchParams<{ proofId?: string }>();
  const proofId = typeof params.proofId === 'string' ? params.proofId : '';
  const { bootstrap } = useAuth();
  const profileName = bootstrap?.profile.displayName?.trim() || 'You';

  const [receipt, setReceipt] = useState<ReceiptResponse | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(proofId ? 'loading' : 'error');
  const [loadError, setLoadError] = useState<string | null>(proofId ? null : 'We could not find this proof.');
  const [reloadKey, setReloadKey] = useState(0);

  const [shareOpen, setShareOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [customText, setCustomText] = useState('');
  const [skillVisible, setSkillVisible] = useState(true);
  const [card, setCard] = useState<ShareCardResponse | null>(null);
  const [cardSaving, setCardSaving] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);

  const applyReceipt = useCallback((res: ReceiptResponse) => {
    setReceipt(res);
    setCard(res.share.card ?? null);
    const candidates = res.share.candidates;
    if (res.share.card) {
      const q = res.share.card.preview.quote;
      const idx = candidates.indexOf(q);
      if (idx >= 0) {
        setSelectedIndex(idx);
        setCustomText('');
      } else {
        setSelectedIndex(null);
        setCustomText(q);
      }
    } else if (candidates.length > 0) {
      if (res.quote) {
        const idx = candidates.indexOf(res.quote);
        if (idx >= 0) {
          setSelectedIndex(idx);
          setCustomText('');
        } else {
          setSelectedIndex(null);
          setCustomText(res.quote);
        }
      } else {
        setSelectedIndex(0);
        setCustomText('');
      }
    } else {
      setSelectedIndex(null);
      setCustomText(res.quote ?? '');
    }
  }, []);

  useEffect(() => {
    if (!proofId) return undefined;
    let alive = true;
    getReceipt(proofId)
      .then((res) => {
        if (!alive) return;
        applyReceipt(res);
        setLoadState('ready');
      })
      .catch((err) => {
        if (!alive) return;
        if (isApiError(err) && err.status === 404) {
          setLoadError('That proof could not be found.');
        } else {
          setLoadError(errorMessage(err));
        }
        setLoadState('error');
      });
    return () => {
      alive = false;
    };
  }, [proofId, reloadKey, applyReceipt]);

  // Redirect back to Ollie if the proof is still waiting for an answer.
  useEffect(() => {
    if (receipt?.proof.status === 'awaiting_answer') {
      router.replace(`/ollie/${encodeURIComponent(proofId)}` as never);
    }
  }, [receipt, proofId]);

  // Poll while Ollie is still marking the proof.
  const processing = Boolean(receipt && PROCESSING.includes(receipt.proof.status));
  useEffect(() => {
    if (!processing || !proofId) return undefined;
    const timer = setInterval(() => {
      getReceipt(proofId)
        .then((res) => {
          setReceipt(res);
          setCard(res.share.card ?? null);
        })
        .catch(() => {
          // keep polling; manual refresh is available too
        });
    }, 2600);
    return () => clearInterval(timer);
  }, [processing, proofId]);

  const clearCopiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (clearCopiedTimer.current) clearTimeout(clearCopiedTimer.current);
    },
    [],
  );

  const candidates = receipt?.share.candidates ?? [];
  const customMode = selectedIndex === null;
  const quote = selectedIndex !== null ? (candidates[selectedIndex] ?? '') : customText.trim();
  const quoteValid = customMode
    ? quote.length > 0 && quote.length <= MAX_CUSTOM_QUOTE_CHARS
    : quote.length > 0;
  const skillName = receipt?.skillName?.trim() || null;
  const skillAvailable = Boolean(skillName) && !receipt?.proof.isBaseline;
  const effectiveSkillVisible = skillVisible && skillAvailable;

  const showShare = Boolean(receipt && receipt.proof.status === 'scored' && !receipt.proof.isBonus && receipt.proof.mode !== 'bonus');

  const shareNative = async (target: ShareCardResponse) => {
    const message = target.text.includes(target.url) ? target.text : `${target.text}\n${target.url}`;
    try {
      await RNShare.share({ title: 'Elo proof card', message, url: target.url });
    } catch {
      // user dismissed or share failed; copy buttons remain
    }
  };

  const createAndShare = async () => {
    if (!receipt || !quoteValid || cardSaving) return;
    setCardSaving(true);
    setCardError(null);
    try {
      const res = await createShareCard(receipt.proof.id, {
        quote,
        custom: customMode,
        skillVisible: effectiveSkillVisible,
      });
      setCard(res);
      setCardSaving(false);
      await shareNative(res);
    } catch (err) {
      setCardError(errorMessage(err));
      setCardSaving(false);
    }
  };

  const copy = async (kind: 'text' | 'link') => {
    if (!card) return;
    await Clipboard.setStringAsync(kind === 'text' ? card.text : card.url);
    setCopied(kind);
    if (clearCopiedTimer.current) clearTimeout(clearCopiedTimer.current);
    clearCopiedTimer.current = setTimeout(() => setCopied(null), 1800);
  };

  /* ----------------------------- states ----------------------------- */

  if (loadState === 'loading' && !receipt) {
    return (
      <Screen>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <View style={styles.centerBox}>
          <OwlMark size={84} />
          <ActivityIndicator size="small" color={colors.indigo} style={{ marginTop: 16 }} />
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 10 }}>
            Reading your proof card…
          </Txt>
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !receipt) {
    return (
      <Screen>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <ErrorState
          title="We couldn't load your card"
          message={loadError ?? 'Please try again.'}
          onRetry={() => {
            setLoadState('loading');
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
        />
        <Btn
          label="Back to Today"
          variant="secondary"
          size="md"
          onPress={() => router.dismissTo('/' as never)}
          style={{ marginTop: 12 }}
        />
      </Screen>
    );
  }

  if (receipt.proof.status === 'awaiting_answer') {
    return <LaunchScreen label="Opening Ollie's question…" />;
  }

  if (processing) {
    return (
      <Screen>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <Card tone="cream" style={{ alignItems: 'center', paddingVertical: 28, marginTop: 8 }}>
          <OwlMark size={78} />
          <ActivityIndicator size="small" color={colors.indigo} style={{ marginTop: 14 }} />
          <Txt variant="heading" style={{ marginTop: 12, textAlign: 'center' }}>
            Ollie is still marking this proof.
          </Txt>
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 6, textAlign: 'center' }}>
            Give it a few seconds — this screen refreshes on its own.
          </Txt>
          <Btn
            label="Refresh now"
            variant="secondary"
            size="md"
            onPress={() => {
              setReceipt(null);
              setLoadState('loading');
              setLoadError(null);
              setReloadKey((k) => k + 1);
            }}
            style={{ marginTop: 16 }}
          />
        </Card>
        <Pressable onPress={() => router.dismissTo('/' as never)} style={styles.linkBtn} hitSlop={8}>
          <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
            Back to Today
          </Txt>
        </Pressable>
      </Screen>
    );
  }

  const proof = receipt.proof;
  const isScored = proof.status === 'scored';
  const isNeedsCrewmate = proof.status === 'needs_witness';
  const feedback = receipt.feedback;

  if (isNeedsCrewmate) {
    return (
      <Screen bottomPad={44}>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <Card tone="marigoldSoft" style={{ alignItems: 'center', paddingVertical: 24, marginTop: 8 }}>
          <View style={styles.sealedSeal}>
            <OwlMark size={64} />
          </View>
          <Txt variant="title" style={{ marginTop: 12, textAlign: 'center' }}>
            Needs a Crewmate
          </Txt>
          <Txt variant="body" style={{ marginTop: 6, textAlign: 'center' }}>
            Ollie isn&apos;t sure about this one. One Crew-mate can confirm it.
          </Txt>
          <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 8, textAlign: 'center' }}>
            Your proof is saved and your streak counts for now. It joins the League once a Crew-mate vouches.
          </Txt>
        </Card>

        {proof.transcript?.trim() ? (
          <Card tone="cream" style={{ marginTop: 14 }}>
            <Txt variant="eyebrow">What you said</Txt>
            <Txt variant="body" style={{ marginTop: 6 }}>
              {proof.transcript.trim()}
            </Txt>
          </Card>
        ) : null}
        {receipt.checkinNote ? (
          <Card tone="cream" style={{ marginTop: 14 }}>
            <Txt variant="eyebrow">What you worked on</Txt>
            <Txt variant="body" style={{ marginTop: 6 }}>
              {receipt.checkinNote}
            </Txt>
          </Card>
        ) : null}

        <Btn
          label="Refresh card"
          variant="secondary"
          size="md"
          onPress={() => {
            setLoadState('loading');
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
          style={{ marginTop: 20 }}
        />
        <Btn
          label="Back to Today"
          variant="indigo"
          onPress={() => router.dismissTo('/' as never)}
          style={{ marginTop: 10 }}
        />
      </Screen>
    );
  }

  if (!isScored) {
    return (
      <Screen bottomPad={44}>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <Card tone="vermilionSoft" style={{ paddingVertical: 22, marginTop: 8 }}>
          <Txt variant="title">This proof didn&apos;t score.</Txt>
          <Txt variant="body" style={{ marginTop: 8 }}>
            {proofFailureReason(proof.errorCode, proof.status)}
          </Txt>
          {receipt.checkinNote ? (
            <Txt variant="small" style={{ marginTop: 10 }}>
              What you worked on: {receipt.checkinNote}
            </Txt>
          ) : null}
        </Card>
        <Btn
          label="Back to Today"
          onPress={() => router.dismissTo('/' as never)}
          style={{ marginTop: 20 }}
        />
      </Screen>
    );
  }

  const score = proof.proofScore ?? 0;
  const tracker = receipt.tracker;
  const grid = proof.grid;
  const previewBeat = card?.preview.beat ?? null;

  return (
    <Screen bottomPad={48}>
      <TopBar
        title="Proof card"
        onBack={() => router.dismissTo('/' as never)}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Today"
            onPress={() => router.dismissTo('/' as never)}
            hitSlop={8}
          >
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              Done
            </Txt>
          </Pressable>
        }
      />

      <PaintedProofCard
        issueNo={proof.issueNo}
        event={eventLabel(proof.event)}
        score={score}
        capped={proof.capped}
        isRescue={proof.isRescue}
        isBaseline={proof.isBaseline}
        grid={grid}
        uncertain={proof.uncertain}
        quote={card?.preview.quote ?? receipt.quote ?? ''}
        sharerName={card?.preview.sharerName ?? profileName}
        skillName={card ? card.preview.skillName : skillName}
        streak={tracker.streak.current}
        beat={previewBeat}
        url={card?.url ?? null}
        photoUrl={receipt.practicePhotoUrl ?? null}
      />

      {/* Tracker strip */}
      <View style={styles.trackerRow}>
        <View style={styles.trackerPill}>
          <Txt variant="label">Day {tracker.seasonDay} of {tracker.seasonTotal}</Txt>
        </View>
        <View style={styles.trackerPill}>
          <LeafCheck size={16} />
          <Txt variant="label">{tracker.streak.current}-day streak</Txt>
        </View>
        {tracker.notebook ? (
          <View style={styles.trackerPill}>
            <Txt variant="label" numberOfLines={1}>
              📓 {tracker.notebook.title}
            </Txt>
          </View>
        ) : null}
      </View>

      {receipt.checkinNote ? (
        <Card tone="cream" style={{ marginTop: 14 }}>
          <Txt variant="eyebrow">What you worked on</Txt>
          <Txt variant="body" style={{ marginTop: 5 }}>
            {receipt.checkinNote}
          </Txt>
        </Card>
      ) : null}

      {/* Ollie feedback */}
      {feedback ? (
        <Card tone="cream" style={{ marginTop: 14 }}>
          <View style={styles.ollieRow}>
            <OwlMark size={44} />
            <View style={styles.flex}>
              <Txt variant="eyebrow">Ollie&apos;s note</Txt>
              <Txt variant="body" style={{ marginTop: 4 }}>
                {feedback.ollieLine}
              </Txt>
            </View>
          </View>

          <View style={styles.checkList}>
            {CHECK_KEYS.map((key) => (
              <View key={key} style={styles.checkRow}>
                <View style={styles.checkLabelCol}>
                  <Txt variant="label">{CHECK_LABELS[key]}</Txt>
                  <Badge
                    label={String(proof.checks?.[key]?.value ?? grid?.[key] ?? '—')}
                    tone={
                      (proof.checks?.[key]?.value ?? grid?.[key]) === 2
                        ? 'leaf'
                        : (proof.checks?.[key]?.value ?? grid?.[key]) === 1
                          ? 'marigold'
                          : 'neutral'
                    }
                  />
                </View>
                <Txt variant="small" style={styles.flex}>
                  {feedback.perCheck[key]}
                </Txt>
              </View>
            ))}
          </View>

          {feedback.beforeAfterNote ? (
            <View style={styles.beforeAfter}>
              <Txt variant="eyebrow">Then → now</Txt>
              <Txt variant="small" style={{ marginTop: 4 }}>
                {feedback.beforeAfterNote}
              </Txt>
            </View>
          ) : null}

          <View style={{ marginTop: 14 }}>
            <HearOllieButton text={feedback.ollieLine} />
          </View>
        </Card>
      ) : null}

      {proof.transcript?.trim() ? (
        <Card tone="cream" style={{ marginTop: 14 }}>
          <Txt variant="eyebrow">Your proof</Txt>
          <Txt variant="body" style={{ marginTop: 5 }}>
            {proof.transcript.trim()}
          </Txt>
        </Card>
      ) : null}

      {showShare ? (
        <>
          <Btn
            testID="receipt-share-open"
            label="Share Proof Card"
            onPress={() => {
              setCardError(null);
              setShareOpen(true);
            }}
            style={{ marginTop: 20 }}
          />
          {card ? (
            <View style={{ marginTop: 12 }}>
              <NoticeBanner tone="success" message="Your proof card is saved — share it again any time." />
              <View style={styles.savedActions}>
                <Btn
                  label={copied === 'text' ? 'Text copied' : 'Copy share text'}
                  variant="secondary"
                  size="md"
                  full={false}
                  onPress={() => void copy('text')}
                  icon={copied === 'text' ? <CheckIcon size={16} /> : undefined}
                  style={{ flexGrow: 1 }}
                />
                <Btn
                  label={copied === 'link' ? 'Link copied' : 'Copy link'}
                  variant="secondary"
                  size="md"
                  full={false}
                  onPress={() => void copy('link')}
                  icon={copied === 'link' ? <CheckIcon size={16} /> : undefined}
                  style={{ flexGrow: 1 }}
                />
              </View>
            </View>
          ) : null}
        </>
      ) : (
        <View style={{ marginTop: 8 }}>
          <NoticeBanner
            tone="info"
            message={
              proof.isBonus || proof.mode === 'bonus'
                ? 'Bonus practice gives Ollie feedback but no Proof Card or League score.'
                : 'This proof doesn’t have a shareable card.'
            }
          />
          <Btn
            label="Back to Today"
            onPress={() => router.dismissTo('/' as never)}
            style={{ marginTop: 8 }}
          />
        </View>
      )}

      {showShare ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.dismissTo('/' as never)}
          style={styles.linkBtn}
          hitSlop={8}
        >
          <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
            Back to Today
          </Txt>
        </Pressable>
      ) : null}

      {/* Share sheet */}
      <Sheet
        visible={shareOpen}
        onClose={() => {
          if (!cardSaving) setShareOpen(false);
        }}
        title="Share Proof Card"
        footer={
          <>
            {cardError ? <ErrorBanner message={cardError} /> : null}
            <Btn
              testID="share-create"
              label={cardSaving ? 'Saving your card…' : card ? 'Save & share card' : 'Create & share card'}
              onPress={() => void createAndShare()}
              loading={cardSaving}
              disabled={!quoteValid}
            />
            {!quoteValid ? (
              <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 6, textAlign: 'center' }}>
                {customMode
                  ? 'Write a short line from your proof to make the card.'
                  : 'Choose a line from your proof to make the card.'}
              </Txt>
            ) : null}
          </>
        }
      >
        <PaintedProofCard
          compact
          issueNo={proof.issueNo}
          event={eventLabel(proof.event)}
          score={score}
          capped={proof.capped}
          isRescue={proof.isRescue}
          isBaseline={proof.isBaseline}
          grid={grid}
          uncertain={proof.uncertain}
          quote={quote}
          sharerName={card?.preview.sharerName ?? profileName}
          skillName={effectiveSkillVisible ? skillName : null}
          streak={tracker.streak.current}
          beat={previewBeat}
          url={card?.url ?? null}
          photoUrl={receipt.practicePhotoUrl ?? null}
        />

        <Txt variant="label" style={{ marginTop: 16, marginBottom: 8 }}>
          Choose a quote
        </Txt>
        {candidates.length > 0 ? (
          <View style={{ gap: 8 }}>
            {candidates.map((candidate, index) => (
              <Pressable
                key={`${candidate}-${index}`}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedIndex === index }}
                onPress={() => {
                  setSelectedIndex(index);
                  setCardError(null);
                }}
                style={[
                  styles.quoteOption,
                  selectedIndex === index && styles.quoteOptionActive,
                ]}
              >
                <Txt variant="small" style={styles.flex}>
                  “{candidate}”
                </Txt>
                {selectedIndex === index ? <CheckIcon size={16} /> : null}
              </Pressable>
            ))}
          </View>
        ) : (
          <Txt variant="small" style={{ marginBottom: 8 }}>
            No spoken quote was captured for this proof — write your own line below.
          </Txt>
        )}
        <View style={{ marginTop: 8 }}>
          <Chip
            label="Write my own line"
            selected={selectedIndex === null}
            onPress={() => {
              setSelectedIndex(null);
              setCardError(null);
            }}
            tone="marigold"
            small
          />
        </View>
        {selectedIndex === null ? (
          <View style={{ marginTop: 10 }}>
            <Field
              value={customText}
              onChangeText={(text) => {
                setCustomText(text);
                setCardError(null);
              }}
              placeholder="A line from your proof (max 80 characters)"
              maxLength={MAX_CUSTOM_QUOTE_CHARS}
              hint={`${customText.trim().length}/${MAX_CUSTOM_QUOTE_CHARS} characters`}
              multiline
              inputStyle={{ minHeight: 72 }}
              editable={!cardSaving}
            />
          </View>
        ) : null}

        {skillAvailable ? (
          <View style={{ marginTop: 4 }}>
            <ToggleRow
              title="Show my skill on the card"
              value={effectiveSkillVisible}
              onValueChange={setSkillVisible}
              disabled={cardSaving}
            />
          </View>
        ) : null}

        {card ? (
          <View style={styles.savedActions}>
            <Btn
              label={copied === 'text' ? 'Text copied' : 'Copy share text'}
              variant="secondary"
              size="md"
              full={false}
              onPress={() => void copy('text')}
              icon={copied === 'text' ? <CheckIcon size={16} /> : undefined}
              style={{ flexGrow: 1 }}
            />
            <Btn
              label={copied === 'link' ? 'Link copied' : 'Copy link'}
              variant="secondary"
              size="md"
              full={false}
              onPress={() => void copy('link')}
              icon={copied === 'link' ? <CheckIcon size={16} /> : undefined}
              style={{ flexGrow: 1 }}
            />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  proofCard: {
    borderWidth: 2.5,
    borderColor: colors.ink,
    borderRadius: 20,
    backgroundColor: colors.cream,
    overflow: 'hidden',
    boxShadow: '4px 5px 0px #1b1a2f',
    marginBottom: 4,
  },
  cardBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.indigo,
    borderBottomWidth: 2.5,
    borderBottomColor: colors.ink,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  cardBody: { padding: 16 },
  cardCenter: { alignItems: 'center', gap: 8 },
  cardBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  cardWho: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 12 },
  cardPhoto: {
    width: '100%',
    height: 168,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.ink,
    marginTop: 12,
    backgroundColor: colors.paper,
  },
  cardTiles: { marginTop: 16 },
  quoteBox: {
    marginTop: 16,
    borderLeftWidth: 5,
    borderLeftColor: colors.marigold,
    paddingLeft: 12,
    paddingVertical: 2,
  },
  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 16,
    borderTopWidth: 2,
    borderTopColor: 'rgba(27,26,47,0.12)',
    paddingTop: 10,
  },
  trackerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  trackerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.cream,
    maxWidth: '100%',
  },
  ollieRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  checkList: { marginTop: 12, gap: 10 },
  checkRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  checkLabelCol: { width: 82, gap: 4, alignItems: 'flex-start' },
  beforeAfter: {
    marginTop: 12,
    borderTopWidth: 2,
    borderTopColor: 'rgba(27,26,47,0.12)',
    paddingTop: 10,
  },
  savedActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  linkBtn: { alignSelf: 'center', marginTop: 18, paddingVertical: 6, paddingHorizontal: 10 },
  quoteOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.cream,
  },
  quoteOptionActive: { backgroundColor: colors.marigoldSoft },
  sealedSeal: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 2.5,
    borderStyle: 'dashed',
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
