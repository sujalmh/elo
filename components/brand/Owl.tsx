import styles from './Owl.module.css';

export type OwlVariant = 'hero' | 'listener' | 'stamp';

export interface OwlProps {
  variant?: OwlVariant;
  className?: string;
  /** Accessible name. Pass an empty string for decorative use. */
  title?: string;
}

const DEFAULT_LABEL = 'Ollie the Owl wearing marigold headphones';

/**
 * Ollie the Owl — original inline SVG in three painted variants.
 * Ported from design/sketch-board.html: hero (280×272), listener close-up
 * (260×280) and stamp face (80×80). No AI-generated faces anywhere.
 */
export function Owl({ variant = 'hero', className, title }: OwlProps) {
  const label = title ?? DEFAULT_LABEL;
  const decorative = label === '';
  const a11y = decorative
    ? ({ 'aria-hidden': true } as const)
    : ({ role: 'img', 'aria-label': label } as const);
  const classes = [styles.owl, className].filter(Boolean).join(' ');

  if (variant === 'listener') {
    return (
      <svg
        className={classes}
        viewBox="0 0 260 280"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid meet"
        {...a11y}
      >
        <rect width="260" height="280" fill="#F4C750" />
        <circle cx="132" cy="146" r="108" fill="#FCE08A" opacity="0.65" />
        <path d="M-8 66 Q32 48 56 76 Q30 100 -8 92 Z" fill="#9BC259" opacity="0.45" />
        <path d="M214 20 Q254 2 272 34 Q244 64 208 48 Z" fill="#9BC259" opacity="0.45" />
        <path
          d="M36 38 L39 45 L46 48 L39 51 L36 58 L33 51 L26 48 L33 45 Z"
          fill="#FBF1DE"
          stroke="#1B1A2F"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle cx="222" cy="82" r="4" fill="#E4472B" opacity="0.68" />

        <g transform="translate(132, 166) rotate(-5)">
          {/* Headphone band */}
          <path
            d="M-84 -24 C-86 -112 86 -112 84 -24"
            fill="none"
            stroke="#1B1A2F"
            strokeWidth="19"
            strokeLinecap="round"
          />
          <path
            d="M-84 -24 C-86 -112 86 -112 84 -24"
            fill="none"
            stroke="#1E2A78"
            strokeWidth="11.5"
            strokeLinecap="round"
          />
          <path
            d="M-72 -48 C-58 -96 58 -96 72 -48"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2.8"
            strokeLinecap="round"
            opacity="0.58"
          />

          {/* Ear tufts */}
          <path d="M-50 -64 L-76 -102 L-28 -80 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="3.4" strokeLinejoin="round" />
          <path d="M-48 -72 L-64 -92 L-38 -80 Z" fill="#F6A723" />
          <path d="M50 -64 L76 -102 L28 -80 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="3.4" strokeLinejoin="round" />
          <path d="M48 -72 L64 -92 L38 -80 Z" fill="#F6A723" />

          {/* Head and upper torso */}
          <path
            d="M0 -84 C-60 -84 -86 -44 -86 16 C-86 80 -58 128 0 128 C58 128 86 80 86 16 C86 -44 60 -84 0 -84 Z"
            fill="#1E2A78"
            stroke="#1B1A2F"
            strokeWidth="3.8"
            strokeLinejoin="round"
          />
          <ellipse cx="0" cy="-68" rx="40" ry="11" fill="#3244A6" opacity="0.65" />

          {/* Marigold belly peeking at bottom */}
          <path
            d="M0 32 C-48 32 -66 64 -62 114 C-46 126 -24 128 0 128 C24 128 46 126 62 114 C66 64 48 32 0 32 Z"
            fill="#F6A723"
            stroke="#1B1A2F"
            strokeWidth="3"
          />
          <path d="M-36 74 Q-20 88 -4 74 Q12 88 28 74" fill="none" stroke="#1B1A2F" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M-28 96 Q-10 108 8 96 Q24 106 36 96" fill="none" stroke="#C7361C" strokeWidth="2.6" strokeLinecap="round" />
          {/* Folk star on chest */}
          <path
            d="M0 39 L3.2 47.2 L11.5 50.5 L3.2 53.8 L0 62 L-3.2 53.8 L-11.5 50.5 L-3.2 47.2 Z"
            fill="#FBF1DE"
            stroke="#1B1A2F"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Facial disc */}
          <path
            d="M0 -36 C-12 -54 -52 -56 -66 -32 C-80 -8 -68 28 -32 34 C-18 36 -7 33 0 26 C7 33 18 36 32 34 C68 28 80 -8 66 -32 C52 -56 12 -54 0 -36 Z"
            fill="#FBF1DE"
            stroke="#1B1A2F"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <path d="M-54 -36 Q-34 -50 -14 -36" fill="none" stroke="#F6A723" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M14 -40 Q34 -54 54 -38" fill="none" stroke="#F6A723" strokeWidth="3.6" strokeLinecap="round" />

          {/* Curious eyes */}
          <circle cx="-32" cy="-8" r="24" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="3.4" />
          <circle cx="-35" cy="-4" r="14" fill="#1B1A2F" />
          <circle cx="-35" cy="-4" r="14" fill="none" stroke="#1E2A78" strokeWidth="2.8" />
          <circle cx="-41" cy="-10" r="5.2" fill="#FFFFFF" />
          <circle cx="-28" cy="2" r="2.4" fill="#FBF1DE" />

          <circle cx="32" cy="-8" r="24" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="3.4" />
          <circle cx="29" cy="-4" r="14" fill="#1B1A2F" />
          <circle cx="29" cy="-4" r="14" fill="none" stroke="#1E2A78" strokeWidth="2.8" />
          <circle cx="23" cy="-10" r="5.2" fill="#FFFFFF" />
          <circle cx="36" cy="2" r="2.4" fill="#FBF1DE" />

          {/* Rosy cheeks */}
          <ellipse cx="-54" cy="14" rx="7.5" ry="4" fill="#E4472B" opacity="0.34" />
          <ellipse cx="54" cy="14" rx="7.5" ry="4" fill="#E4472B" opacity="0.34" />

          {/* Vermilion beak */}
          <path d="M0 -3 L12 10 L0 26 L-12 10 Z" fill="#E4472B" stroke="#1B1A2F" strokeWidth="3" strokeLinejoin="round" />
          <path d="M0 -3 L11 10 L0 11 Z" fill="#F6A723" opacity="0.55" />

          {/* Ear cups */}
          <g transform="translate(-88, -12)">
            <rect x="-15" y="-28" width="30" height="56" rx="14" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3.6" />
            <rect x="-8" y="-19" width="16" height="38" rx="8" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
            <circle cx="0" cy="0" r="3.6" fill="#1E2A78" />
          </g>
          <g transform="translate(88, -12)">
            <rect x="-15" y="-28" width="30" height="56" rx="14" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3.6" />
            <rect x="-8" y="-19" width="16" height="38" rx="8" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
            <circle cx="0" cy="0" r="3.6" fill="#1E2A78" />
          </g>

          {/* Raised listening wing */}
          <g transform="translate(74, 34) rotate(-26)">
            <path
              d="M0 -24 C28 -18 42 14 26 42 C16 54 -4 48 -10 30 C-16 14 -12 -14 0 -24 Z"
              fill="#141D56"
              stroke="#1B1A2F"
              strokeWidth="3.6"
              strokeLinejoin="round"
            />
            <path d="M2 -14 C20 -8 30 14 18 32 C10 40 -2 36 -6 22 C-10 10 -6 -6 2 -14 Z" fill="#1E2A78" />
            <path d="M20 8 Q8 16 -1 8" fill="none" stroke="#FBF1DE" strokeWidth="2.4" strokeLinecap="round" opacity="0.78" />
            <path d="M18 22 Q7 29 -2 22" fill="none" stroke="#FFC64B" strokeWidth="2.4" strokeLinecap="round" opacity="0.88" />
          </g>

          {/* Boom mic */}
          <path d="M-82 14 Q-64 38 -20 26" fill="none" stroke="#1B1A2F" strokeWidth="4.8" strokeLinecap="round" />
          <path d="M-82 14 Q-64 38 -20 26" fill="none" stroke="#FBF1DE" strokeWidth="1.8" strokeLinecap="round" />
          <ellipse cx="-18" cy="25" rx="7" ry="5" transform="rotate(14 -18 25)" fill="#C7361C" stroke="#1B1A2F" strokeWidth="2.4" />
        </g>
      </svg>
    );
  }

  if (variant === 'stamp') {
    return (
      <svg
        className={classes}
        viewBox="0 0 80 80"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid meet"
        {...a11y}
      >
        <circle cx="40" cy="40" r="40" fill="#F6CE5A" />
        <path d="M15 39 C15 12 65 12 65 39" fill="none" stroke="#1B1A2F" strokeWidth="6.5" strokeLinecap="round" />
        <path d="M15 39 C15 12 65 12 65 39" fill="none" stroke="#1E2A78" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M24 26 L16 14 L32 22 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M56 26 L64 14 L48 22 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.4" strokeLinejoin="round" />
        <circle cx="40" cy="45" r="24" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.8" />
        <path
          d="M40 31 C36 25 22 25 18 35 C15 44 20 56 32 58 C36 59 38 57 40 55 C42 57 44 59 48 58 C60 56 65 44 62 35 C58 25 44 25 40 31 Z"
          fill="#FBF1DE"
          stroke="#1B1A2F"
          strokeWidth="2.2"
        />
        <circle cx="30" cy="42" r="8" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="2.2" />
        <circle cx="31" cy="42.5" r="4.5" fill="#1B1A2F" />
        <circle cx="29" cy="40.5" r="1.8" fill="#FFFFFF" />
        <circle cx="50" cy="42" r="8" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="2.2" />
        <circle cx="49" cy="42.5" r="4.5" fill="#1B1A2F" />
        <circle cx="47" cy="40.5" r="1.8" fill="#FFFFFF" />
        <path d="M40 46 L45 52 L40 58 L35 52 Z" fill="#E4472B" stroke="#1B1A2F" strokeWidth="2" strokeLinejoin="round" />
        <rect x="9" y="33" width="11" height="20" rx="5.5" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2.4" />
        <rect x="60" y="33" width="11" height="20" rx="5.5" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2.4" />
      </svg>
    );
  }

  // variant === 'hero'
  return (
    <svg
      className={classes}
      viewBox="0 0 280 272"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid meet"
      {...a11y}
    >
      {/* Gouache painted butter backdrop halo and leaf smears */}
      <rect width="280" height="272" fill="#F6CE5A" />
      <ellipse cx="140" cy="146" rx="112" ry="104" fill="#FCE085" opacity="0.68" />
      <path d="M22 196 Q54 176 80 186 Q60 218 28 220 Z" fill="#A9C862" opacity="0.48" />
      <path d="M214 78 Q242 54 268 74 Q256 108 224 102 Z" fill="#A9C862" opacity="0.45" />
      {/* Four-point stars and petals */}
      <path
        d="M46 56 L49 64 L57 67 L49 70 L46 78 L43 70 L35 67 L43 64 Z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M232 48 L234.5 54 L240.5 56.5 L234.5 59 L232 65 L229.5 59 L223.5 56.5 L229.5 54 Z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="52" cy="112" r="4" fill="#F6A723" opacity="0.8" />
      <circle cx="230" cy="166" r="4.5" fill="#E4472B" opacity="0.72" />
      <circle cx="212" cy="36" r="3" fill="#1E7A52" opacity="0.7" />
      {/* Leaf sprig behind the branch */}
      <g transform="translate(226, 206) rotate(-14)">
        <path d="M-10 18 Q2 4 14 -12" fill="none" stroke="#155C3D" strokeWidth="3" strokeLinecap="round" />
        <path d="M2 6 C-12 0 -14 14 -2 18 C4 14 6 9 2 6 Z" fill="#1E7A52" stroke="#1B1A2F" strokeWidth="2" />
        <path d="M8 -2 C20 -6 22 8 10 12 C4 8 4 2 8 -2 Z" fill="#1E7A52" stroke="#1B1A2F" strokeWidth="2" />
      </g>
      {/* Painted branch perch */}
      <path
        d="M36 228 Q138 214 246 226 Q252 233 242 239 Q140 227 38 240 Q28 235 36 228 Z"
        fill="#7A4B2A"
        stroke="#1B1A2F"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M62 231 Q136 222 216 229" fill="none" stroke="#A66D3F" strokeWidth="3" strokeLinecap="round" opacity="0.8" />
      <path d="M52 225 C34 210 38 192 56 202 C60 212 58 221 52 225 Z" fill="#1E7A52" stroke="#1B1A2F" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M68 222 C74 202 92 204 86 220 C80 224 72 224 68 222 Z" fill="#155C3D" stroke="#1B1A2F" strokeWidth="2.2" strokeLinejoin="round" />
      {/* Ground shadow on branch */}
      <ellipse cx="140" cy="224" rx="48" ry="6" fill="#1B1A2F" opacity="0.22" />

      {/* Left wing, raised cheerfully */}
      <g transform="translate(86, 146) rotate(-18)">
        <path
          d="M6 -20 C-22 -14 -34 16 -22 44 C-14 58 4 56 14 40 C22 24 20 -10 6 -20 Z"
          fill="#141D56"
          stroke="#1B1A2F"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M4 -12 C-16 -6 -24 14 -16 34 C-9 44 2 42 8 30 C13 18 12 -4 4 -12 Z" fill="#1E2A78" />
        <path d="M-16 14 Q-6 20 2 12" fill="none" stroke="#FBF1DE" strokeWidth="2.2" strokeLinecap="round" opacity="0.72" />
        <path d="M-14 28 Q-4 34 4 26" fill="none" stroke="#FFC64B" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
        <path d="M-9 40 Q-1 45 5 39" fill="none" stroke="#FBF1DE" strokeWidth="2" strokeLinecap="round" opacity="0.68" />
      </g>

      {/* Right wing, tucked cozy */}
      <g transform="translate(194, 152) rotate(12)">
        <path
          d="M-4 -18 C22 -10 34 20 22 48 C14 60 -4 56 -12 38 C-18 22 -16 -8 -4 -18 Z"
          fill="#141D56"
          stroke="#1B1A2F"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M-2 -10 C16 -4 24 18 15 36 C8 46 -2 44 -8 30 C-12 18 -10 -2 -2 -10 Z" fill="#1E2A78" />
        <path d="M16 16 Q6 22 -2 14" fill="none" stroke="#FBF1DE" strokeWidth="2.2" strokeLinecap="round" opacity="0.72" />
        <path d="M14 30 Q4 36 -4 28" fill="none" stroke="#FFC64B" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
      </g>

      {/* Headphone band arching over the head */}
      <path d="M74 114 C72 44 208 44 206 114" fill="none" stroke="#1B1A2F" strokeWidth="15" strokeLinecap="round" />
      <path d="M74 114 C72 44 208 44 206 114" fill="none" stroke="#1E2A78" strokeWidth="9" strokeLinecap="round" />
      <path d="M84 96 C94 56 186 56 196 96" fill="none" stroke="#FBF1DE" strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />

      {/* Feathered ear tufts */}
      <path d="M98 76 L80 48 L114 64 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="3" strokeLinejoin="round" />
      <path d="M98 70 L88 56 L106 64 Z" fill="#F6A723" />
      <path d="M182 76 L200 48 L166 64 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="3" strokeLinejoin="round" />
      <path d="M182 70 L192 56 L174 64 Z" fill="#F6A723" />

      {/* Round body */}
      <path
        d="M140 62 C92 62 68 96 68 144 C68 196 96 222 140 222 C184 222 212 196 212 144 C212 96 188 62 140 62 Z"
        fill="#1E2A78"
        stroke="#1B1A2F"
        strokeWidth="3.4"
        strokeLinejoin="round"
      />
      <ellipse cx="140" cy="76" rx="34" ry="9" fill="#3244A6" opacity="0.65" />

      {/* Marigold belly */}
      <path
        d="M140 144 C102 144 88 168 92 196 C96 214 114 221 140 221 C166 221 184 214 188 196 C192 168 178 144 140 144 Z"
        fill="#F6A723"
        stroke="#1B1A2F"
        strokeWidth="2.6"
      />
      <ellipse cx="140" cy="186" rx="38" ry="28" fill="#FFC64B" opacity="0.65" />

      {/* Scalloped belly feathers */}
      <path d="M108 174 Q118 184 128 174 Q138 184 148 174 Q158 184 168 174" fill="none" stroke="#1B1A2F" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M116 190 Q128 200 140 190 Q152 200 164 190" fill="none" stroke="#C7361C" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M122 206 Q131 214 140 206 Q149 214 158 206" fill="none" stroke="#FBF1DE" strokeWidth="2.4" strokeLinecap="round" />

      {/* Tiny folk star on chest */}
      <path
        d="M140 149 L142.8 156.2 L150 159 L142.8 161.8 L140 169 L137.2 161.8 L130 159 L137.2 156.2 Z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Cream heart-shaped facial disc */}
      <path
        d="M140 94 C132 80 100 78 88 96 C78 112 86 142 114 148 C126 150 135 147 140 142 C145 147 154 150 166 148 C194 142 202 112 192 96 C180 78 148 80 140 94 Z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M98 93 Q112 84 128 94" fill="none" stroke="#F6A723" strokeWidth="3" strokeLinecap="round" />
      <path d="M152 94 Q168 84 182 93" fill="none" stroke="#F6A723" strokeWidth="3" strokeLinecap="round" />

      {/* Big expressive eyes */}
      <circle cx="114" cy="116" r="19" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="3" />
      <circle cx="116" cy="117" r="11" fill="#1B1A2F" />
      <circle cx="116" cy="117" r="11" fill="none" stroke="#1E2A78" strokeWidth="2.4" />
      <circle cx="111.5" cy="112" r="4.2" fill="#FFFFFF" />
      <circle cx="121" cy="121" r="2" fill="#FBF1DE" />

      <circle cx="166" cy="116" r="19" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="3" />
      <circle cx="164" cy="117" r="11" fill="#1B1A2F" />
      <circle cx="164" cy="117" r="11" fill="none" stroke="#1E2A78" strokeWidth="2.4" />
      <circle cx="159.5" cy="112" r="4.2" fill="#FFFFFF" />
      <circle cx="169" cy="121" r="2" fill="#FBF1DE" />

      {/* Rosy folk cheeks */}
      <ellipse cx="96" cy="133" rx="6" ry="3.5" fill="#E4472B" opacity="0.34" />
      <ellipse cx="184" cy="133" rx="6" ry="3.5" fill="#E4472B" opacity="0.34" />

      {/* Vermilion diamond beak */}
      <path d="M140 120 L150 130 L140 142 L130 130 Z" fill="#E4472B" stroke="#1B1A2F" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M140 120 L149 130 L140 131 Z" fill="#F6A723" opacity="0.55" />

      {/* Oversized marigold ear cups */}
      <g transform="translate(68, 118)">
        <rect x="-12" y="-22" width="24" height="44" rx="12" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3.2" />
        <rect x="-6" y="-15" width="12" height="30" rx="6" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="1.8" />
        <circle cx="0" cy="0" r="3" fill="#1E2A78" />
      </g>
      <g transform="translate(212, 118)">
        <rect x="-12" y="-22" width="24" height="44" rx="12" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3.2" />
        <rect x="-6" y="-15" width="12" height="30" rx="6" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="1.8" />
        <circle cx="0" cy="0" r="3" fill="#1E2A78" />
      </g>

      {/* Tiny curved boom mic sweeping toward the beak */}
      <path d="M206 136 Q192 154 156 144" fill="none" stroke="#1B1A2F" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M206 136 Q192 154 156 144" fill="none" stroke="#FBF1DE" strokeWidth="1.6" strokeLinecap="round" />
      <ellipse cx="154" cy="143" rx="6" ry="4.5" transform="rotate(-14 154 143)" fill="#C7361C" stroke="#1B1A2F" strokeWidth="2.2" />

      {/* Perched feet */}
      <g fill="#E4472B" stroke="#1B1A2F" strokeWidth="2.4" strokeLinejoin="round">
        <path d="M114 218 Q112 228 117 228 Q121 228 121 219 Z" />
        <path d="M123 218 Q122 229 127 229 Q131 229 130 218 Z" />
        <path d="M150 218 Q149 229 154 229 Q158 229 157 218 Z" />
        <path d="M159 218 Q159 228 164 228 Q168 228 166 218 Z" />
      </g>
    </svg>
  );
}
