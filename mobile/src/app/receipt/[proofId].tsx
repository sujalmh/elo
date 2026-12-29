import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { useAuth } from '@/state/auth';
import { useOllieChat } from '@/state/ollieChat';
import { useOllieVoice } from '@/state/ollieVoice';
import { errorMessage, isApiError } from '@/api/client';
import { createShareCard, getReceipt, speakOllie } from '@/api/endpoints';
import {
  CHECK_KEYS,
  MAX_CUSTOM_QUOTE_CHARS,
  type CheckKey,
  type EloCardSummary,
  type ProofGrid,
  type ProofStatus,
  type ReceiptResponse,
  type ShareCardResponse,
} from '@/api/contracts';
import { colors, fonts, layout, shadows } from '@/theme/tokens';
import {
  Btn,
  Card,
  Chip,
  ErrorBanner,
  ErrorState,
  Field,
  NoticeBanner,
  Ribbon,
  Screen,
  Sheet,
  ToggleRow,
  Txt,
  TopBar,
} from '@/components/ui';
import { CheckIcon, LeafCheck, MicIcon, OwlMark, VolumeIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { OllieStamp } from '@/components/painted/Ollie';
import { Wordmark } from '@/components/painted/Wordmark';
import { RepoQr } from '@/components/painted/RepoQr';
import { Flame, GemToken, Sunburst, WaxSeal, type GemValue } from '@/components/painted/Motifs';
import { ConfettiBurst, CountUp, PopIn, Reveal, StampIn } from '@/components/painted/Motion';
import { EloWeekStrip } from '@/components/proof/EloWeekStrip';
import { eventLabel, proofFailureReason } from '@/lib/format';

const PRACTICE_PLACEHOLDER = require('../../../assets/art/practice-placeholder.jpg');

const PROOF_FIVE: readonly { key: keyof ProofGrid; label: string }[] = [
  { key: 'showUp', label: 'Show Up' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'explain', label: 'Explain' },
  { key: 'struggle', label: 'Struggle' },
  { key: 'growth', label: 'Growth' },
];

const PROCESSING: readonly ProofStatus[] = ['draft', 'uploaded', 'transcribing', 'phase_a', 'scoring'];

const CHECK_LABELS: Record<CheckKey, string> = {
  evidence: 'Evidence',
  explain: 'Explain',
  struggle: 'Struggle',
};

/* ------------------------------------------------------------------ */
/* Ollie voice                                                          */
/* ------------------------------------------------------------------ */

/**
 * Ollie's take, spoken by Bulbul: looks up /api/ollie/speak only when tapped, auto-plays
 * once when the voice arrives, and stays replayable ("Hear Ollie again" / "Stop Ollie").
 */
function HearOllieButton({ text }: { text: string }) {
  const voice = useOllieVoice();
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const mountedRef = useRef(true);
  const requestRef = useRef(0);

  useEffect(
    () => () => {
      mountedRef.current = false;
      requestRef.current += 1;
    },
    [],
  );

  const findAndPlay = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setUrl(null);
    setState('loading');
    try {
      const res = await speakOllie(text);
      if (!mountedRef.current || requestRef.current !== requestId) return;
      const next = res?.audioUrl ?? null;
      if (!next) {
        setState('unavailable');
        return;
      }
      setUrl(next);
      setState('ready');
      voice.play(next);
    } catch {
      if (!mountedRef.current || requestRef.current !== requestId) return;
      setUrl(null);
      setState('unavailable');
    }
  }, [text, voice]);

  const speaking = Boolean(url && voice.currentUrl === url && voice.speaking);

  const handlePress = () => {
    if (state === 'loading') return;
    if (state === 'ready' && url) {
      if (speaking) voice.stop();
      else voice.play(url);
      return;
    }
    void findAndPlay();
  };

  return (
    <View>
      <Btn
        testID="receipt-hear-ollie"
        label={
          state === 'loading'
            ? 'Finding Ollie’s voice…'
            : state === 'ready'
              ? speaking
                ? 'Stop Ollie'
                : 'Hear Ollie again'
              : 'Hear Ollie'
        }
        variant="secondary"
        size="md"
        loading={state === 'loading'}
        onPress={handlePress}
        icon={<VolumeIcon size={18} />}
      />
      {state === 'unavailable' ? (
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 6 }}>
          Ollie&apos;s voice is unavailable.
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
  dayNo?: number | null;
  elo?: EloCardSummary | null;
}

