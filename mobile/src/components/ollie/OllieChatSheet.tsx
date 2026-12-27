import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import { Sheet } from '@/components/ui';
import { VolumeIcon } from '@/components/icons';
import { OllieStamp } from '@/components/painted/Ollie';
import { PressBounce, Reveal, ThinkingOrbit } from '@/components/painted/Motion';
import { useOllieChat, type OllieChatActionState } from '@/state/ollieChat';
import { useOllieVoice } from '@/state/ollieVoice';
import { clearOllieOrigin, peekOllieOrigin } from '@/state/ollieMorph';
import { OllieActionChip } from './OllieActionChip';
import { OlliePresence, OlliePresenceBar, type OllieState } from './OlliePresence';
import { OllieComposer } from './OllieComposer';
import { SarvamLine } from './SarvamLine';
import { KaraokeText } from './KaraokeText';
import { useOllieMic, type OllieMicClip } from './useOllieMic';

function AssistantBubble({
  text,
  audioUrl,
  action,
}: {
  text: string;
  audioUrl: string | null;
  action?: OllieChatActionState;
}) {
  const voice = useOllieVoice();
  const isCurrent = Boolean(audioUrl && voice.currentUrl === audioUrl);
  const playing = isCurrent && voice.speaking;
  return (
    <View style={styles.aRow}>
      <View style={styles.aAvatar}>
        <OllieStamp size={30} />
      </View>
      <View style={styles.aBubble}>
        <Text style={styles.aLabel}>OLLIE SAYS…</Text>
        <KaraokeText text={text} active={playing} style={styles.aText} />
        {audioUrl ? (
          <PressBounce
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Stop Ollie' : 'Hear Ollie again'}
            onPress={() => {
              if (playing) voice.stop();
              else voice.play(audioUrl);
            }}
            style={styles.hearBtn}
            hitSlop={6}
            scaleTo={0.94}
          >
            <VolumeIcon size={15} />
            <Text style={styles.hearText} numberOfLines={1}>
              {playing ? 'Stop' : 'Hear again'}
            </Text>
          </PressBounce>
        ) : null}
        {action ? <OllieActionChip action={action} /> : null}
      </View>
    </View>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <View style={styles.uRow}>
      <View style={styles.uBubble}>
        <Text style={styles.uText}>{text}</Text>
      </View>
    </View>
  );
}

/**
 * Global "Talk to Ollie" sheet: voice-first (Saaras mic -> Ollie 105B chat -> Bulbul reply audio
 * auto-plays), with suggestion chips and a typed fallback. Thread lives in OllieChatProvider.
 */
