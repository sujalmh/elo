import React, { memo, useMemo } from 'react';
import {
  StyleSheet,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { colors } from '@/theme/tokens';
import { useOllieVoiceProgress } from '@/state/ollieVoice';

interface WordTiming {
  /** Word plus its trailing whitespace, so wrapped Text keeps natural spacing/newlines. */
  text: string;
  start: number;
  /** End of the spoken word + any trailing pause (highlight holds through the pause). */
  end: number;
}

/**
 * Splits reply text into words weighted by character length plus punctuation pauses
 * (comma/semicolon ~ mid pause, sentence end / paragraph break ~ longer pause). The weights
 * map linearly onto the audio's 0..1 progress, giving a stable per-word timing table.
 */
export function buildKaraokeTimings(text: string): { words: WordTiming[]; total: number } {
  const raw = String(text ?? '').match(/\S+\s*/g) ?? [];
  let cursor = 0;
  const words: WordTiming[] = raw.map((rawWord) => {
    const letters = rawWord.replace(/[^\p{L}\p{N}'’-]/gu, '');
    const base = Math.max(2.2, letters.length + 0.6);
    const stem = rawWord.trimEnd();
    let pause = 0;
    if (/[,;:]$/.test(stem)) pause += 2.4;
    else if (/[.!?…]$/.test(stem)) pause += 4.2;
    const newlines = rawWord.match(/\n/g)?.length ?? 0;
    if (newlines > 0) pause += 3 * newlines;
    const start = cursor;
    cursor += base + pause;
    return { text: rawWord, start, end: cursor };
  });
  return { words, total: Math.max(cursor, 1) };
}

/**
 * Karaoke-style reply text: as Bulbul speaks, words already spoken are full ink, the active
 * word gets a calm butter highlight, and upcoming words stay muted. Wraps naturally with no
 * layout shift. When not speaking (or with no audio) it renders the plain full-ink text
 * without subscribing to the playback clock.
 */
export const KaraokeText = memo(function KaraokeText({
  text,
  active,
  style,
}: {
  text: string;
  /** True only while THIS reply's audio is currently playing. */
  active: boolean;
  style?: StyleProp<TextStyle>;
}) {
  if (!active) return <Text style={style}>{text}</Text>;
  return <ActiveKaraokeText text={text} style={style} />;
});

/** Subscribes to the 10 Hz playback clock; only mounted while this reply is speaking. */
function ActiveKaraokeText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const { progress } = useOllieVoiceProgress();
  const timings = useMemo(() => buildKaraokeTimings(text), [text]);
  const finished = progress >= 0.995 || timings.words.length === 0;
  const clamped = Math.min(1, Math.max(0, progress));
  const playhead = clamped * timings.total;
  let activeIndex = 0;
  if (!finished) {
    for (let i = 0; i < timings.words.length; i += 1) {
      if (timings.words[i].start <= playhead) activeIndex = i;
      else break;
    }
  }
  const words = useMemo(
    () =>
      timings.words.map((word, index) => (
        <Text
          key={`${index}-${word.text}`}
          style={
            index === activeIndex ? styles.active : index > activeIndex ? styles.upcoming : undefined
          }
        >
          {word.text}
        </Text>
      )),
    [timings, activeIndex],
  );
  if (finished) return <Text style={style}>{text}</Text>;
  return <Text style={style}>{words}</Text>;
}

const styles = StyleSheet.create({
  active: {
    color: colors.ink,
    backgroundColor: colors.butter,
  },
  upcoming: {
    color: colors.inkMuted,
  },
});
