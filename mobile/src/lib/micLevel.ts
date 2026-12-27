import { RecordingPresets } from 'expo-audio';

/**
 * Same AAC .m4a preset used everywhere we record voice, with dBFS metering enabled so the UI
 * can drive live waveforms from the real microphone level (Android + iOS expo-audio).
 */
export const METERED_RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};

/**
 * expo-audio metering is dBFS (-160 silence .. 0 loudest). Clamp to a useful speech window
 * (-60..0) and curve it so normal talking spans the full 0..1 bar range.
 */
export function normaliseMicLevel(metering: number | null | undefined): number | null {
  if (typeof metering !== 'number' || !Number.isFinite(metering)) return null;
  const db = Math.max(-60, Math.min(0, metering));
  const linear = (db + 60) / 60;
  return Math.max(0, Math.min(1, Math.pow(linear, 1.45)));
}
