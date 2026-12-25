import { describe, expect, it } from 'vitest';
import type { ShareCardData, ShareCardTextInput } from '@/lib/contracts';
import {
  fixtureShareCard,
  fixtureShareCardBaseline,
  fixtureShareCardBaselineText,
  fixtureShareCardFour,
  fixtureShareCardFourText,
  fixtureShareCardRescue,
  fixtureShareCardRescueText,
} from '@/lib/fixtures';
import {
  CARD_BRAND,
  buildShareCardText,
  canCreateShareCard,
  shareCardGridEmojis,
} from '@/lib/domain/shareCard';

const APP_URL = 'http://localhost:3000';

function inputFromPreview(preview: ShareCardTextInput & { text?: string }): ShareCardTextInput {
  return {
    issueNo: preview.issueNo,
    event: preview.event,
    proofScore: preview.proofScore,
    capped: preview.capped,
    isRescue: preview.isRescue,
    isBaseline: preview.isBaseline,
    skillName: preview.skillName,
    streak: preview.streak,
    grid: preview.grid,
    uncertain: preview.uncertain ?? null,
    quote: preview.quote,
    beat: preview.beat,
    url: preview.url,
  };
}

function inputFromData(data: ShareCardData): ShareCardTextInput {
  return {
    issueNo: data.issueNo,
    event: data.event,
    proofScore: data.proofScore,
    capped: data.capped,
    isRescue: data.isRescue,
    isBaseline: data.cardId === fixtureShareCardBaseline.cardId,
    skillName: data.skillName,
    streak: data.streak,
    grid: data.grid,
    uncertain: data.uncertain ?? null,
    quote: data.quote,
    beat: data.beat,
    url: `${APP_URL}/share/${data.cardId}`,
  };
}

describe('Proof Card copy matches the UI fixtures byte-for-byte', () => {
  it('standard card with skill + Beat line (4-member example Beat 2/3 Crewmates?)', () => {
    expect(buildShareCardText(inputFromPreview(fixtureShareCard.preview))).toBe(
      fixtureShareCard.text,
    );
    expect(buildShareCardText(inputFromData(fixtureShareCardFour))).toBe(fixtureShareCardFourText);
    expect(fixtureShareCardFourText).toContain('Beat 2/3 Crewmates?');
  });

  it('Baseline card: no skill line (hidden skill), no Beat line', () => {
    const text = buildShareCardText(inputFromData(fixtureShareCardBaseline));
    expect(text).toBe(fixtureShareCardBaselineText);
    expect(text).not.toContain('Skill');
    expect(text).not.toContain('Beat ');
    expect(text).toContain('Start your own practice: http://localhost:3000/share/fxBaselineCard01');
  });

  it('Rescue card: score line shows the Rescue cap and omits the Beat line', () => {
    const text = buildShareCardText(inputFromData(fixtureShareCardRescue));
    expect(text).toBe(fixtureShareCardRescueText);
    expect(text).toContain('6.0/10 (Rescue, capped at 6.0)');
    expect(text).not.toContain('Beat ');
  });
});

describe('Proof Card grid and copy rules', () => {
  it('grid order is Show Up → Evidence → Explain → Struggle → Growth, no spaces', () => {
    expect(
      shareCardGridEmojis({ showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 }),
    ).toBe('🟩🟩🟩🟨🟩');
    expect(
      shareCardGridEmojis({ showUp: 0, evidence: 0, explain: 1, struggle: 2, growth: 1 }),
    ).toBe('⬜⬜🟨🟩🟨');
    // Same grid with one uncertain check → ❔ in that tile (still counted as 1 in the score).
    expect(
      shareCardGridEmojis(
        { showUp: 2, evidence: 1, explain: 2, struggle: 1, growth: 2 },
        { evidence: true },
      ),
    ).toBe('🟩❔🟩🟨🟩');
    expect(
      shareCardGridEmojis(
        { showUp: 2, evidence: 1, explain: 2, struggle: 1, growth: 2 },
        { evidence: false, explain: true, struggle: false },
      ),
    ).toBe('🟩🟨❔🟨🟩');
  });

  it('renders every event label in full', () => {
    const base = inputFromData(fixtureShareCardFour);
    const labels = {
      teach_it: 'Practice update',
      tricky_bit: 'Tricky bit',
      from_memory: 'From memory',
      remix: 'Try it another way',
      before_after: 'Then and now',
    } as const;
    for (const [event, label] of Object.entries(labels)) {
      const lines = buildShareCardText({ ...base, event: event as keyof typeof labels }).split('\n');
      expect(lines[0]).toBe('🎯 ELO #05');
      expect(lines[1]).toBe(label);
    }
    expect(CARD_BRAND).toBe('ELO');
  });

  it('pads the Issue to two digits', () => {
    const base = inputFromPreview(fixtureShareCard.preview);
    expect(buildShareCardText({ ...base, issueNo: 1 }).split('\n')[0]).toBe('🎯 ELO #01');
    expect(buildShareCardText({ ...base, issueNo: 12 }).split('\n')[0]).toBe('🎯 ELO #12');
    expect(buildShareCardText({ ...base, issueNo: 100 }).split('\n')[0]).toBe('🎯 ELO #100');
  });

  it('omits the skill line only when skillName is null, and omits Beat when beat is null', () => {
    const base = inputFromData(fixtureShareCardFour);
    const text = buildShareCardText({ ...base, skillName: null, beat: null });
    expect(text).toBe(
      [
        '🎯 ELO #05',
        'Then and now',
        '8.3/10',
        'Streak 5🔥',
        '🟩🟩🟩🟨🟩',
        '',
        '"I played the whole verse"',
        '',
        'Start your own practice: http://localhost:3000/share/fxFourMemberCard',
      ].join('\n'),
    );
  });

  it('Beat line uses k/of from the board and supports k = 0', () => {
    const base = inputFromData(fixtureShareCardFour);
    const text = buildShareCardText({ ...base, beat: { k: 0, of: 3 } });
    expect(text).toContain('\nBeat 0/3 Crewmates?\nStart your own practice:');
    expect(text).toContain('Streak 5🔥');
  });

  it('Rescue copies keep the cached capped score as one decimal', () => {
    const base = inputFromData(fixtureShareCardRescue);
    const lines = buildShareCardText({ ...base, proofScore: 5.0 }).split('\n');
    expect(lines[3]).toBe('5.0/10 (Rescue, capped at 6.0)');
    expect(lines[4]).toBe('Streak 4🔥');
  });

  it('is a pure string builder: only scored non-Bonus proofs may create a card', () => {
    expect(canCreateShareCard({ status: 'scored', mode: 'full' })).toBe(true);
    expect(canCreateShareCard({ status: 'scored', mode: 'rescue' })).toBe(true);
    expect(canCreateShareCard({ status: 'scored', mode: 'bonus' })).toBe(false);
    expect(canCreateShareCard({ status: 'needs_witness', mode: 'full' })).toBe(false);
    expect(canCreateShareCard({ status: 'void', mode: 'full' })).toBe(false);
    expect(canCreateShareCard({ status: 'rejected', mode: 'full' })).toBe(false);
  });
});
