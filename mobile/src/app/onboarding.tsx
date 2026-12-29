import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { Redirect, router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useOllieVoice } from '@/state/ollieVoice';
import { errorMessage, isApiError } from '@/api/client';
import {
  completeOnboarding,
  ollieChat,
  speakOllie,
  transcribeVoice,
  updatePlan,
  updateProfile,
} from '@/api/endpoints';
import {
  LEVEL_LABELS,
  OLLIE_LANGS,
  type DeclaredLevel,
  type OllieChatMessage,
  type OllieLang,
  type OnboardingCompleteRequest,
  type OnboardingProposal,
} from '@/api/contracts';
import { appLanguageOptionLabel } from '@/i18n/languages';
import { useI18n, useT } from '@/i18n/I18nProvider';
import { skillVisualFor } from '@/theme/skillTheme';
import { colors, fonts, layout, shadows } from '@/theme/tokens';
import { EASE_IN_OUT, EASE_OUT } from '@/theme/motion';
import { Btn, Card, Chip, ErrorBanner, NoticeBanner, Screen, Sheet, Txt } from '@/components/ui';
import { CheckIcon, ChevronRightIcon, VolumeIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { useReducedMotion } from '@/components/painted/Motion';
import { OllieStamp } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { Wordmark } from '@/components/painted/Wordmark';
import { LaunchScreen } from '@/components/LaunchScreen';
import { OlliePresence, type OllieState } from '@/components/ollie/OlliePresence';
import { OllieComposer } from '@/components/ollie/OllieComposer';
import { KaraokeText } from '@/components/ollie/KaraokeText';
import { useOllieMic, type OllieMicClip } from '@/components/ollie/useOllieMic';
import {
  DAY_TOGGLES,
  MAX_MINUTES,
  MIN_MINUTES,
  MINUTE_STEP,
  buildTimeOptions,
  cleanPlan,
  defaultSkillPlan,
  formatScheduleSummary,
  formatTimeLabel,
  planInputFrom,
  type SkillPlan,
} from '@/lib/format';
import {
  OLLIE_ERROR_LINE,
  OLLIE_GREETINGS,
  OLLIE_SUGGESTIONS,
  defaultProposal,
  extractProposalLocally,
  fallbackSuggestions,
  mergeProposal,
  normalizeProposal,
  ollieErrorReply,
} from '@/lib/ollie';

const LEVELS: DeclaredLevel[] = ['new', 'some', 'comfortable'];

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  audioUrl?: string | null;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function plansEqual(a: SkillPlan, b: SkillPlan): boolean {
  if (a.minutesTarget !== b.minutesTarget) return false;
  if (a.preferredTime !== b.preferredTime) return false;
  if ((a.cueAfter ?? '').trim() !== (b.cueAfter ?? '').trim()) return false;
  if ((a.cuePlace ?? '').trim() !== (b.cuePlace ?? '').trim()) return false;
  for (let i = 0; i < 7; i += 1) {
    if (Boolean(a.daysOfWeek[i]) !== Boolean(b.daysOfWeek[i])) return false;
  }
  return true;
}

const GREETING: ChatItem = {
  id: 'greeting',
  role: 'assistant',
  content: OLLIE_GREETINGS.onboarding,
  audioUrl: null,
};

/** Gently fades a changing line (plan title / schedule summary) without remounting the card. */
function SwapText({
  text,
  style,
  numberOfLines,
  reducedMotion,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  reducedMotion: boolean;
}) {
  const [fade] = useState(() => new Animated.Value(1));
  const latest = useRef(text);

  useEffect(() => {
    if (latest.current === text) return undefined;
    latest.current = text;
    if (reducedMotion) {
      fade.setValue(1);
      return undefined;
    }
    fade.setValue(0.15);
    const anim = Animated.timing(fade, {
      toValue: 1,
      duration: 220,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [fade, reducedMotion, text]);

  return (
    <Animated.View style={{ opacity: fade }}>
      <Text style={style} numberOfLines={numberOfLines}>
        {text}
      </Text>
    </Animated.View>
  );
}

/** Local edit override > per-skill plan from Ollie > shared proposal plan. */
function resolveSkillPlan(
  skill: OnboardingProposal['skills'][number],
  proposal: OnboardingProposal,
  overrides: Record<string, SkillPlan>,
): SkillPlan {
  const override = overrides[skill.name.toLowerCase()];
  if (override) return cleanPlan(override);
  if (skill.plan) return cleanPlan(skill.plan);
  return cleanPlan(proposal.plan);
}

/** One editable skill row in Ollie's plan, with enter / update-pulse / exit motion. */
function PlanSkillRow({
  skill,
  index,
  plan,
  reducedMotion,
  exiting = false,
  disabled = false,
  onPress,
}: {
  skill: OnboardingProposal['skills'][number];
  index: number;
  plan: SkillPlan;
  reducedMotion: boolean;
  exiting?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useT();
  const [enter] = useState(() => new Animated.Value(exiting || reducedMotion ? 1 : 0));
  const [exit] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const delayRef = useRef(Math.min(index, 5) * 45);
  const signature = JSON.stringify([
    skill.name,
    skill.declaredLevel,
    plan.minutesTarget,
    plan.preferredTime,
    plan.daysOfWeek.map(Boolean),
    plan.cueAfter ?? '',
    plan.cuePlace ?? '',
  ]);
  const lastSignature = useRef(signature);

  useEffect(() => {
    if (exiting || reducedMotion) {
      if (reducedMotion) enter.setValue(1);
      return undefined;
    }
    enter.setValue(0);
    const anim = Animated.timing(enter, {
      toValue: 1,
      duration: 280,
      delay: delayRef.current,
      easing: EASE_OUT,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [enter, exiting, reducedMotion]);

  useEffect(() => {
    if (!exiting) return undefined;
    if (reducedMotion) {
      enter.setValue(0);
      exit.setValue(1);
      return undefined;
    }
    const anim = Animated.parallel([
      Animated.timing(exit, {
        toValue: 1,
        duration: 210,
        easing: EASE_IN_OUT,
        useNativeDriver: false,
      }),
      Animated.timing(enter, {
        toValue: 0,
        duration: 170,
        easing: EASE_IN_OUT,
        useNativeDriver: false,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [enter, exit, exiting, reducedMotion]);

  useEffect(() => {
    if (lastSignature.current === signature) return undefined;
    lastSignature.current = signature;
    if (reducedMotion) return undefined;
    pulse.setValue(0);
    const anim = Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 180, easing: EASE_OUT, useNativeDriver: false }),
      Animated.timing(pulse, {
        toValue: 0,
        duration: 560,
        delay: 140,
        easing: EASE_IN_OUT,
        useNativeDriver: false,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [pulse, reducedMotion, signature]);

  const visual = skillVisualFor(skill.name);
  const slug = slugify(skill.name);
  const summary = formatScheduleSummary(plan, t);
  /* Collapse clipping applies only to exiting rows, so live rows never clip shadows or large text. */
  const rowWrapStyle = {
    ...(exiting
      ? {
          maxHeight: exit.interpolate({ inputRange: [0, 1], outputRange: [160, 0] }),
          marginBottom: exit.interpolate({ inputRange: [0, 1], outputRange: [layout.cardGap, 0] }),
          overflow: 'hidden' as const,
        }
      : { marginBottom: layout.cardGap }),
    opacity: enter,
    transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
  };

  return (
    <Animated.View style={[styles.skillRowWrap, rowWrapStyle]}>
      <Pressable
        testID={`onboarding-skill-${slug}`}
        accessibilityRole="button"
        accessibilityLabel={`${t('Edit')} ${skill.name} — ${summary}`}
        onPress={onPress}
        disabled={exiting || disabled}
        style={({ pressed }) => [
          styles.skillRow,
          { backgroundColor: visual.soft },
          pressed && { opacity: 0.85 },
        ]}
      >
        <View style={[styles.skillGlyph, { backgroundColor: visual.bg }]}>
          <SkillGlyph icon={visual.icon} size={22} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.skillName} numberOfLines={1}>
            {skill.name}
          </Text>
          <SwapText
            text={summary}
            style={styles.skillSummary}
            numberOfLines={2}
            reducedMotion={reducedMotion}
          />
          <Text style={styles.skillLevel} numberOfLines={1}>
            {LEVEL_LABELS[skill.declaredLevel]}
            {index === 0 && !exiting ? ' · starts Today' : ''}
          </Text>
        </View>
        <View style={styles.rowAction}>
          <View style={styles.editPill}>
            <Text style={styles.editPillText}>Edit</Text>
          </View>
          <Animated.View pointerEvents="none" style={[styles.updatedPill, { opacity: pulse }]}>
            <Text style={styles.updatedPillText} numberOfLines={1}>
              Updated
            </Text>
          </Animated.View>
        </View>
        <Animated.View pointerEvents="none" style={[styles.rowFlash, { opacity: pulse }]} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * Ollie-led onboarding: a voice-first conversation with Ollie (Saaras hears the learner,
 * Ollie 105B builds a cumulative proposal, Bulbul speaks each reply) that turns into
 * "Ollie's plan for you" — editable per-skill schedules and a Start practising button that
 * calls /api/onboarding/complete with the negotiated plan. Falls back to a local skill
 * extractor if /api/ollie/chat is unavailable, so onboarding always completes.
 */
export default function OnboardingScreen() {
  const { bootstrap, refreshBootstrap, signOut } = useAuth();
  const { setLanguage, t } = useI18n();
  const reducedMotion = useReducedMotion();
  const voice = useOllieVoice();
  const voiceRef = useRef(voice);

  const [messages, setMessages] = useState<ChatItem[]>([GREETING]);
  const messagesRef = useRef(messages);

  const [suggestions, setSuggestions] = useState<string[]>([...OLLIE_SUGGESTIONS.onboarding]);
  const [proposal, setProposal] = useState<OnboardingProposal>(() => defaultProposal());
  const proposalRef = useRef(proposal);

  /** Per-skill schedule overrides keyed by lowercase name; missing = proposal skill plan / shared plan. */
  const [skillPlans, setSkillPlans] = useState<Record<string, SkillPlan>>({});
  const skillPlansRef = useRef(skillPlans);
  const [exitingRows, setExitingRows] = useState<
    { key: string; skill: OnboardingProposal['skills'][number]; plan: SkillPlan }[]
  >([]);
  const prevSkillCountRef = useRef(proposal.skills.length);

  const [sending, setSending] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const sendingRef = useRef(false);
  const transcribingRef = useRef(false);

  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [ollieLang, setOllieLang] = useState<OllieLang>(bootstrap?.profile.ollieLang ?? 'en-IN');
  const ollieLangRef = useRef(ollieLang);
  const [langOpen, setLangOpen] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const chatLayoutRef = useRef({ y: 0, height: 0 });
  const revealChat = () => {
    const { y, height } = chatLayoutRef.current;
    /* Bring the lower part of the conversation just above the pinned composer. */
    const target = Math.max(0, y + Math.max(0, height - 220));
    scrollRef.current?.scrollTo({ y: target, animated: true });
  };

  // Schedule sheet
  const [editingName, setEditingName] = useState<string | null>(null);
  const [draftPlan, setDraftPlan] = useState<SkillPlan>(() => defaultSkillPlan());
  const [draftLevel, setDraftLevel] = useState<DeclaredLevel>('new');
  const [warnDays, setWarnDays] = useState(false);

  const planFor = (name: string): SkillPlan => {
    const skill = proposal.skills.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!skill) return cleanPlan(proposal.plan);
    return resolveSkillPlan(skill, proposal, skillPlans);
  };

  /* Mirror the latest state into refs for async turns (effects, never during render). */
  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    proposalRef.current = proposal;
  }, [proposal]);
  useEffect(() => {
    skillPlansRef.current = skillPlans;
  }, [skillPlans]);
  useEffect(() => {
    ollieLangRef.current = ollieLang;
  }, [ollieLang]);

  /* Removed skill rows stay briefly so they collapse/fade before leaving. */
  useEffect(() => {
    if (exitingRows.length === 0) return undefined;
    const timer = setTimeout(() => setExitingRows([]), 240);
    return () => clearTimeout(timer);
  }, [exitingRows]);

  /* Gently bring a newly added skill's plan row into view while chatting. */
  useEffect(() => {
    const previous = prevSkillCountRef.current;
    prevSkillCountRef.current = proposal.skills.length;
    if (proposal.skills.length <= previous) return undefined;
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 260);
    return () => clearTimeout(timer);
  }, [proposal.skills.length]);

  /* Keep the newest turn in view above the pinned composer after sending/receiving. */
  useEffect(() => {
    if (messages.length <= 1 && !sending) return undefined;
    const timer = setTimeout(revealChat, 200);
    return () => clearTimeout(timer);
  }, [messages.length, sending]);

  /* Keyboard opens (typed composer focus): the screen body shrinks above the keyboard and the
     active conversation scrolls into view once the keyboard animation has settled. */
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const timers: ReturnType<typeof setTimeout>[] = [];
    const showSub = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => {
      timers.push(setTimeout(revealChat, 220));
      timers.push(setTimeout(revealChat, 440));
    });
    return () => {
      showSub.remove();
      timers.forEach(clearTimeout);
    };
  }, []);

  const idRef = useRef(0);
  const nextId = (role: 'u' | 'a') => {
    idRef.current += 1;
    return `${role}-${Date.now()}-${idRef.current}`;
  };

  /* ---------------- Ollie conversation turn ---------------- */
  const sendTurn = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || sendingRef.current || transcribingRef.current) return;
    const history = [...messagesRef.current, { id: `u-${Date.now()}`, role: 'user' as const, content: text }];
    messagesRef.current = history;
    setMessages(history);
    setSuggestions([]);
    setVoiceError(null);
    setFallbackNote(null);
    setError(null);
    sendingRef.current = true;
    setSending(true);

    const apiMessages: OllieChatMessage[] = history
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1200) }))
      .filter((m) => m.content.length > 0)
      .slice(-20);

    try {
      const res = await ollieChat({ surface: 'onboarding', messages: apiMessages, proposal: proposalRef.current });
      const priorProposal = proposalRef.current;
      const incoming = normalizeProposal(res.proposal);
      const nextProposal = incoming ? mergeProposal(priorProposal, incoming) : priorProposal;
      const addedCount = Math.max(0, nextProposal.skills.length - priorProposal.skills.length);
      const nextKeys = new Set(nextProposal.skills.map((s) => s.name.toLowerCase()));
      const removed = priorProposal.skills.filter((s) => !nextKeys.has(s.name.toLowerCase()));
      if (removed.length > 0 && !reducedMotion) {
        setExitingRows(
          removed.map((skill, i) => ({
            key: `exit-${skill.name.toLowerCase()}-${Date.now()}-${i}`,
            skill,
            plan: resolveSkillPlan(skill, priorProposal, skillPlansRef.current),
          })),
        );
      }
      proposalRef.current = nextProposal;
      setProposal(nextProposal);
      /* Chat-negotiated per-skill plans win for those skills on this turn. */
      if (incoming && incoming.skills.length > 0) {
        const nextOverrides = { ...skillPlansRef.current };
        let changed = false;
        for (const skill of incoming.skills) {
          if (!skill.plan) continue;
          const key = skill.name.toLowerCase();
          const clean = cleanPlan(skill.plan);
          const existing = nextOverrides[key];
          if (!existing || !plansEqual(existing, clean)) {
            nextOverrides[key] = clean;
            changed = true;
          }
        }
        const validKeys = new Set(nextProposal.skills.map((s) => s.name.toLowerCase()));
        for (const key of Object.keys(nextOverrides)) {
          if (!validKeys.has(key)) {
            delete nextOverrides[key];
            changed = true;
          }
        }
        if (changed) {
          skillPlansRef.current = nextOverrides;
          setSkillPlans(nextOverrides);
        }
      }
      const reply = (res.reply ?? '').trim() || OLLIE_ERROR_LINE;
      const audioUrl = typeof res.audioUrl === 'string' && res.audioUrl ? res.audioUrl : null;
      const assistant: ChatItem = { id: nextId('a'), role: 'assistant', content: reply, audioUrl };
      const withReply = [...history, assistant];
      messagesRef.current = withReply;
      setMessages(withReply);
      const nextSuggestions =
        Array.isArray(res.suggestions) && res.suggestions.length > 0
          ? res.suggestions.slice(0, 4)
          : fallbackSuggestions(addedCount > 0 ? ['added'] : [], nextProposal.skills.length);
      setSuggestions(nextSuggestions);
      if (audioUrl) voiceRef.current.play(audioUrl);
    } catch (err) {
      // Local fallback extractor keeps onboarding completable if the chat API is unreachable.
      const fallback = extractProposalLocally(proposalRef.current, text);
      proposalRef.current = fallback.proposal;
      setProposal(fallback.proposal);
      const assistant: ChatItem = { id: nextId('a'), role: 'assistant', content: fallback.reply, audioUrl: null };
      const withReply = [...history, assistant];
      messagesRef.current = withReply;
      setMessages(withReply);
      setSuggestions(fallbackSuggestions(fallback.added, fallback.proposal.skills.length));
      let note = "Ollie's voice is offline.";
      if (isApiError(err)) {
        if (
          err.code === 'user_quota_guard' ||
          err.code === 'user_budget_guard' ||
          err.code === 'budget_guard'
        ) {
          note = ollieErrorReply(err.message);
        } else if (err.code === 'rate_limited') {
          note = 'Ollie is busy. Try again.';
        }
      }
      setFallbackNote(note);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }, [reducedMotion]);

  const handleClip = useCallback(
    async (clip: OllieMicClip) => {
      if (transcribingRef.current || sendingRef.current) return;
      transcribingRef.current = true;
      setTranscribing(true);
      setVoiceError(null);
      setFallbackNote(null);
      try {
        const res = await transcribeVoice({ uri: clip.uri, durationMs: clip.durationMs });
        const text = (res.text ?? '').trim();
        transcribingRef.current = false;
        setTranscribing(false);
        if (!text) {
          setVoiceError("Didn't catch that. Try again or type.");
          return;
        }
        void sendTurn(text);
      } catch (err) {
        transcribingRef.current = false;
        setTranscribing(false);
        setVoiceError(ollieErrorReply(isApiError(err) ? err.message : errorMessage(err)));
      }
    },
    [sendTurn],
  );

  const mic = useOllieMic({
    onRecorded: (clip) => {
      void handleClip(clip);
    },
  });

  /* Greeting aloud once on mount (best-effort; text stands if Bulbul is unavailable). */
  const greetedRef = useRef(false);
  useEffect(() => {
    if (greetedRef.current) return;
    greetedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const res = await speakOllie(GREETING.content, ollieLangRef.current);
        const url = res?.audioUrl ?? null;
        if (cancelled || !url) return;
        setMessages((prev) => prev.map((m) => (m.id === 'greeting' ? { ...m, audioUrl: url } : m)));
        voiceRef.current.play(url);
      } catch {
        // text greeting stands
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Stop Ollie's voice when leaving onboarding.
  useEffect(
    () => () => {
      voiceRef.current.stop();
    },
    [],
  );

  if (!bootstrap) return <LaunchScreen label="Loading your shelf…" />;
  if (!bootstrap.crew) return <Redirect href="/gate" />;
  if (!bootstrap.needsOnboarding && !busy) return <Redirect href="/" />;

  const ollieLanguage = appLanguageOptionLabel(ollieLang ?? 'en-IN');
  const recording = mic.phase === 'recording' || mic.phase === 'requesting' || mic.phase === 'stopping';
  const presenceState: OllieState =
    recording || transcribing ? 'listening' : sending ? 'thinking' : voice.speaking ? 'speaking' : 'idle';
  const canSuggest = !sending && !transcribing && !recording && suggestions.length > 0;
  const skills = proposal.skills;

  /* ---------------- Schedule editing ---------------- */
  const editingSkill = editingName ? skills.find((s) => s.name === editingName) ?? null : null;
  const editingSlug = editingSkill ? slugify(editingSkill.name) : '';

  const openSchedule = (name: string, level: DeclaredLevel) => {
    setEditingName(name);
    setDraftPlan(planFor(name));
    setDraftLevel(level);
    setWarnDays(false);
  };

  const patchDraft = (updater: (plan: SkillPlan) => SkillPlan) => {
    setDraftPlan((prev) => cleanPlan(updater(prev)));
    setWarnDays(false);
  };

  const toggleDraftDay = (index: number) => {
    setDraftPlan((prev) => {
      const next = [...prev.daysOfWeek];
      const wasOn = next[index];
      const count = next.filter(Boolean).length;
      if (wasOn && count <= 2) {
        setWarnDays(true);
        return prev;
      }
      next[index] = !wasOn;
      setWarnDays(false);
      return { ...prev, daysOfWeek: next };
    });
  };

  const stepDraftMinutes = (dir: 1 | -1) => {
    patchDraft((prev) => ({
      ...prev,
      minutesTarget: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, prev.minutesTarget + dir * MINUTE_STEP)),
    }));
  };

  const stepDraftTime = (dir: 1 | -1) => {
    patchDraft((prev) => {
      const options = buildTimeOptions(prev.preferredTime).map((o) => o.value);
      const index = options.indexOf(prev.preferredTime);
      const nextIndex = Math.min(options.length - 1, Math.max(0, (index === -1 ? 0 : index) + dir));
      return { ...prev, preferredTime: options[nextIndex] };
    });
  };

  const saveSchedule = () => {
    if (!editingSkill) return;
    if (draftPlan.daysOfWeek.filter(Boolean).length < 2) {
      setWarnDays(true);
      return;
    }
    const key = editingSkill.name.toLowerCase();
    const clean = cleanPlan(draftPlan);
    setSkillPlans((prev) => ({ ...prev, [key]: clean }));
    skillPlansRef.current = { ...skillPlansRef.current, [key]: clean };
    const next: OnboardingProposal = {
      ...proposalRef.current,
      skills: proposalRef.current.skills.map((s) =>
        s.name.toLowerCase() === key
          ? { ...s, declaredLevel: draftLevel, plan: clean }
          : s,
      ),
    };
    proposalRef.current = next;
    setProposal(next);
    setEditingName(null);
  };

  const removeSkill = (name: string) => {
    const key = name.toLowerCase();
    const prior = proposalRef.current;
    const removed = prior.skills.find((s) => s.name.toLowerCase() === key);
    if (removed && !reducedMotion) {
      setExitingRows([
        {
          key: `exit-${key}-${Date.now()}`,
          skill: removed,
          plan: resolveSkillPlan(removed, prior, skillPlansRef.current),
        },
      ]);
    }
    const next: OnboardingProposal = {
      ...prior,
      skills: prior.skills.filter((s) => s.name.toLowerCase() !== key),
    };
    proposalRef.current = next;
    setProposal(next);
    const nextPlans = { ...skillPlansRef.current };
    delete nextPlans[key];
    skillPlansRef.current = nextPlans;
    setSkillPlans(nextPlans);
    setEditingName(null);
  };

  /* ---------------- Start practising (complete onboarding) ---------------- */
  const start = async () => {
    if (busy) return;
    if (skills.length === 0) {
      setError('Add at least one skill.');
      return;
    }
    setError(null);
    setBusy(true);
    voiceRef.current.stop();
    const schedules = skills.map((s) => planFor(s.name));
    const firstPlan = schedules[0];
    const payload: OnboardingCompleteRequest = {
      skills: skills.map((s, index) => ({
        name: s.name,
        declaredLevel: s.declaredLevel,
        ...(s.focus?.trim() ? { focusMilestone: s.focus.trim().slice(0, 300) } : {}),
        plan: planInputFrom(schedules[index]),
      })),
      plan: planInputFrom(firstPlan),
      ollieLang,
    };
    try {
      const res = await completeOnboarding(payload);

      // Persist per-skill schedule overrides that differ from the first skill's shared plan.
      const differing = skills
        .map((s, index) => ({ skill: s, plan: schedules[index] }))
        .filter((entry, index) => index > 0 && !plansEqual(entry.plan, firstPlan));
      if (differing.length > 0) {
        const idByName = new Map<string, string>();
        for (const entry of res.skills ?? []) idByName.set(entry.name.toLowerCase(), entry.id);
        if (differing.some((entry) => !idByName.has(entry.skill.name.toLowerCase()))) {
          const fresh = await refreshBootstrap();
          for (const s of fresh?.skills ?? []) idByName.set(s.name.toLowerCase(), s.id);
        }
        for (const entry of differing) {
          const id = idByName.get(entry.skill.name.toLowerCase());
          if (!id) continue;
          try {
            await updatePlan({ skillId: id, ...planInputFrom(entry.plan) });
          } catch {
            // The skill still exists with the default/first plan; editable later in Skills.
          }
        }
      }
      await refreshBootstrap();
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <FieldDecor tone="cream" />
      </View>
      <View style={styles.scrollWrap}>
        <Screen
          keyboard
          scrollRef={scrollRef}
          bottomPad={layout.pushedBottomPad}
          footer={
            /* Pin the composer above the keyboard (like Talk to Ollie) so typing is never hidden. */
            <View testID="onboarding-composer">
              <OllieComposer
                sending={sending}
                transcribing={transcribing}
                mic={mic}
                error={voiceError}
                onSend={(text) => void sendTurn(text)}
                onFocus={() => {
                  setTimeout(revealChat, 120);
                  setTimeout(revealChat, 320);
                  setTimeout(revealChat, 560);
                }}
              />
            </View>
          }
        >
          <View style={styles.topRow}>
            <Wordmark size={30} color={colors.ink} dot={colors.vermilion} />
            <Pressable accessibilityRole="button" onPress={() => void signOut()} hitSlop={8}>
              <Text style={styles.signOut}>Sign out</Text>
            </Pressable>
          </View>

          {/* Ollie hero */}
          <View style={styles.hero}>
            <OlliePresence
              state={presenceState}
              level={mic.phase === 'recording' ? mic.level : null}
              size={112}
              caption={skills.length > 0 ? (skills.length === 1 ? skills[0].name : `${skills.length} skills`) : undefined}
            />
            <Text style={styles.kicker}>YOUR SHELF</Text>
            <Text style={styles.title}>Build your shelf.</Text>
            <Text style={styles.lead}>Tell Ollie what you want to learn.</Text>
          </View>

          {/* Conversation */}
          <View
            onLayout={(e) => {
              chatLayoutRef.current = { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height };
            }}
          >
          <Card tone="cream" style={styles.chatCard}>
            <View testID="onboarding-chat">
              {messages.map((m) =>
                m.role === 'user' ? (
                  <View key={m.id} style={styles.uRow}>
                    <View style={styles.uBubble}>
                      <Text style={styles.uText}>{m.content}</Text>
                    </View>
                  </View>
                ) : (
                  <View key={m.id} style={styles.aRow}>
                    <View style={styles.aAvatar}>
                      <OllieStamp size={28} />
                    </View>
                    <View style={styles.aBubble}>
                      <KaraokeText
                        text={m.content}
                        active={Boolean(m.audioUrl && voice.currentUrl === m.audioUrl && voice.speaking)}
                        style={styles.aText}
                      />
                      {m.audioUrl ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            voice.currentUrl === m.audioUrl && voice.speaking ? 'Stop Ollie' : 'Hear Ollie again'
                          }
                          onPress={() => {
                            if (voice.currentUrl === m.audioUrl && voice.speaking) voice.stop();
                            else voice.play(m.audioUrl);
                          }}
                          style={styles.hearBtn}
                          hitSlop={6}
                        >
                          <VolumeIcon size={15} />
                          <Text style={styles.hearText}>
                            {voice.currentUrl === m.audioUrl && voice.speaking ? 'Stop' : 'Hear Ollie again'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ),
              )}

              {sending ? (
                <View style={styles.thinkingRow} testID="onboarding-thinking">
                  <ActivityIndicator size="small" color={colors.indigo} />
                  <Text style={styles.thinkingText}>Thinking…</Text>
                </View>
              ) : null}

              {canSuggest ? (
                <View style={styles.suggestWrap} testID="onboarding-suggestions">
                  {suggestions.map((suggestion, index) => (
                    <Pressable
                      key={`${suggestion}-${index}`}
                      testID={`onboarding-suggestion-${index}`}
                      accessibilityRole="button"
                      onPress={() => void sendTurn(suggestion)}
                      style={({ pressed }) => [styles.suggestChip, pressed && { opacity: 0.8 }]}
                    >
                      <Text style={styles.suggestText}>{suggestion}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </Card>
          </View>

          {fallbackNote ? (
            <View style={{ marginTop: 12 }}>
              <NoticeBanner tone="info" message={fallbackNote} />
            </View>
          ) : null}

          {/* Ollie's plan for you */}
          {skills.length === 0 && exitingRows.length === 0 ? (
            <Card tone="marigoldSoft" style={{ marginTop: layout.cardGap }}>
              <Txt variant="subhead">No skills yet</Txt>
              <Txt variant="small" style={{ marginTop: 4 }}>
                Name one skill, like Guitar.
              </Txt>
            </Card>
          ) : (
            <Card tone="cream" style={styles.planCard}>
              <View testID="onboarding-plan">
                <View style={styles.planHead}>
                  <OllieStamp size={36} />
                  <View style={styles.flex}>
                    <Text style={styles.planKicker}>YOUR PLAN</Text>
                    <SwapText
                      text={skills.length === 1 ? skills[0].name : `${skills.length} skills`}
                      style={styles.planTitle}
                      numberOfLines={1}
                      reducedMotion={reducedMotion}
                    />
                  </View>
                </View>

                {skills.map((skill, index) => (
                  <PlanSkillRow
                    key={skill.name.toLowerCase()}
                    skill={skill}
                    index={index}
                    plan={planFor(skill.name)}
                    reducedMotion={reducedMotion}
                    disabled={sending || transcribing}
                    onPress={() => openSchedule(skill.name, skill.declaredLevel)}
                  />
                ))}
                {exitingRows.map((row) => (
                  <PlanSkillRow
                    key={row.key}
                    skill={row.skill}
                    index={skills.length}
                    plan={row.plan}
                    reducedMotion={reducedMotion}
                    exiting
                    onPress={() => undefined}
                  />
                ))}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setLangOpen(true)}
                  style={styles.langRow}
                  testID="onboarding-language"
                >
                  <View style={styles.flex}>
                    <Text style={styles.langLabel}>App language</Text>
                  </View>
                  <Text style={styles.langValue}>{ollieLanguage}</Text>
                  <ChevronRightIcon size={20} color={colors.ink} />
                </Pressable>

                {error ? (
                  <View style={{ marginTop: 12 }}>
                    <ErrorBanner message={error} />
                  </View>
                ) : null}

                <Btn
                  testID="onboarding-start"
                  label={busy ? 'Building…' : 'Start practising'}
                  onPress={() => void start()}
                  loading={busy}
                  disabled={busy}
                  style={{ marginTop: 16 }}
                />
              </View>
            </Card>
          )}

        </Screen>
      </View>

      {/* Schedule editor sheet */}
      <Sheet
        visible={Boolean(editingSkill)}
        onClose={() => setEditingName(null)}
        title={editingSkill ? `${editingSkill.name} schedule` : 'Schedule'}
        footer={<Btn testID="onboarding-schedule-save" label="Save schedule" onPress={saveSchedule} />}
      >
        {editingSkill ? (
          <>
            <Text style={styles.sheetSummary} testID={`onboarding-schedule-summary-${editingSlug}`}>
              {formatScheduleSummary(draftPlan, t)} · {t(LEVEL_LABELS[draftLevel])}
            </Text>

            <Text style={styles.sheetLabel}>Your level</Text>
            <View style={styles.levelRow}>
              {LEVELS.map((level) => (
                <Chip
                  key={level}
                  label={LEVEL_LABELS[level]}
                  selected={draftLevel === level}
                  onPress={() => setDraftLevel(level)}
                  small
                  tone="indigo"
                />
              ))}
            </View>

            <Text style={styles.sheetLabel}>Practice days</Text>
            <View style={styles.daysRow}>
              {DAY_TOGGLES.map((day) => {
                const on = draftPlan.daysOfWeek[day.index] === true;
                return (
                  <Pressable
                    key={day.index}
                    testID={`onboarding-day-${editingSlug}-${day.index}`}
                    accessibilityRole="button"
                    accessibilityLabel={day.long}
                    accessibilityState={{ selected: on }}
                    onPress={() => toggleDraftDay(day.index)}
                    style={[styles.dayBtn, on && styles.dayBtnOn]}
                  >
                    <Text style={[styles.dayText, { color: on ? colors.ink : colors.inkSoft }]}>{day.short[0]}</Text>
                  </Pressable>
                );
              })}
            </View>
            {warnDays ? (
              <Text style={styles.warn} testID="onboarding-days-warning">
                Keep at least 2 practice days.
              </Text>
            ) : null}

            <View style={styles.schedSplit}>
              <View style={styles.schedCol}>
                <Text style={styles.sheetLabel}>Minutes</Text>
                <View style={styles.stepper}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Fewer minutes"
                    testID={`onboarding-minutes-minus-${editingSlug}`}
                    onPress={() => stepDraftMinutes(-1)}
                    style={styles.stepBtn}
                  >
                    <Text style={styles.stepGlyph}>−</Text>
                  </Pressable>
                  <Text style={styles.stepValue}>{draftPlan.minutesTarget}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="More minutes"
                    testID={`onboarding-minutes-plus-${editingSlug}`}
                    onPress={() => stepDraftMinutes(1)}
                    style={styles.stepBtn}
                  >
                    <Text style={styles.stepGlyph}>+</Text>
                  </Pressable>
                </View>
              </View>
              <View style={styles.schedCol}>
                <Text style={styles.sheetLabel}>Time (IST)</Text>
                <View style={styles.stepper}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Earlier time"
                    testID={`onboarding-time-minus-${editingSlug}`}
                    onPress={() => stepDraftTime(-1)}
                    style={styles.stepBtn}
                  >
                    <Text style={styles.stepGlyph}>−</Text>
                  </Pressable>
                  <Text style={styles.stepValue}>{formatTimeLabel(draftPlan.preferredTime, t)}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Later time"
                    testID={`onboarding-time-plus-${editingSlug}`}
                    onPress={() => stepDraftTime(1)}
                    style={styles.stepBtn}
                  >
                    <Text style={styles.stepGlyph}>+</Text>
                  </Pressable>
                </View>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              testID={`onboarding-remove-${editingSlug}`}
              onPress={() => removeSkill(editingSkill.name)}
              style={styles.removeBtn}
              hitSlop={8}
            >
              <Text style={styles.removeText}>Remove {editingSkill.name} from my shelf</Text>
            </Pressable>
          </>
        ) : null}
      </Sheet>

      {/* App language sheet */}
      <Sheet visible={langOpen} onClose={() => setLangOpen(false)} title="App language">
        {OLLIE_LANGS.map((lang) => {
          const selected = lang === ollieLang;
          return (
            <Pressable
              key={lang}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                setOllieLang(lang);
                setLanguage(lang);
                setLangOpen(false);
                // Persist right away so the app + Ollie fallback use this language.
                void updateProfile({ ollieLang: lang }).catch(() => {});
              }}
              style={[styles.langOption, selected && styles.langOptionOn]}
            >
              <Txt variant="bodyMedium" style={styles.flex}>
                {appLanguageOptionLabel(lang)}
              </Txt>
              {selected ? <CheckIcon size={18} color={colors.ink} /> : null}
            </Pressable>
          );
        })}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  scrollWrap: { flex: 1 },
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 8 },
  signOut: { fontFamily: fonts.semibold, fontSize: 14, color: colors.inkSoft, textDecorationLine: 'underline' },
  hero: { alignItems: 'center', marginTop: 8, marginBottom: 8 },
  kicker: {
    fontFamily: fonts.bold,
    fontSize: 11.5,
    letterSpacing: 1.4,
    color: colors.vermilionDeep,
    marginTop: 6,
  },
  title: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.6,
    color: colors.ink,
    textAlign: 'center',
    marginTop: 4,
  },
  lead: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
    color: colors.inkSoft,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 6,
  },
  chatCard: { marginTop: layout.cardGap, paddingVertical: 14 },
  aRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  aAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  aBubble: {
    flexShrink: 1,
    maxWidth: '84%',
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    borderTopLeftRadius: 6,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  aText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink },
  hearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hearText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  uRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 10 },
  uBubble: {
    maxWidth: '84%',
    borderRadius: 16,
    borderTopRightRadius: 6,
    backgroundColor: colors.lavender,
    paddingHorizontal: 13,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  uText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 44, marginBottom: 10 },
  thinkingText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.inkSoft },
  suggestWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2, marginBottom: 4 },
  suggestChip: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  suggestText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink },
  planCard: { marginTop: layout.cardGap, paddingVertical: 16 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  planKicker: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: 1.2, color: colors.vermilionDeep },
  planTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 19, lineHeight: 23, color: colors.ink, marginTop: 1 },
  skillRowWrap: {},
  skillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...shadows.cardSmall,
  },
  rowAction: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 56,
    minHeight: 28,
  },
  updatedPill: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 72,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.leafSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  updatedPillText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  rowFlash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: colors.vermilion,
    backgroundColor: 'rgba(246,167,35,0.18)',
  },
  skillGlyph: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillName: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 22, color: colors.ink },
  skillSummary: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 17, color: colors.ink, marginTop: 1 },
  skillLevel: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, marginTop: 2 },
  editPill: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.cream,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  editPillText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(27,26,47,0.12)',
    paddingTop: 12,
    marginTop: 2,
    paddingBottom: 4,
  },
  langLabel: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink },
  langValue: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink },
  sheetSummary: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.ink, marginBottom: 12 },
  sheetLabel: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: colors.inkSoft, marginBottom: 7, marginTop: 6 },
  levelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  daysRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 5 },
  dayBtn: {
    flex: 1,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBtnOn: { backgroundColor: colors.marigold },
  dayText: { fontFamily: fonts.bold, fontSize: 13 },
  warn: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.vermilionDeep, marginTop: 6 },
  schedSplit: { flexDirection: 'row', gap: 12, marginTop: 12 },
  schedCol: { flex: 1 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 4,
    height: 44,
  },
  stepBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  stepGlyph: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 22, color: colors.ink },
  stepValue: { fontFamily: fonts.semibold, fontSize: 14.5, color: colors.ink },
  removeBtn: { alignSelf: 'center', marginTop: 16, paddingVertical: 6, paddingHorizontal: 10 },
  removeText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.vermilionDeep, textDecorationLine: 'underline' },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  langOptionOn: { backgroundColor: colors.butterSoft, borderColor: 'rgba(232,180,92,0.45)' },
});
