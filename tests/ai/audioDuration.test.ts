import { describe, expect, it } from 'vitest';
import {
  FALLBACK_AUDIO_BYTES_PER_SEC,
  estimateAudioDurationSec,
  estimateMp4DurationSec,
  estimateOggDurationSec,
  estimateWavDurationSec,
  estimateWebmDurationSec,
} from '@/lib/ai/validate';

function wavFixture(seconds: number, sampleRate = 16000, channels = 1, bits = 16): Uint8Array {
  const byteRate = sampleRate * channels * (bits / 8);
  const dataSize = Math.round(byteRate * seconds);
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, channels * (bits / 8), true);
  view.setUint16(34, bits, true);
  ascii(36, 'data');
  view.setUint32(40, dataSize, true);
  return bytes;
}

function mp4Fixture(timescale: number, duration: number): Uint8Array {
  const payload = new Uint8Array(100);
  const view = new DataView(payload.buffer);
  payload[0] = 0; // version 0
  view.setUint32(12, timescale, false);
  view.setUint32(16, duration, false);
  const mvhd = new Uint8Array(8 + payload.length);
  const mvhdView = new DataView(mvhd.buffer);
  mvhdView.setUint32(0, mvhd.length, false);
  mvhd.set([0x6d, 0x76, 0x68, 0x64], 4); // mvhd
  mvhd.set(payload, 8);
  const ftyp = new Uint8Array(16);
  new DataView(ftyp.buffer).setUint32(0, 16, false);
  ftyp.set([0x66, 0x74, 0x79, 0x70], 4); // ftyp
  const moov = new Uint8Array(8 + mvhd.length);
  const moovView = new DataView(moov.buffer);
  moovView.setUint32(0, moov.length, false);
  moov.set([0x6d, 0x6f, 0x6f, 0x76], 4); // moov
  moov.set(mvhd, 8);
  const out = new Uint8Array(ftyp.length + moov.length);
  out.set(ftyp, 0);
  out.set(moov, ftyp.length);
  return out;
}

function oggOpusFixture(granule: number): Uint8Array {
  const payload = new Uint8Array(30);
  payload.set(Buffer.from('OpusHead', 'ascii'), 0);
  const out = new Uint8Array(27 + 1 + payload.length);
  const view = new DataView(out.buffer);
  out.set(Buffer.from('OggS', 'ascii'), 0);
  out[4] = 0;
  out[5] = 0;
  // little-endian 64-bit granule at 6..13
  view.setUint32(6, granule >>> 0, true);
  view.setUint32(10, Math.floor(granule / 2 ** 32), true);
  out[26] = 1; // one segment
  out[27] = payload.length;
  out.set(payload, 28);
  return out;
}

function webmFixture(durationTicks: number): Uint8Array {
  const id = (bytes: number[]) => Uint8Array.from(bytes);
  const element = (elementId: number[], payload: Uint8Array): Uint8Array => {
    const out = new Uint8Array(elementId.length + 1 + payload.length);
    out.set(elementId, 0);
    out[elementId.length] = 0x80 | payload.length;
    out.set(payload, elementId.length + 1);
    return out;
  };
  const scale = element([0x2a, 0xd7, 0xb1], Uint8Array.from([0x0f, 0x42, 0x40])); // 1,000,000 ns
  const duration = new Uint8Array(8);
  new DataView(duration.buffer).setFloat64(0, durationTicks, false);
  const durationEl = element([0x44, 0x89], duration);
  const infoPayload = new Uint8Array(scale.length + durationEl.length);
  infoPayload.set(scale, 0);
  infoPayload.set(durationEl, scale.length);
  const info = element([0x15, 0x49, 0xa9, 0x66], infoPayload);
  return element([0x18, 0x53, 0x80, 0x67], info);
}

describe('estimateAudioDurationSec (STT cost accounting)', () => {
  it('reads WAV duration from fmt/data chunks', () => {
    const bytes = wavFixture(1.5);
    expect(estimateWavDurationSec(bytes)).toBe(1.5);
    expect(estimateAudioDurationSec(bytes, 'audio/wav')).toBe(1.5);
    expect(estimateAudioDurationSec(bytes, 'audio/x-wav;codecs=1')).toBe(1.5);
  });

  it('reads M4A/MP4 duration from moov/mvhd timescale', () => {
    const bytes = mp4Fixture(1000, 4500);
    expect(estimateMp4DurationSec(bytes)).toBe(4.5);
    expect(estimateAudioDurationSec(bytes, 'audio/mp4')).toBe(4.5);
    expect(estimateAudioDurationSec(bytes, 'audio/x-m4a')).toBe(4.5);
  });

  it('reads OGG Opus/Vorbis granule duration', () => {
    const bytes = oggOpusFixture(48_000);
    expect(estimateOggDurationSec(bytes)).toBe(1);
    expect(estimateAudioDurationSec(bytes, 'audio/ogg')).toBe(1);
  });

  it('reads WebM/Matroska Segment Info TimecodeScale + Duration', () => {
    const bytes = webmFixture(2500);
    expect(estimateWebmDurationSec(bytes)).toBe(2.5);
    expect(estimateAudioDurationSec(bytes, 'audio/webm')).toBe(2.5);
  });

  it('skips Ogg pages whose granule position is the -1 sentinel (0xFFFFFFFFFFFFFFFF)', () => {
    const opusPayload = new Uint8Array(30);
    opusPayload.set(Buffer.from('OpusHead', 'ascii'), 0);
    const dataPayload = new Uint8Array(16);
    const makePage = (payload: Uint8Array, granuleLo: number, granuleHi: number): Uint8Array => {
      const out = new Uint8Array(27 + 1 + payload.length);
      const view = new DataView(out.buffer);
      out.set(Buffer.from('OggS', 'ascii'), 0);
      view.setUint32(6, granuleLo, true);
      view.setUint32(10, granuleHi, true);
      out[26] = 1;
      out[27] = payload.length;
      out.set(payload, 28);
      return out;
    };
    const sentinelPage = makePage(opusPayload, 0xffffffff, 0xffffffff);
    const normalPage = makePage(dataPayload, 48_000, 0);
    const combined = new Uint8Array(sentinelPage.length + normalPage.length);
    combined.set(sentinelPage, 0);
    combined.set(normalPage, sentinelPage.length);
    expect(estimateOggDurationSec(combined)).toBe(1);
    expect(estimateAudioDurationSec(combined, 'audio/ogg')).toBe(1);
    // Sentinel-only page has no usable duration → parser returns null (fallback estimate applies).
    expect(estimateOggDurationSec(sentinelPage)).toBeNull();
  });

  it('falls back to bytes/bitrate for containers with no readable duration (e.g. MediaRecorder WebM)', () => {
    const raw = new Uint8Array(FALLBACK_AUDIO_BYTES_PER_SEC * 2);
    expect(estimateAudioDurationSec(raw, 'audio/webm')).toBe(2);
    expect(estimateAudioDurationSec(new Uint8Array(160), 'audio/mp4')).toBe(0.01);
    expect(estimateAudioDurationSec(new Uint8Array(1), 'audio/ogg')).toBe(0.001);
  });

  it('returns null for empty audio and still parses MP3 when requested', () => {
    expect(estimateAudioDurationSec(new Uint8Array(), 'audio/wav')).toBeNull();
    expect(estimateAudioDurationSec(new Uint8Array(), 'audio/mpeg')).toBeNull();
  });
});