export function OllieChatSheet() {
  const chat = useOllieChat();
  const voice = useOllieVoice();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const mic = useOllieMic({
    onRecorded: (clip: OllieMicClip) => {
      chat.clearVoiceError();
      chat.sendRecordedAudio({ uri: clip.uri, durationMs: clip.durationMs });
    },
  });

  const recording = mic.phase === 'recording' || mic.phase === 'requesting' || mic.phase === 'stopping';
  const presence: OllieState = recording
    ? 'listening'
    : chat.transcribing
      ? 'thinking'
      : chat.sending
        ? 'thinking'
        : voice.speaking
          ? 'speaking'
          : 'idle';
  const presenceLabel = chat.transcribing
    ? 'Saaras is transcribing…'
    : chat.sending
      ? 'Ollie is thinking…'
      : undefined;
  const hasMessages = chat.messages.length > 0;
  /* Keyboard / focused input flips the big orb to the compact footer presence immediately, so the
     large presence never sits half-clipped under the header while the sheet shrinks. */
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  /* y-offset of the newest Ollie reply inside the thread (content coordinates). */
  const lastAssistantYRef = useRef<number | null>(null);
  const lastAssistantIndex = useMemo(() => {
    for (let i = chat.messages.length - 1; i >= 0; i -= 1) {
      if (chat.messages[i].role === 'assistant') return i;
    }
    return -1;
  }, [chat.messages]);
  useEffect(() => {
    if (lastAssistantIndex === -1) lastAssistantYRef.current = null;
  }, [lastAssistantIndex]);

  const close = () => {
    void mic.cancel();
    setKeyboardOpen(false);
    lastAssistantYRef.current = null;
    clearOllieOrigin();
    chat.closeOllie();
  };

  const scrollToEnd = useCallback((animated = true) => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated });
    });
  }, []);

  /* When the keyboard opens while the learner is typing their next message, keep the newest Ollie
     reply's START in view (scrollToEnd would push its first lines off the top). ScrollView clamps
     this offset for short threads, so a reply that fits stays fully visible. */
  const revealLatestReply = useCallback((animated = true) => {
    requestAnimationFrame(() => {
      const y = lastAssistantYRef.current;
      if (y != null) {
        scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated });
      } else {
        scrollRef.current?.scrollTo({ y: 0, animated });
      }
    });
  }, []);

  // Keep the newest turn in view as the conversation grows.
  useEffect(() => {
    if (!chat.open) return undefined;
    const timer = setTimeout(() => scrollToEnd(true), 110);
    return () => clearTimeout(timer);
  }, [chat.open, chat.messages.length, chat.sending, chat.transcribing, chat.suggestions.length, scrollToEnd]);

  // The keyboard shrinks the sheet: switch to the compact presence and reveal the latest reply
  // from its top once the keyboard animation has settled.
  useEffect(() => {
    if (!chat.open) return undefined;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const timers: ReturnType<typeof setTimeout>[] = [];
    const clearTimers = () => {
      timers.forEach(clearTimeout);
      timers.length = 0;
    };
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardOpen(true);
      clearTimers();
      timers.push(setTimeout(() => revealLatestReply(true), 200));
      timers.push(setTimeout(() => revealLatestReply(true), 440));
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardOpen(false);
      clearTimers();
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      clearTimers();
    };
  }, [chat.open, revealLatestReply]);

  const focusTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearFocusTimers = useCallback(() => {
    focusTimers.current.forEach(clearTimeout);
    focusTimers.current = [];
  }, []);
  useEffect(() => () => clearFocusTimers(), [clearFocusTimers]);
  const handleComposerFocus = useCallback(() => {
    setKeyboardOpen(true);
    clearFocusTimers();
    revealLatestReply(false);
    focusTimers.current.push(setTimeout(() => revealLatestReply(true), 260));
    focusTimers.current.push(setTimeout(() => revealLatestReply(true), 520));
  }, [clearFocusTimers, revealLatestReply]);

  /* Typing a long draft wraps the composer to 2+ lines: the footer grows and shrinks the thread
     viewport. Re-anchor the newest Ollie reply above the taller composer so it never clips. */
  const composerHeightRef = useRef(0);
  const composerReflowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (composerReflowTimer.current) clearTimeout(composerReflowTimer.current);
    },
    [],
  );
  const lastMessageIsAssistant =
    chat.messages.length > 0 && chat.messages[chat.messages.length - 1]?.role === 'assistant';
  const handleComposerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const next = Math.round(event.nativeEvent.layout.height);
      const prev = composerHeightRef.current;
      composerHeightRef.current = next;
      if (
        !chat.open ||
        !keyboardOpen ||
        prev === 0 ||
        next === prev ||
        !lastMessageIsAssistant ||
        chat.sending ||
        chat.transcribing
      ) {
        return;
      }
      revealLatestReply(false);
      if (composerReflowTimer.current) clearTimeout(composerReflowTimer.current);
      composerReflowTimer.current = setTimeout(() => revealLatestReply(true), 90);
    },
    [chat.open, chat.sending, chat.transcribing, keyboardOpen, lastMessageIsAssistant, revealLatestReply],
  );

  const canSuggest = !chat.sending && !chat.transcribing && !recording;
  const suggestions = chat.suggestions;
  const liveLevel = mic.phase === 'recording' ? mic.level : null;

  return (
    <Sheet
      visible={chat.open}
      onClose={close}
      title="Talk to Ollie"
      morphOrigin={chat.open ? peekOllieOrigin() : null}
      scrollRef={scrollRef}
      onContentSizeChange={() => {
        /* While the keyboard is up and the learner is reading/typing against the latest reply,
           size changes (e.g. the big orb collapsing) must not scrollToEnd and clip the reply top. */
        if (chat.open && (chat.sending || chat.transcribing || !keyboardOpen)) scrollToEnd(true);
      }}
      footer={
        <View>
          {/* Once messages exist — or as soon as the keyboard opens — the living presence pins
              above the composer instead of scrolling half-clipped out of the thread. While
              recording, the composer's own red waveform pill is the single focus. */}
          {(hasMessages || keyboardOpen) && !recording ? (
            <OlliePresenceBar state={presence} label={presenceLabel} level={liveLevel} />
          ) : null}
          <OllieComposer
            sending={chat.sending}
            transcribing={chat.transcribing}
            mic={mic}
            error={chat.voiceError}
            onSend={(text) => {
              chat.clearVoiceError();
              chat.sendMessage(text);
            }}
            onFocus={handleComposerFocus}
            onLayout={handleComposerLayout}
          />
          <SarvamLine />
        </View>
      }
    >
      {!hasMessages && !keyboardOpen ? (
        <View style={styles.presenceWrap}>
          <OlliePresence
            state={presence}
            label={presenceLabel}
            level={liveLevel}
            caption={chat.session.skillName ? `About ${chat.session.skillName}` : undefined}
          />
        </View>
      ) : null}

      {chat.session.intro ? (
        <Reveal delay={60} y={8}>
          <View style={styles.intro} testID="ollie-intro">
            <Text style={styles.introKicker}>OLLIE&apos;S FOCUS</Text>
            <Text style={styles.introText}>{chat.session.intro}</Text>
          </View>
        </Reveal>
      ) : null}

      <Reveal delay={90} y={10}>
        <AssistantBubble text={chat.session.greeting} audioUrl={null} />
      </Reveal>

      {chat.messages.map((m, index) =>
        m.role === 'user' ? (
          <Reveal key={m.id} delay={Math.min(index, 5) * 28} y={10}>
            <UserBubble text={m.content} />
          </Reveal>
        ) : (
          <Reveal
            key={m.id}
            delay={Math.min(index, 5) * 28}
            y={10}
            onLayout={
              index === lastAssistantIndex
                ? (event) => {
                    lastAssistantYRef.current = event.nativeEvent.layout.y;
                  }
                : undefined
            }
          >
            <AssistantBubble text={m.content} audioUrl={m.audioUrl ?? null} action={m.action} />
          </Reveal>
        ),
      )}

      {chat.sending ? (
        <Reveal y={8}>
          <View style={styles.thinkingRow} testID="ollie-thinking">
            <ThinkingOrbit size={22} color={colors.vermilion} accent={colors.marigold} />
            <Text style={styles.thinkingText}>Writing a reply…</Text>
          </View>
        </Reveal>
      ) : null}

      {canSuggest && suggestions.length > 0 ? (
        <View style={styles.suggestWrap} testID="ollie-suggestions">
          {suggestions.map((suggestion, index) => (
            <Reveal key={`${suggestion}-${index}`} delay={index * 45} y={8}>
              <PressBounce
                testID={`ollie-suggestion-${index}`}
                accessibilityRole="button"
                onPress={() => {
                  chat.clearVoiceError();
                  chat.sendMessage(suggestion);
                }}
                style={styles.suggestChip}
                scaleTo={0.95}
              >
                <Text style={styles.suggestText}>{suggestion}</Text>
              </PressBounce>
            </Reveal>
          ))}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  presenceWrap: { alignItems: 'center', paddingTop: 2, paddingBottom: 10 },
  intro: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.lg,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
    ...shadows.cardSmall,
  },
  introKicker: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: 1.1, color: colors.inkSoft },
  introText: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19, color: colors.ink, marginTop: 2 },
  aRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  aAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.butter,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  aBubble: {
    flexShrink: 1,
    maxWidth: '84%',
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.lg,
    borderTopLeftRadius: 6,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  aLabel: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.1, color: colors.vermilionDeep },
  aText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink, marginTop: 3 },
  hearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    width: 126,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.pill,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hearText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  uRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 10 },
  uBubble: {
    maxWidth: '84%',
    borderRadius: radii.lg,
    borderTopRightRadius: 6,
    backgroundColor: colors.lavender,
    paddingHorizontal: 13,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  uText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 44, marginBottom: 10, minHeight: 26 },
  thinkingText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.inkSoft },
  suggestWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2, marginBottom: 8 },
  suggestChip: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.pill,
    backgroundColor: colors.white,
    paddingHorizontal: 13,
    paddingVertical: 8,
    ...shadows.cardSmall,
  },
  suggestText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink },
});
