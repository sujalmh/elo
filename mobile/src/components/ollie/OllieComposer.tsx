import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import { CheckIcon, CloseIcon, MicIcon } from '@/components/icons';
import { FluidBars, PressBounce, PulseRings } from '@/components/painted/Motion';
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
  /** Optional: fires when the composer's rendered height changes (e.g. input grows to 2 lines). */
  onLayout?: (event: LayoutChangeEvent) => void;
}

/**
 * Voice-first composer for Talk to Ollie: tap the vermilion mic to record a short note
 * (Saaras transcribes it), watch the waveform while Ollie listens, or type in the fallback.
 */
export function OllieComposer({
  sending,
  transcribing,
  mic,
  error,
  onSend,
  onFocus,
  onLayout,
}: OllieComposerProps) {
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
    <View style={styles.wrap} onLayout={onLayout}>
      {notice ? (
        <Text style={styles.error} accessibilityRole="alert">
          {notice}
        </Text>
      ) : null}

      {recording ? (
        <View style={styles.row} testID="ollie-composer-recording">
          <PressBounce
            accessibilityRole="button"
            accessibilityLabel="Cancel voice note"
            onPress={() => void mic.cancel()}
            disabled={mic.phase === 'stopping'}
            style={styles.cancelBtn}
            hitSlop={6}
            scaleTo={0.9}
          >
            <CloseIcon size={18} color={colors.ink} />
          </PressBounce>
          <View style={styles.recPill}>
            <View style={styles.recDot} />
            <Text style={styles.recTime}>{formatClock(mic.elapsedMs)}</Text>
            <FluidBars
              active
              level={mic.phase === 'recording' ? mic.level : null}
              bars={14}
              height={24}
              barWidth={3}
              gap={2.5}
              color={colors.inkMuted}
              activeColor={colors.vermilion}
            />
          </View>
          <View style={styles.sendWrap}>
            {mic.phase === 'stopping' ? (
              <View style={styles.ringOverlay} pointerEvents="none">
                <PulseRings active size={62} color={colors.vermilion} />
              </View>
            ) : null}
            <PressBounce
              testID="ollie-mic-send"
              accessibilityRole="button"
              accessibilityLabel="Send voice note to Ollie"
              onPress={() => void mic.stop()}
              disabled={mic.phase === 'stopping'}
              style={[styles.micBtn, styles.micBtnActive]}
              hitSlop={6}
              scaleTo={0.9}
            >
              {mic.phase === 'stopping' ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <CheckIcon size={22} color={colors.white} strokeWidth={3.2} />
              )}
            </PressBounce>
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          <PressBounce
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
            style={[styles.micBtn, (busy || requesting) && { opacity: 0.55 }]}
            hitSlop={6}
            scaleTo={0.88}
          >
            {/* Only the mic-permission open shows a spinner here; transcribing/sending thinking
                lives in the presence bar + thread row (no extra orbit in the composer). */}
            {requesting ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <MicIcon size={24} color={colors.white} />
            )}
          </PressBounce>

          <TextInput
            testID="ollie-chat-input"
            accessibilityLabel="Message Ollie"
            value={text}
            onChangeText={(next) => {
              setText(next);
              if (mic.error) mic.clearError();
            }}
            placeholder="Or type to Ollie…"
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

          <PressBounce
            testID="ollie-chat-send"
            accessibilityRole="button"
            accessibilityLabel="Send to Ollie"
            accessibilityState={{ disabled: busy || text.trim().length === 0 }}
            onPress={submit}
            disabled={busy || text.trim().length === 0}
            style={[styles.sendBtn, (busy || text.trim().length === 0) && { opacity: 0.4 }]}
            hitSlop={6}
            scaleTo={0.88}
          >
            {/* Static arrow while sending: the thinking state lives in the presence bar + thread
                orbit row, not as a third spinner in the send button. */}
            <Text style={styles.sendGlyph}>↑</Text>
          </PressBounce>
        </View>
      )}

      {/* While transcribing/sending the thread carries the single animated status row, so the
          composer stays quiet instead of repeating "Ollie is thinking…" under the input. */}
      {!busy ? (
        <Text style={styles.hint} numberOfLines={1}>
          {recording
            ? 'Tap ✓ to send your voice note — or ✕ to cancel.'
            : 'Tap the mic to talk, or type. Short and honest works best.'}
        </Text>
      ) : null}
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
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.primary,
  },
  micBtnActive: { backgroundColor: colors.leaf, borderColor: colors.leaf },
  cancelBtn: {
    width: 40,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendWrap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  ringOverlay: { position: 'absolute', left: -7, top: -7, width: 62, height: 62 },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 104,
    borderWidth: 1,
    borderColor: colors.hairline,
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
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.butter,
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
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: radii.pill,
    backgroundColor: colors.vermilionSoft,
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.vermilion },
  recTime: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink, minWidth: 32 },
  hint: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, textAlign: 'center' },
});
