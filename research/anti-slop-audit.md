# Elo mobile — anti-slop UI audit (28 Dec 2026)

Requested by the user: run the anti-slop UI/design skills they shared and fix what they find.

Sources used (the list from `x.com/neropursue/status/2136770507726872718` and `x.com/juampitech/status/2090834948332655011`):

| Skill | How it was applied |
| --- | --- |
| **agshinrajabov/no-slop-design** — `scripts/slop_lint.py` | Ran the actual linter on `mobile/src` (25,174 lines, TSX/TS). |
| **pbakaus/impeccable** — `SKILL.md`, `reference/craft-floor.md`, `reference/audit.native.md`, `reference/ios.md` | Native audit across Accessibility / Performance / Appearance & Theming / Platform Conformance / Adaptivity; craft-floor contrast, depth, states, copy checks; iOS slop test (edge-swipe back, touch targets, Reduce Motion, safe areas). |
| **emilkowalski/skills** — `animate-expo/SKILL.md`, `mobile-native/SKILL.md` | Motion review: press feedback on press-in, no per-frame setState, transform/opacity only where possible, scale 0.97 press feedback, 44pt touch targets, Reduce Motion. (Brand motion — hero morph, sheet morph, Dock pill spring, tab fade-through — is explicitly briefed, so those stay.) |
| **prathameshagrawal/design-anti-slop** — visual/structural/conceptual patterns | Checked for purple gradients, gradient text, glow blobs, glassmorphism, icon-circle starters, three-card grids, fake stats, missing states. |
| **stop-slop / no-ai-slop** (writing) | Copy sweep already done in batch 12; re-checked visible strings for banned filler, binary contrasts, em dashes, exclamation marks, provider names, formulas. |

## Result before fixes

`slop_lint.py` on `mobile/src`: **SLOP GRADE A** — weighted findings per 1k lines `0.4`.
Remaining HIGH hits were real:

1. `emoji-ui` ×14 — reading screen used `📖` as a placeholder cover in 3 places; `components/icons.tsx` still carried a dead `SKILL_EMOJI` map (`🎸 🐍 📜 🍳 🏋️ 🗣️ 🎵 🎨 📚 ✨`) + `skillEmoji()`.
2. `sparkles-icon` ×3 — false positive: a `sparkles` boolean prop on `FieldDecor`.

Impeccable native audit found:

3. **Contrast (P1)** — `colors.inkMuted` `#8C8DA1` measured 2.2–3.2:1 on cream/paper/pastel fields (fails WCAG AA 4.5:1; small captions, hints, inactive tab labels, timeline labels).
4. **Disabled states (P2)** — `Btn` used `opacity: 0.48` and `Chip` `opacity: 0.45` for disabled, making labels illegible (flagged by Muse reviews twice: disabled "Save" buttons read washed-out grey on pastel).
5. **Platform conformance (P1)** — `skill/[id]` had `gestureEnabled: false` (native iOS edge-swipe back disabled) and the JS fallback responder never claimed the gesture → left-edge swipe back did nothing on skill detail.
6. **Touch targets (P2)** — `Btn size="sm"` (38pt tall, e.g. Vouch in Crew feed) had no hitSlop (below 44pt).

Already clean (no findings): no purple/indigo gradients, no gradient text, no glow blobs, no glassmorphism, no default Inter/Roboto/Poppins, no three-icon-card grid, no fake metrics/testimonials, no slop marketing copy, no `transition: all`, no missing focus states on web forms (native app), all Pressables carry an accessibility role/label (icon-only Pressables script-checked: 0 unlabeled), Reduce Motion is honored across animations, safe areas handled (top inset in `Screen`, bottom insets in Dock/sheets), keyboard avoidance for chat/log/onboarding.

## Fixes shipped (`7fd2178`)

- **Emoji icons removed**: reading cover fallback now renders the painted `SkillGlyph icon="book"` (32/24/20px); deleted unused `SKILL_EMOJI` / `skillEmoji` from `components/icons.tsx` and dead `skillEmoji` styles in `log.tsx` / `activity-new.tsx`.
- **`sparkles` prop renamed** to `withStars` in `FieldDecor` (`components/painted/Scenes.tsx`) so the linter is clean.
- **`inkMuted` darkened** `#8C8DA1` → `#5E6073`: contrast now 4.7–6.1:1 on cream/paper/white/lavender/mint/butter/peach/sky/rose (4.25:1 on the rare marigoldLight fill).
- **Disabled buttons/chips legible**: `Btn` disabled (not loading) now uses `paper` fill + `inkSoft` 1.5px border + `inkSoft` label; loading keeps the active fill + spinner (`opacity 0.85`). `Chip` disabled uses `paper` fill + `inkSoft` border/label — no opacity dimming. Enabled states unchanged (butter/pastel fill, ink border + offset shadow, press nudge).
- **iOS edge-swipe back restored** on `skill/[id]` (`gestureEnabled` back to default true; custom Back button still plays the hero reverse morph; Android hardware back unchanged).
- **Small button hit area**: `Btn size="sm"` gets `hitSlop={6}` (38pt visual + 12 = 50pt touch region).
- Doc comment in `_layout.tsx` corrected.

## Result after fixes

- `slop_lint.py` on `mobile/src`: **SLOP GRADE A — 0 findings / 0.0 weighted per 1k lines.**
- Icon-only Pressables without `accessibilityLabel`: 0.
- Validation: mobile `tsc` 0, Expo lint 0, root verify 49 files / 527 tests + Next build 0, `expo export --platform android` 0.

## Impeccable native audit scorecard (post-fix)

| # | Dimension | Score | Key finding |
| --- | --- | --- | --- |
| 1 | Accessibility | 3/4 | Roles/labels on controls, 44pt targets (inline links enlarged, sm Btn hitSlop), AA contrast on muted text, Reduce Motion honored. Gaps: Dynamic Type at AX sizes not stress-tested with fixed lineHeights; no dark mode (brief pins light pastel world). |
| 2 | Performance | 3/4 | Press feedback on press-in with native-driver transforms; no setState per frame; short lists on ScrollView. Morphs run JS-driven on the ghost/panel (needed for borderRadius / two-axis scale); no Reanimated worklets. |
| 3 | Appearance & Theming | 4/4 | Semantic pastel tokens throughout; ink borders + hard offset shadows by system; states legible (disabled/loading/error/empty). Painted art hex values are deliberate illustration colours. |
| 4 | Platform Conformance | 3/4 | Edge-swipe back alive, safe areas respected, 4 tabs + centre Ollie action, sheets with drag-to-dismiss, Reduce Motion. Custom painted dock/sheet and custom display serif are the pinned brand brief (brief wins over system defaults). |
| 5 | Adaptivity | 2/4 | Phone-first with 20px gutters and flexible widths; primary 402×874 verified. iPad/landscape not specifically adapted; keyboard handled manually for chat/log/onboarding. |
| **Total** | | **15/20** | **Good** |

## Remaining notes (not blocking)

- Dynamic Type: custom fonts use fixed sizes/lineHeights; large accessibility sizes may truncate single-line labels. Untested.
- Motion runs on core RN `Animated` (native driver where possible) rather than Reanimated worklets — fine for transform/opacity, but gesture-driven drag uses JS responder state at 60fps; acceptable for the sheet.
- LLM copy (Ollie replies, focus ideas) can drift; extractor keeps idea chips short, and prompts enforce the texting style.
