import { describe, expect, it } from 'vitest';
import {
  estimateChatCostInr,
  estimatePrismCostInr,
  estimateSttCostInr,
  estimateTokensFromChars,
  estimateTtsCostInr,
  ttsSpeakerFor,
  VOICE_MAP,
} from '@/lib/sarvam/client';
import { OLLIE_LANG_CODES } from '@/lib/domain/types';

describe('usage cost estimates (PAYG rates)', () => {
  it('chat: ₹10/1M in + ₹25/1M out', () => {
    expect(estimateChatCostInr(1_000_000, 0)).toBe(10);
    expect(estimateChatCostInr(0, 1_000_000)).toBe(25);
    expect(estimateChatCostInr(2500, 400)).toBeCloseTo(0.035, 4);
    expect(estimateChatCostInr(null, undefined)).toBe(0);
  });

  it('STT: ₹0.49 per minute', () => {
    expect(estimateSttCostInr(60)).toBeCloseTo(0.49, 4);
    expect(estimateSttCostInr(28)).toBeCloseTo(0.2287, 4);
    expect(estimateSttCostInr(-5)).toBe(0);
  });

  it('TTS: ₹2 per 1000 chars', () => {
    expect(estimateTtsCostInr(1000)).toBe(2);
    expect(estimateTtsCostInr(120)).toBeCloseTo(0.24, 4);
    expect(estimateTtsCostInr(null)).toBe(0);
  });

  it('Prism: ₹4 per 1M input tokens (chars/4 fallback)', () => {
    expect(estimatePrismCostInr(1_000_000)).toBe(4);
    expect(estimatePrismCostInr(500)).toBeCloseTo(0.002, 4);
    expect(estimateTokensFromChars(4001)).toBe(1001);
    expect(estimateTokensFromChars(0)).toBe(1);
  });
});

describe('voice map', () => {
  it('has a verified speaker for all 11 Ollie languages', () => {
    for (const lang of OLLIE_LANG_CODES) {
      expect(typeof VOICE_MAP[lang]).toBe('string');
      expect(VOICE_MAP[lang].length).toBeGreaterThan(0);
    }
    expect(VOICE_MAP['en-IN']).toBe('nupur_en_kids');
    expect(VOICE_MAP['hi-IN']).toBe('ishita_enhi_companion');
    expect(VOICE_MAP['ta-IN']).toBe('thenmozhi_ta_customer');
  });

  it('honors SARVAM_TTS_SPEAKERS_JSON overrides and ignores invalid JSON', () => {
    expect(ttsSpeakerFor('hi-IN', JSON.stringify({ 'hi-IN': 'chhavi_hi_kids' }))).toBe('chhavi_hi_kids');
    expect(ttsSpeakerFor('hi-IN', JSON.stringify({ 'ta-IN': 'other' }))).toBe('ishita_enhi_companion');
    expect(ttsSpeakerFor('hi-IN', '{not json')).toBe('ishita_enhi_companion');
    expect(ttsSpeakerFor('hi-IN', null)).toBe('ishita_enhi_companion');
  });
});
