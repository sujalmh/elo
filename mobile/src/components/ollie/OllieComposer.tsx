import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import { CheckIcon, CloseIcon, MicIcon } from '@/components/icons';
import { WaveBars } from '@/components/painted/Motion';
import type { useOllieMic } from './useOllieMic';

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface OllieComposerProps {
  sending: boolean;
  transcribing: boolean;
  mic: ReturnType<typeof useOllieMic>;
  error?: string | null;
  onSend: (text: string) => void;
  /** Optional: called when the typed input gains focus (e.g. to reveal the thread). */
  onFocus?: () => void;
}

/**
 * Voice-first composer for Talk to Ollie: tap the vermilion mic to record a short note
 * (Saaras transcribes it), watch the waveform while Ollie listens, or type in the fallback.
 */
export function OllieComposer({ sending, transcribing, mic, error, onSend, onFocus }: OllieComposerProps) {
  const [text, setText] = useState('');
  const busy = sending || transcribing;
  const recording = mic.phase === 'recording' || mic.phase === 'stopping';
  const requesting = mic.phase === 'requesting';
  const notice = mic.error ?? error ?? null;

  const submit = () => {
    const clean = text.trim();
    if (!clean || busy || recording) return;
    setText('');
    onSend(clean);
  };

  return (
    <View style={styles.wrap}>
      {notice ? (
        <Text style={styles.error} accessibilityRole="alert">
          {notice}
        </Text>
      ) : null}

      {recording ? (
        <View style={styles.row} testID="ollie-composer-recording">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel voice note"
            onPress={() => void mic.cancel()}
            disabled={mic.phase === 'stopping'}
            style={styles.cancelBtn}
            hitSlop={6}
          >
            <CloseIcon size={18} color={colors.ink} />
          </Pressable>
          <View style={styles.recPill}>
            <View style={styles.recDot} />
            <Text style={styles.recTime}>{formatClock(mic.elapsedMs)}</Text>
            <WaveBars
              active={mic.phase === 'recording'}
              bars={14}
              height={22}
              barWidth={3}
              gap={2.5}
              color={colors.inkMuted}
              activeColor={colors.vermilion}
            />
          </View>
          <Pressable
            testID="ollie-mic-send"
            accessibilityRole="button"
            accessibilityLabel="Send voice note to Ollie"
            onPress={() => void mic.stop()}
            disabled={mic.phase === 'stopping'}
            style={[styles.micBtn, styles.micBtnActive]}
            hitSlop={6}
          >
            {mic.phase === 'stopping' ? (
              <ActivityIndicator size="small" color={colors.cream} />
            ) : (
              <CheckIcon size={22} color={colors.cream} strokeWidth={3.2} />
            )}
          </Pressable>
        </View>
      ) : (
        <View style={styles.row}>
          <Pressable
            testID="ollie-chat-mic"
            accessibilityRole="button"
            accessibilityLabel={
              requesting
                ? 'Opening the microphone'
                : busy
                  ? 'Ollie is busy'
                  : 'Talk to Ollie — record a voice note'
            }
            accessibilityState={{ disabled: busy || requesting }}
            onPress={() => {
              mic.clearError();
              void mic.start();
            }}
            disabled={busy || requesting}
            style={({ pressed }) => [
              styles.micBtn,
              (busy || requesting) && { opacity: 0.55 },
              pressed && styles.pressed,
            ]}
            hitSlop={6}
          >
            {requesting || transcribing ? (
              <ActivityIndicator size="small" color={colors.cream} />
            ) : (
              <MicIcon size={24} color={colors.cream} />
            )}
          </Pressable>

          <TextInput
            testID="ollie-chat-input"
            accessibilityLabel="Message Ollie"
            value={text}
            onChangeText={(next) => {
              setText(next);
              if (mic.error) mic.clearError();
            }}
            placeholder={
              transcribing ? 'Saaras is writing down what you said…' : sending ? 'Ollie is thinking…' : 'Or type to Ollie…'
            }
            placeholderTextColor={colors.inkMuted}
            editable={!busy}
            multiline
            maxLength={800}
            returnKeyType="send"
            submitBehavior="submit"
            onSubmitEditing={submit}
            onFocus={onFocus}
            style={styles.input}
          />

          <Pressable
            testID="ollie-chat-send"
            accessibilityRole="button"
            accessibilityLabel="Send to Ollie"
            accessibilityState={{ disabled: busy || text.trim().length === 0 }}
            onPress={submit}
            disabled={busy || text.trim().length === 0}
            style={({ pressed }) => [
              styles.sendBtn,
              (busy || text.trim().length === 0) && { opacity: 0.4 },
              pressed && styles.pressed,
            ]}
            hitSlop={6}
          >
            {sending ? (
              <ActivityIndicator size="small" color={colors.ink} />
            ) : (
              <Text style={styles.sendGlyph}>↑</Text>
            )}
          </Pressable>
        </View>
      )}

      <Text style={styles.hint} numberOfLines={1}>
        {recording
          ? 'Tap ✓ to send your voice note — or ✕ to cancel.'
          : transcribing
            ? 'Saaras is transcribing your voice note…'
            : sending
              ? 'Ollie is thinking…'
              : 'Tap the mic to talk, or type. Short and honest works best.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  error: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 17, color: colors.vermilionDeep },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  micBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    borderColor: colors.ink,
    backgroundColor: colors.vermilion,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  micBtnActive: { backgroundColor: colors.leaf },
  cancelBtn: {
    width: 40,
    height: 48,
    borderWidth: 0,
    backgroundColor: 'transparent',
    ...shadows.none,
  },
  pressed: { transform: [{ translateX: 1 }, { translateY: 1 }], opacity: 0.9 },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 104,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 10,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
  },
  sendBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  sendGlyph: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 24, color: colors.ink },
  recPill: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    backgroundColor: colors.vermilionSoft,
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.vermilion },
  recTime: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink, minWidth: 32 },
  hint: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, textAlign: 'center' },
});
