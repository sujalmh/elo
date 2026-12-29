'use client';

import { PlayingCardDeck } from '@/components/deck/PlayingCardDeck';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { skillTheme } from '@/components/skills/skillTheme';
import { WeekStatusStrip } from '@/components/today/WeekStatusStrip';
import type { HabitPlan, SkillIconKey, SkillThemeKey } from '@/lib/contracts';
import styles from './HeroSkillDeck.module.css';

type HeroTone = 'leaf' | 'marigold' | 'neutral';

interface HeroSkill {
  id: string;
  name: string;
  themeKey: SkillThemeKey;
  icon: SkillIconKey;
  statusLabel: string;
  statusTone: HeroTone;
  streak: number;
  eloRating: number;
  eloRank: number | null;
  ctaLabel: string;
  plan: HabitPlan;
  weekMinutes: number[];
  todayCheckinId: string | null;
  todayHasProof: boolean;
}

/** Tuesday 29 Dec 2026: the sample week strip reads Mon done, Tue today, later open. */
const PROOF_DATE = '2026-12-29';

function makePlan(id: string, daysOfWeek: boolean[]): HabitPlan {
  return {
    id,
    daysOfWeek,
    minutesTarget: 20,
    preferredTime: '19:30',
    ifThenText: '',
    cueAfter: '',
    cuePlace: '',
  };
}

/* Same Today deck order as the mobile app: Guitar, Reading, Stretching, Singing. */
const HERO_SKILLS: HeroSkill[] = [
  {
    id: 'guitar',
    name: 'Guitar',
    themeKey: 'marigold',
    icon: 'guitar',
    statusLabel: 'Proof scored',
    statusTone: 'leaf',
    streak: 7,
    eloRating: 524,
    eloRank: 1,
    ctaLabel: "See today's card",
    plan: makePlan('hero-guitar', [false, true, true, true, true, true, false]),
    weekMinutes: [0, 0, 0, 0, 0, 30, 25],
    todayCheckinId: 'hero-guitar-today',
    todayHasProof: true,
  },
  {
    id: 'reading',
    name: 'Reading',
    themeKey: 'leaf',
    icon: 'book',
    statusLabel: 'Today',
    statusTone: 'marigold',
    streak: 12,
    eloRating: 480,
    eloRank: 2,
    ctaLabel: 'Log practice',
    plan: makePlan('hero-reading', [true, true, true, true, true, true, true]),
    weekMinutes: [0, 0, 0, 0, 0, 20, 0],
    todayCheckinId: null,
    todayHasProof: false,
  },
  {
    id: 'stretching',
    name: 'Stretching',
    themeKey: 'sky',
    icon: 'fitness',
    statusLabel: 'Logged',
    statusTone: 'marigold',
    streak: 4,
    eloRating: 430,
    eloRank: 6,
    ctaLabel: 'Log practice',
    plan: makePlan('hero-stretching', [false, true, true, false, true, false, true]),
    weekMinutes: [0, 0, 0, 0, 0, 10, 20],
    todayCheckinId: 'hero-stretching-today',
    todayHasProof: false,
  },
  {
    id: 'singing',
    name: 'Singing',
    themeKey: 'rose',
    icon: 'music',
    statusLabel: 'Rest day',
    statusTone: 'neutral',
    streak: 2,
    eloRating: 400,
    eloRank: null,
    ctaLabel: 'Log bonus practice',
    plan: makePlan('hero-singing', [false, true, false, true, false, true, false]),
    weekMinutes: [0, 0, 0, 0, 0, 10, 0],
    todayCheckinId: null,
    todayHasProof: false,
  },
];