/**
 * The collectible Painted League Proof Card: notched ribbon, CHECKED wax seal, arch photo,
 * count-up score with sunburst, octagonal Proof 5 gems, marigold quote swipe, owl stamp and
 * barcode. On the receipt it plays its arrival (seal thump, score count-up, gem pops, paper
 * confetti); inside the share sheet (`compact`) it renders static.
 */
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
    dayNo,
    elo = null,
  } = props;
  const animate = !compact;
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    if (!animate) return undefined;
    const timer = setTimeout(() => setBurst(1), 620);
    return () => clearTimeout(timer);
  }, [animate]);

  const firstName = sharerName.trim().split(/\s+/)[0] || sharerName;
  const ribbonText = dayNo ? `${firstName}'s Day ${dayNo}` : `${sharerName}'s Proof Card`;
  const scoreNote = isRescue
    ? '2-min · max 6.0'
    : capped
      ? 'Max 6.0'
      : isBaseline
        ? 'Baseline proof'
        : null;

  const card = (
    <View style={[styles.proofCard, compact && styles.proofCardCompact]}>
      <View pointerEvents="none" style={styles.cardInnerLine} />

      {/* Notched ribbon overlapping the top edge */}
      <View style={styles.cardRibbon}>
        <Ribbon tone="marigold" textStyle={compact ? styles.cardRibbonTextCompact : styles.cardRibbonText}>
          {ribbonText}
        </Ribbon>
      </View>

      {/* CHECKED wax seal, top right */}
      <View style={styles.sealPos} pointerEvents="none">
        {animate ? (
          <StampIn delay={380} restRotate="-8deg" fromRotate="-26deg">
            <WaxSeal label="CHECKED" size={88} tone="vermilion" rotate="-8deg" />
          </StampIn>
        ) : (
          <WaxSeal label="CHECKED" size={68} tone="vermilion" rotate="-8deg" />
        )}
      </View>

      <Text style={styles.cardSerial}>Elo #{String(issueNo).padStart(2, '0')}</Text>
      <Text style={styles.cardEvent}>{event}</Text>

      {/* Art arch: practice photo or the painted still-life placeholder */}
      <View style={styles.archFrame}>
        <View style={styles.archMask}>
          <Image
            source={photoUrl ? { uri: photoUrl } : PRACTICE_PLACEHOLDER}
            style={styles.archImage}
            resizeMode="cover"
          />
          {!photoUrl ? (
            <View style={styles.photoTag}>
              <Text style={styles.photoTagText}>Practice photo</Text>
            </View>
          ) : null}
          <View style={styles.nameBanner}>
            <Text style={styles.nameBannerName} numberOfLines={1}>
              {sharerName}
            </Text>
            {skillName ? (
              <Text style={styles.nameBannerSkill} numberOfLines={1}>
                {skillName}
              </Text>
            ) : null}
          </View>
        </View>
      </View>

      {/* Score row: label, count-up number, sunburst sticker */}
      <View style={styles.scoreRow}>
        <View style={styles.flex}>
          <Text style={styles.scoreLabel}>Proof Score</Text>
          <View style={styles.scoreLine}>
            {animate ? (
              <CountUp value={score} decimals={1} delay={380} duration={900} style={styles.scoreBig} />
            ) : (
              <Text style={styles.scoreBig}>{score.toFixed(1)}</Text>
            )}
            <Text style={styles.scoreOf}>/10</Text>
          </View>
          {scoreNote ? <Text style={styles.scoreNote}>{scoreNote}</Text> : null}
        </View>
        <View style={styles.burstPos}>
          {animate ? (
            <PopIn delay={470} from={0.4}>
              <Sunburst sub="Issue" label={String(issueNo).padStart(2, '0')} size={62} rotate="9deg" />
            </PopIn>
          ) : (
            <Sunburst sub="Issue" label={String(issueNo).padStart(2, '0')} size={46} rotate="9deg" />
          )}
        </View>
      </View>

      {/* Proof 5 gem tokens, popping in sequence */}
      <View style={styles.gemsRow}>
        {PROOF_FIVE.map(({ key, label }, i) => {
          const raw = grid?.[key];
          const isUncertain = key !== 'showUp' && key !== 'growth' && uncertain?.[key as CheckKey] === true;
          const value: GemValue = raw === null || raw === undefined ? null : isUncertain ? '?' : (raw as 0 | 1 | 2);
          const token = <GemToken value={value} label={label} size={compact ? 34 : 40} />;
          return animate ? (
            <PopIn key={key} delay={540 + i * 70} from={0.3}>
              {token}
            </PopIn>
          ) : (
            <View key={key}>{token}</View>
          );
        })}
      </View>

      {quote ? (
        <View style={styles.quoteSwipe}>
          <Text style={styles.quoteText}>“{quote}”</Text>
        </View>
      ) : null}

      {elo && elo.week.length === 7 ? (
        <EloWeekStrip
          week={elo.week}
          rating={elo.rating}
          todayDelta={elo.todayDelta}
          label="Daily Elo"
          testID={compact ? 'share-elo-strip' : 'receipt-elo-strip'}
        />
      ) : null}

      {/* Footer: owl stamp, issued line, repo QR */}
      <View style={styles.cardFoot}>
        <OllieStamp size={compact ? 30 : 38} />
        <View style={styles.flex}>
          <Text style={styles.footName} numberOfLines={1}>
            Issued to {sharerName}
          </Text>
          <Text style={styles.footMeta} numberOfLines={1}>
            No. {String(issueNo).padStart(2, '0')}
            {beat ? ` · Beat ${beat.k} of ${beat.of}` : ''}
          </Text>
        </View>
        <RepoQr size={compact ? 44 : 54} />
      </View>
      <View style={styles.streakFoot}>
        <Flame size={13} color={colors.marigold} inner={colors.marigoldLight} />
        <Text style={styles.streakFootText}>{streak}-day streak</Text>
        {url ? (
          <Text style={styles.urlFoot} numberOfLines={1}>
            {url.replace(/^https?:\/\//, '')}
          </Text>
        ) : null}
      </View>
      <View style={styles.cardBrandRow}>
        <Wordmark size={compact ? 20 : 23} color={colors.ink} dot={colors.marigold} />
      </View>

      {animate ? (
        <View pointerEvents="none" style={styles.burstOrigin}>
          <ConfettiBurst trigger={burst} count={10} spread={128} size={7} />
        </View>
      ) : null}
    </View>
  );

  if (compact) return card;
  return (
    <Reveal y={22} duration={460}>
      {card}
    </Reveal>
  );
}

/* ------------------------------------------------------------------ */
/* Receipt screen                                                       */
/* ------------------------------------------------------------------ */

export default function ReceiptScreen() {
  const params = useLocalSearchParams<{ proofId?: string }>();
  const proofId = typeof params.proofId === 'string' ? params.proofId : '';
  const { bootstrap } = useAuth();
  const { openOllie } = useOllieChat();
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
  const [shareAction, setShareAction] = useState<'share' | 'download' | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);
  const shareCaptureRef = useRef<React.ComponentRef<typeof View> | null>(null);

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

  const waitForPaint = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 80);
        });
      });
    });

  /* Ensures the backend share card matches the current quote/skill toggle, waits for the
     captured view to repaint, then snapshots it to a PNG tmpfile with a solid cream background. */
  const captureCardPng = async (): Promise<string> => {
    if (!receipt || !quoteValid) throw new Error('No card to capture');
    const res = await createShareCard(receipt.proof.id, {
      quote,
      custom: customMode,
      skillVisible: effectiveSkillVisible,
    });
    setCard(res);
    await waitForPaint();
    const target = shareCaptureRef.current;
    if (!target) throw new Error('Capture view is not ready');
    return captureRef(target, { format: 'png', quality: 1, result: 'tmpfile' });
  };

  const shareImage = async () => {
    if (!receipt || !quoteValid || shareAction) return;
    setShareAction('share');
    setCardError(null);
    setShareNotice(null);
    let uri: string | null = null;
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) throw new Error('Sharing is not available');
      uri = await captureCardPng();
    } catch {
      setCardError("Couldn't share the image. Try again.");
    } finally {
      setShareAction(null);
    }
    if (!uri) return;
    /* Fire and forget: a dismissed iOS share sheet can leave shareAsync pending, so the
       loading lock is cleared before presenting it and the Sheet stays closable. */
    void Sharing.shareAsync(uri, {
      mimeType: 'image/png',
      dialogTitle: 'Share your Elo card',
      UTI: 'public.png',
    }).catch(() => {
      setCardError("Couldn't share the image. Try again.");
    });
  };

  const downloadImage = async () => {
    if (!receipt || !quoteValid || shareAction) return;
    setShareAction('download');
    setCardError(null);
    setShareNotice(null);
    try {
      const uri = await captureCardPng();
      const permission = await MediaLibrary.requestPermissionsAsync(true);
      if (!permission.granted) {
        setCardError('Allow Photos access to save the image.');
        return;
      }
      await MediaLibrary.Asset.create(uri);
      setShareNotice('Saved to Photos.');
    } catch {
      setCardError('Allow Photos access to save the image.');
    } finally {
      setShareAction(null);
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
      <Screen bottomPad={layout.pushedBottomPad}>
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
      <Screen bottomPad={layout.pushedBottomPad}>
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
      <Screen bottomPad={layout.pushedBottomPad}>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <Card tone="cream" style={{ alignItems: 'center', paddingVertical: 28, marginTop: 8 }}>
          <OwlMark size={78} />
          <ActivityIndicator size="small" color={colors.indigo} style={{ marginTop: 14 }} />
          <Txt variant="heading" style={{ marginTop: 12, textAlign: 'center' }}>
            Ollie is still marking this proof.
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
      <Screen bottomPad={layout.pushedBottomPad} background={colors.cream}>
        <TopBar title="Proof card" onBack={() => router.dismissTo('/' as never)} />
        <View style={styles.sealedCard}>
          <View style={styles.sealedSealWrap}>
            <StampIn delay={160} restRotate="-6deg" fromRotate="-24deg">
              <WaxSeal label="NEEDS A CREWMATE" size={122} tone="marigold" rotate="-6deg" />
            </StampIn>
          </View>
          <Text style={styles.sealedTitle}>Ollie isn&apos;t sure yet.</Text>
          <Text style={styles.sealedBody}>
            One Crewmate needs to vouch for it.
          </Text>
        </View>

        {proof.transcript?.trim() ? (
          <Card tone="cream" style={{ marginTop: layout.cardGap }}>
            <Text style={styles.kicker}>What you said</Text>
            <Txt variant="body" style={{ marginTop: 6 }}>
              {proof.transcript.trim()}
            </Txt>
          </Card>
        ) : null}
        {receipt.checkinNote ? (
          <Card tone="cream" style={{ marginTop: layout.cardGap }}>
            <Text style={styles.kicker}>What you worked on</Text>
            <Txt variant="body" style={{ marginTop: 6 }}>
              {receipt.checkinNote}
            </Txt>
          </Card>
        ) : null}

        <Btn
          testID="receipt-ask-ollie"
          label="Ask Ollie about this proof"
          variant="secondary"
          size="md"
          icon={<MicIcon size={20} color={colors.ink} />}
          onPress={() =>
            openOllie({
              surface: 'coach',
              skillName: skillName ?? undefined,
              intro: 'Ask Ollie about this proof',
            })
          }
          style={{ marginTop: 16 }}
        />
        <Btn
          label="Refresh card"
          onPress={() => {
            setLoadState('loading');
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
          style={{ marginTop: layout.cardGap }}
        />
        <Btn
          label="Back to Today"
          variant="secondary"
          onPress={() => router.dismissTo('/' as never)}
          style={{ marginTop: layout.cardGap }}
        />
      </Screen>
    );
  }

  if (!isScored) {
    return (
      <Screen bottomPad={layout.pushedBottomPad}>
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
          style={{ marginTop: 16 }}
        />
      </Screen>
    );
  }

  const score = proof.proofScore ?? 0;
  const tracker = receipt.tracker;
  const grid = proof.grid;
  const previewBeat = card?.preview.beat ?? null;

  return (
    <Screen bottomPad={layout.pushedBottomPad} background={colors.cream}>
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
            <Text style={styles.doneLink}>Done</Text>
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
        dayNo={tracker.seasonDay}
        elo={receipt.elo ?? card?.preview.elo ?? null}
      />

      {/* Tracker strip: plain marks, no pills */}
      <View style={styles.trackerRow}>
        <View style={styles.trackerItem}>
          <LeafCheck size={17} />
          <Text style={styles.trackerText}>
            Day {tracker.seasonDay} of {tracker.seasonTotal}
          </Text>
        </View>
        <View style={styles.trackerDot} />
        <View style={styles.trackerItem}>
          <Flame size={15} color={colors.marigold} inner={colors.marigoldLight} />
          <Text style={styles.trackerText}>{tracker.streak.current}-day streak</Text>
        </View>
      </View>
      {tracker.notebook ? (
        <Text style={styles.notebookLine} numberOfLines={2}>
          Ollie&apos;s Notebook · {tracker.notebook.title}
        </Text>
      ) : null}

      {receipt.checkinNote ? (
        <Card tone="cream" style={{ marginTop: 16 }}>
          <Text style={styles.kicker}>What you worked on</Text>
          <Txt variant="body" style={{ marginTop: 5 }}>
            {receipt.checkinNote}
          </Txt>
        </Card>
      ) : null}

      {/* Ollie feedback */}
      {feedback ? (
        <Card tone="cream" style={{ marginTop: layout.cardGap }}>
          <View style={styles.ollieRow}>
            <OllieStamp size={46} />
            <View style={styles.flex}>
              <Text style={styles.kicker}>Ollie&apos;s take</Text>
              <Txt variant="bodyMedium" style={{ marginTop: 3 }}>
                {feedback.ollieLine}
              </Txt>
            </View>
          </View>

          <View style={styles.checkList}>
            {CHECK_KEYS.map((key) => {
              const val = proof.checks?.[key]?.value ?? grid?.[key] ?? null;
              const chipBg = val === 2 ? colors.leafDeep : val === 1 ? colors.butter : colors.paper;
              return (
                <View key={key} style={styles.checkRow}>
                  <View style={[styles.checkChip, { backgroundColor: chipBg }]}>
                    <Text style={[styles.checkChipText, val === 2 ? { color: colors.white } : null]}>
                      {val ?? '-'}
                    </Text>
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.checkLabel}>{CHECK_LABELS[key]}</Text>
                    <Text style={styles.checkNote}>{feedback.perCheck[key]}</Text>
                  </View>
                </View>
              );
            })}
          </View>

          {feedback.beforeAfterNote ? (
            <View style={styles.beforeAfter}>
              <Text style={styles.kicker}>Then → now</Text>
              <Txt variant="small" style={{ marginTop: 4 }}>
                {feedback.beforeAfterNote}
              </Txt>
            </View>
          ) : null}

          <View style={{ marginTop: layout.cardGap }}>
            <HearOllieButton text={feedback.ollieLine} />
          </View>
        </Card>
      ) : null}

      {feedback ? (
        <Btn
          testID="receipt-ask-ollie"
          label="Ask Ollie about this score"
          variant="secondary"
          size="md"
          icon={<MicIcon size={20} color={colors.ink} />}
          onPress={() =>
            openOllie({
              surface: 'progress',
              skillName: skillName ?? undefined,
              intro: 'Ask Ollie about this score',
            })
          }
          style={{ marginTop: layout.cardGap }}
        />
      ) : null}

      {proof.transcript?.trim() ? (
        <Card tone="cream" style={{ marginTop: layout.cardGap }}>
          <Text style={styles.kicker}>Your proof</Text>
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
              setShareNotice(null);
              setShareOpen(true);
            }}
            style={{ marginTop: 16 }}
          />
          {card ? (
            <View style={{ marginTop: layout.cardGap }}>
              <NoticeBanner tone="success" message="Card saved." />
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
                ? 'Bonus practice. No card or League score.'
                : 'No shareable card.'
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
          <Text style={styles.backLink}>Back to Today</Text>
        </Pressable>
      ) : null}

      {/* Share sheet */}
      <Sheet
        visible={shareOpen}
        onClose={() => {
          if (!shareAction) setShareOpen(false);
        }}
        title="Share Proof Card"
        footer={
          <>
            {cardError ? <ErrorBanner message={cardError} /> : null}
            {shareNotice ? <NoticeBanner tone="success" message={shareNotice} /> : null}
            <Btn
              testID="share-image"
              label={shareAction === 'share' ? 'Sharing...' : 'Share image'}
              onPress={() => void shareImage()}
              loading={shareAction === 'share'}
              disabled={!quoteValid || shareAction !== null}
            />
            <Btn
              testID="share-download"
              label={shareAction === 'download' ? 'Saving...' : 'Download image'}
              variant="secondary"
              size="md"
              onPress={() => void downloadImage()}
              loading={shareAction === 'download'}
              disabled={!quoteValid || shareAction !== null}
              style={{ marginTop: layout.cardGap }}
            />
            {!quoteValid ? (
              <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 6, textAlign: 'center' }}>
                {customMode
                  ? 'Write a line to make the card.'
                  : 'Choose a line to make the card.'}
              </Txt>
            ) : null}
          </>
        }
      >
        <View ref={shareCaptureRef} collapsable={false} style={styles.shareCapture}>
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
            dayNo={tracker.seasonDay}
            elo={receipt.elo ?? card?.preview.elo ?? null}
          />
        </View>

        <Txt variant="label" style={{ marginTop: 16, marginBottom: 8 }}>
          Choose a quote
        </Txt>
        {candidates.length > 0 ? (
          <View style={{ gap: layout.cardGap }}>
            {candidates.map((candidate, index) => (
              <Pressable
                key={`${candidate}-${index}`}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedIndex === index }}
                onPress={() => {
                  setSelectedIndex(index);
                  setCardError(null);
                  setShareNotice(null);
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
            No quote captured. Write your own.
          </Txt>
        )}
        <View style={{ marginTop: 8 }}>
          <Chip
            label="Write my own line"
            selected={selectedIndex === null}
            onPress={() => {
              setSelectedIndex(null);
              setCardError(null);
              setShareNotice(null);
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
                setShareNotice(null);
              }}
              placeholder="A line from your proof (max 80 characters)"
              maxLength={MAX_CUSTOM_QUOTE_CHARS}
              hint={`${customText.trim().length}/${MAX_CUSTOM_QUOTE_CHARS} characters`}
              multiline
              inputStyle={{ minHeight: 72 }}
              editable={!shareAction}
            />
          </View>
        ) : null}

        {skillAvailable ? (
          <View style={{ marginTop: 4 }}>
            <ToggleRow
              title="Show my skill on the card"
              value={effectiveSkillVisible}
              onValueChange={(next) => {
                setSkillVisible(next);
                setCardError(null);
                setShareNotice(null);
              }}
              disabled={shareAction !== null}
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

  doneLink: {
    fontFamily: fonts.semibold,
    fontSize: 14.5,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  linkBtn: { alignSelf: 'center', marginTop: 16, paddingHorizontal: 10, paddingVertical: 4 },
  backLink: {
    fontFamily: fonts.semibold,
    fontSize: 14.5,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },

  /* ---------------- Painted Proof Card ---------------- */
  proofCard: {
    backgroundColor: colors.white,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(39,40,56,0.18)',
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 4,
    marginTop: 26,
    transform: [{ rotate: '-1.1deg' }],
    ...shadows.hero,
  },
  proofCardCompact: {
    marginTop: 22,
    marginHorizontal: 6,
    paddingHorizontal: 12,
    paddingBottom: 12,
    transform: [{ rotate: '-0.8deg' }],
  },
  cardInnerLine: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    bottom: 5,
    borderRadius: 16,
    borderWidth: 1.4,
    borderColor: 'rgba(27,26,47,0.28)',
  },
  cardRibbon: { alignSelf: 'flex-start', marginTop: -22, marginLeft: 2, zIndex: 2 },
  cardRibbonText: { fontSize: 17, lineHeight: 21, paddingLeft: 14, paddingRight: 28, paddingVertical: 7 },
  cardRibbonTextCompact: { fontSize: 14.5, lineHeight: 18, paddingLeft: 11, paddingRight: 22, paddingVertical: 5 },
  sealPos: { position: 'absolute', top: -20, right: -12, zIndex: 3 },
  cardSerial: {
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: colors.ink,
    marginTop: 8,
    marginLeft: 4,
  },
  cardEvent: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 17,
    color: colors.inkSoft,
    marginLeft: 4,
    marginTop: 1,
  },

  archFrame: {
    marginTop: 12,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(39,40,56,0.12)',
    backgroundColor: colors.butter,
    padding: 5,
    paddingBottom: 5,
  },
  archMask: {
    height: 196,
    borderTopLeftRadius: 900,
    borderTopRightRadius: 900,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.paper,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  archImage: { width: '100%', height: '100%' },
  photoTag: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  photoTagText: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, color: colors.ink },
  nameBanner: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    paddingVertical: 5,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  nameBannerName: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 18,
    lineHeight: 22,
    color: colors.ink,
    textAlign: 'center',
  },
  nameBannerSkill: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 15,
    color: colors.vermilionDeep,
    textAlign: 'center',
  },

  scoreRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, paddingHorizontal: 4 },
  scoreLabel: { fontFamily: fonts.bold, fontSize: 13.5, lineHeight: 18, color: colors.ink },
  scoreLine: { flexDirection: 'row', alignItems: 'flex-end', marginTop: -2 },
  scoreBig: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 58,
    lineHeight: 62,
    letterSpacing: -1.6,
    color: colors.indigo,
  },
  scoreOf: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 22,
    lineHeight: 34,
    color: colors.ink,
    marginLeft: 2,
    marginBottom: 2,
  },
  scoreNote: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft },
  burstPos: { marginLeft: 8, marginRight: 2 },

  gemsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 2 },
  quoteSwipe: {
    alignSelf: 'flex-start',
    backgroundColor: colors.marigoldLight,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    marginTop: 12,
    transform: [{ rotate: '-0.6deg' }],
  },
  quoteText: {
    fontFamily: fonts.displayItalic,
    fontSize: 17.5,
    lineHeight: 23,
    color: colors.ink,
  },

  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1.6,
    borderTopColor: 'rgba(27,26,47,0.22)',
    borderStyle: 'dashed',
  },
  footName: { fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 16, color: colors.ink },
  footMeta: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, marginTop: 1 },
  streakFoot: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  streakFootText: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.inkSoft },
  urlFoot: {
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.indigo,
    marginLeft: 'auto',
    maxWidth: 160,
  },
  cardBrandRow: {
    alignItems: 'center',
    marginTop: 10,
  },
  burstOrigin: { position: 'absolute', top: 66, right: 34, width: 1, height: 1 },

  /* ---------------- Receipt body ---------------- */
  trackerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 22,
  },
  trackerItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trackerDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(251,241,222,0.6)' },
  trackerText: { fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 18, color: colors.ink },
  notebookLine: {
    fontFamily: fonts.displayItalic,
    fontSize: 14,
    lineHeight: 20,
    color: 'rgba(251,241,222,0.85)',
    textAlign: 'center',
    marginTop: 8,
    paddingHorizontal: 12,
  },

  kicker: { fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 17, color: colors.vermilionDeep },
  ollieRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  checkList: { marginTop: 12, gap: 10 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  checkChip: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkChipText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15, lineHeight: 18, color: colors.ink },
  checkLabel: { fontFamily: fonts.bold, fontSize: 13.5, lineHeight: 18, color: colors.ink },
  checkNote: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: colors.inkSoft, marginTop: 1 },
  beforeAfter: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1.5,
    borderTopColor: 'rgba(27,26,47,0.14)',
  },
  savedActions: { flexDirection: 'row', alignItems: 'center', gap: layout.cardGap },
  linkRow: { alignSelf: 'center', marginTop: 10 },

  /* ---------------- Needs a Crewmate ---------------- */
  sealedCard: {
    backgroundColor: colors.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 12,
    marginTop: 68,
    alignItems: 'center',
    ...shadows.hero,
  },
  sealedSealWrap: { marginTop: -100, marginBottom: 8 },
  sealedTitle: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 27,
    lineHeight: 32,
    color: colors.ink,
    textAlign: 'center',
  },
  sealedBody: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.inkSoft,
    textAlign: 'center',
    marginTop: 8,
  },

  /* ---------------- Share sheet ---------------- */
  shareCapture: {
    backgroundColor: colors.cream,
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 16,
    borderRadius: 0,
  },
  shareWatermark: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1.5,
    borderTopColor: 'rgba(39,40,56,0.18)',
    alignItems: 'center',
    gap: 4,
  },
  shareWatermarkLink: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.inkSoft,
    letterSpacing: 0.2,
  },
  quoteOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: 'rgba(27,26,47,0.25)',
    borderRadius: 14,
    backgroundColor: '#FFF9EE',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  quoteOptionActive: {
    borderColor: colors.ink,
    backgroundColor: colors.marigoldSoft,
  },
});
