import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import { Sheet } from '@/components/ui';
import { VolumeIcon } from '@/components/icons';
import { OllieStamp } from '@/components/painted/Ollie';
import { useOllieChat } from '@/state/ollieChat';
import { useOllieVoice } from '@/state/ollieVoice';
import { OlliePresence, type OllieState } from './OlliePresence';
import { OllieComposer } from './OllieComposer';
import { SarvamLine } from './SarvamLine';
import { useOllieMic, type OllieMicClip } from './useOllieMic';

function AssistantBubble({ text, audioUrl }: { text: string; audioUrl: string | null }) {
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
        <Text style={styles.aText}>{text}</Text>
        {audioUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Stop Ollie' : 'Hear Ollie again'}
            onPress={() => {
              if (playing) voice.stop();
              else voice.play(audioUrl);
            }}
            style={({ pressed }) => [styles.hearBtn, pressed && { opacity: 0.8 }]}
            hitSlop={6}
          >
            <VolumeIcon size={15} />
            <Text style={styles.hearText}>{playing ? 'Stop' : 'Hear again'}</Text>
          </Pressable>
        ) : null}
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
  const presence: OllieState =
    recording || chat.transcribing
      ? 'listening'
      : chat.sending
        ? 'thinking'
        : voice.speaking
          ? 'speaking'
          : 'idle';

  const close = () => {
    void mic.cancel();
    chat.closeOllie();
  };

  // Keep the newest turn in view as the conversation grows.
  useEffect(() => {
    if (!chat.open) return undefined;
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 90);
    return () => clearTimeout(timer);
  }, [chat.open, chat.messages.length, chat.sending, chat.transcribing, chat.suggestions.length]);

  const canSuggest = !chat.sending && !chat.transcribing && !recording;
  const suggestions = chat.suggestions;

  return (
    <Sheet
      visible={chat.open}
      onClose={close}
      title="Talk to Ollie"
      scrollRef={scrollRef}
      footer={
        <View>
          <OllieComposer
            sending={chat.sending}
            transcribing={chat.transcribing}
            mic={mic}
            error={chat.voiceError}
            onSend={(text) => {
              chat.clearVoiceError();
              chat.sendMessage(text);
            }}
          />
          <SarvamLine />
        </View>
      }
    >
      <View style={styles.presenceWrap}>
        <OlliePresence
          state={presence}
          caption={chat.session.skillName ? `About ${chat.session.skillName}` : undefined}
        />
      </View>

      {chat.session.intro ? (
        <View style={styles.intro} testID="ollie-intro">
          <Text style={styles.introKicker}>OLLIE&apos;S FOCUS</Text>
          <Text style={styles.introText}>{chat.session.intro}</Text>
        </View>
      ) : null}

      <AssistantBubble text={chat.session.greeting} audioUrl={null} />

      {chat.messages.map((m) =>
        m.role === 'user' ? (
          <UserBubble key={m.id} text={m.content} />
        ) : (
          <AssistantBubble key={m.id} text={m.content} audioUrl={m.audioUrl ?? null} />
        ),
      )}

      {chat.sending ? (
        <View style={styles.thinkingRow} testID="ollie-thinking">
          <View style={styles.typingDots}>
            <View style={styles.typingDot} />
            <View style={[styles.typingDot, { opacity: 0.55 }]} />
            <View style={[styles.typingDot, { opacity: 0.3 }]} />
          </View>
          <Text style={styles.thinkingText}>Ollie is thinking…</Text>
        </View>
      ) : null}

      {canSuggest && suggestions.length > 0 ? (
        <View style={styles.suggestWrap} testID="ollie-suggestions">
          {suggestions.map((suggestion, index) => (
            <Pressable
              key={`${suggestion}-${index}`}
              testID={`ollie-suggestion-${index}`}
              accessibilityRole="button"
              onPress={() => {
                chat.clearVoiceError();
                chat.sendMessage(suggestion);
              }}
              style={({ pressed }) => [styles.suggestChip, pressed && { opacity: 0.8 }]}
            >
              <Text style={styles.suggestText}>{suggestion}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  presenceWrap: { alignItems: 'center', paddingTop: 2, paddingBottom: 10 },
  intro: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.lg,
    backgroundColor: colors.marigoldSoft,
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
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  aBubble: {
    flexShrink: 1,
    maxWidth: '84%',
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.lg,
    borderTopLeftRadius: 6,
    backgroundColor: colors.cream,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  aLabel: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.1, color: colors.vermilionDeep },
  aText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink, marginTop: 3 },
  hearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    backgroundColor: colors.paper,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hearText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  uRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 10 },
  uBubble: {
    maxWidth: '84%',
    borderRadius: radii.lg,
    borderTopRightRadius: 6,
    backgroundColor: colors.indigo,
    paddingHorizontal: 13,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  uText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.cream },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 44, marginBottom: 10 },
  typingDots: { flexDirection: 'row', gap: 4 },
  typingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.vermilion },
  thinkingText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.inkSoft },
  suggestWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2, marginBottom: 8 },
  suggestChip: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    backgroundColor: colors.cream,
    paddingHorizontal: 13,
    paddingVertical: 8,
    ...shadows.cardSmall,
  },
  suggestText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink },
});
