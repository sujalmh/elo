import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extensionForAudioMime,
  isAppleWebKit,
  pickRecorderAudioMime,
  recorderMimeCandidates,
} from '@/components/recorder/audioMime';

function fakeMediaRecorder(supported: string[]) {
  return class {
    static isTypeSupported(type: string) {
      return supported.includes(type);
    }
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('recorder audio MIME selection', () => {
  it('prefers MP4/AAC on iPhone Safari even when WebM is also reported', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1',
    });
    vi.stubGlobal('MediaRecorder', fakeMediaRecorder(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']));
    expect(isAppleWebKit()).toBe(true);
    expect(recorderMimeCandidates()[0]).toBe('audio/mp4');
    expect(pickRecorderAudioMime()).toBe('audio/mp4');
  });

  it('prefers MP4/AAC on desktop Safari', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    });
    expect(isAppleWebKit()).toBe(true);
    expect(recorderMimeCandidates()[0]).toBe('audio/mp4');
  });

  it('keeps WebM/Opus first on Chrome and does not treat Chrome as Safari', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    });
    vi.stubGlobal('MediaRecorder', fakeMediaRecorder(['audio/webm;codecs=opus', 'audio/mp4']));
    expect(isAppleWebKit()).toBe(false);
    expect(recorderMimeCandidates()[0]).toBe('audio/webm;codecs=opus');
    expect(pickRecorderAudioMime()).toBe('audio/webm;codecs=opus');
  });

  it('falls back to the next supported type and handles unavailable MediaRecorder', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) Safari/604.1' });
    vi.stubGlobal('MediaRecorder', fakeMediaRecorder(['audio/ogg;codecs=opus']));
    expect(pickRecorderAudioMime()).toBe('audio/ogg;codecs=opus');
    vi.stubGlobal('MediaRecorder', undefined);
    expect(pickRecorderAudioMime()).toBeNull();
  });

  it('maps normalized MIME types to upload extensions', () => {
    expect(extensionForAudioMime('audio/mp4')).toBe('.m4a');
    expect(extensionForAudioMime('audio/mp4;codecs=mp4a.40.2')).toBe('.m4a');
    expect(extensionForAudioMime('audio/x-m4a')).toBe('.m4a');
    expect(extensionForAudioMime('audio/webm;codecs=opus')).toBe('.webm');
    expect(extensionForAudioMime('audio/ogg')).toBe('.ogg');
    expect(extensionForAudioMime('audio/wav')).toBe('.wav');
  });
});