function MiniFlame() {
  return (
    <svg viewBox="0 0 32 36" width="13" height="15" aria-hidden="true" focusable="false">
      <path
        d="M16 2 C19 9 28 13 28 22 C28 30 22.5 34 16 34 C9.5 34 4 30 4 22 C4 16 8.5 11.5 11 8 C11 12 13 13.5 14 13.5 C12 9 14 5 16 2 Z"
        fill="#E4472B"
        stroke="#1B1A2F"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M16 12 C19 16 23 18.5 23 23.5 C23 28 20 31 16 31 C12 31 9 28 9 23.5 C9 18.5 13 16 16 12 Z"
        fill="#FFC64B"
      />
    </svg>
  );
}

function MiniTrophy() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false">
      <path
        d="M7 4h10v5a5 5 0 0 1-10 0V4Z"
        fill="#FFC64B"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 14v4M8.5 20h7"
        fill="none"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Landing hero deck: four sample skills in the same card style as Today on the mobile app. */
export function HeroSkillDeck() {
  return (
    <div className={styles.deck}>
      <PlayingCardDeck
        data={HERO_SKILLS}
        keyExtractor={(skill) => skill.id}
        renderCard={(skill) => {
          const visual = skillTheme(skill.themeKey);
          const rankText = skill.eloRank != null ? `#${skill.eloRank}` : 'Unranked';
          return (
            <article className={styles.card}>
              <div
                className={styles.band}
                style={{ backgroundColor: visual.bg, color: visual.ink }}
              >
                <span className={styles.bandPattern} aria-hidden="true">
                  <span className={styles.bandRing} />
                  <span className={styles.bandStripe} />
                  <span className={styles.bandDotA} />
                  <span className={styles.bandDotB} />
                </span>
                <span className={styles.glyphTile} aria-hidden="true">
                  <SkillGlyph icon={skill.icon} />
                </span>
                <span className={styles.bandCopy}>
                  <span className={styles.bandName}>{skill.name}</span>
                  <span className={styles.bandStatus} data-tone={skill.statusTone}>
                    {skill.statusLabel}
                  </span>
                </span>
                <svg
                  className={styles.bandChevron}
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M9.5 5.5 L16 12 L9.5 18.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              <WeekStatusStrip
                skill={skill}
                proofDate={PROOF_DATE}
                tint={visual.soft}
                testIdPrefix="hero-week"
              />

              <div className={styles.body}>
                <div className={styles.miniRow}>
                  <div className={`${styles.miniTile} ${styles.streakMini}`}>
                    <div className={styles.miniTop}>
                      <span className={styles.miniIconBadge} aria-hidden="true">
                        <MiniFlame />
                      </span>
                      <span className={styles.miniLabel}>STREAK</span>
                    </div>
                    <div className={styles.miniValRow}>
                      <span className={styles.miniValue}>{skill.streak}</span>
                      <span className={styles.miniUnit}>{skill.streak === 1 ? 'day' : 'days'}</span>
                    </div>
                  </div>
                  <div className={`${styles.miniTile} ${styles.eloMini}`}>
                    <div className={styles.miniTop}>
                      <span className={styles.miniIconBadge} aria-hidden="true">
                        <MiniTrophy />
                      </span>
                      <span className={styles.miniLabel}>ELO</span>
                    </div>
                    <div className={styles.miniValRow}>
                      <span className={styles.miniValue}>{skill.eloRating}</span>
                      <span className={styles.miniUnit}>{rankText}</span>
                    </div>
                  </div>
                </div>

                <span className={styles.cardCta} aria-hidden="true">
                  {skill.ctaLabel}
                </span>
              </div>
              <span className={styles.innerLine} aria-hidden="true" />
            </article>
          );
        }}
        ariaLabel="Example Today skill deck"
        prevLabel="Previous skill card"
        nextLabel="Next skill card"
        testId="hero-skill-deck"
        cardTestIdPrefix="hero-skill-card"
        className={styles.deckRoot}
        initialHeight={358}
        clickToAdvance
      />
      <p className={styles.hint}>Swipe, tap or use the arrows. The top card goes to the bottom.</p>
    </div>
  );
}
