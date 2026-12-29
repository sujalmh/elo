import styles from './PracticeArch.module.css';

export interface PracticeArchProps {
  name: string;
  skill: string | null;
  /** Optional real practice photo URL. Falls back to the painted still life. */
  photoUrl?: string | null;
  className?: string;
  showPhotoNote?: boolean;
}

const PLACEHOLDER_SRC = '/art/practice-placeholder.jpg';
const PLACEHOLDER_WIDTH = 850;
const PLACEHOLDER_HEIGHT = 825;

/**
 * Arch-framed practice photo slot. Until the user uploads a real photo it
 * shows the painted still life placeholder (`/art/practice-placeholder.jpg`)
 * inside the same frame — never an AI-generated face.
 */
export function PracticeArch({
  name,
  skill,
  photoUrl,
  className,
  showPhotoNote = true,
}: PracticeArchProps) {
  const hasRealPhoto = typeof photoUrl === 'string' && photoUrl.trim() !== '';
  const src = hasRealPhoto ? photoUrl!.trim() : PLACEHOLDER_SRC;
  const alt = hasRealPhoto
    ? `${name}'s practice photo`
    : 'Painted practice still life: acoustic guitar, open notebook and chai by a starry window';
  const classes = [styles.arch, className].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <div className={styles.frame}>
        <div className={styles.inner}>
          {hasRealPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={styles.basePhoto}
              src={PLACEHOLDER_SRC}
              alt=""
              aria-hidden="true"
              width={PLACEHOLDER_WIDTH}
              height={PLACEHOLDER_HEIGHT}
            />
          ) : null}
          {/* Local painted asset served from /public/art; plain img keeps it host-agnostic. */}
          <img
            className={styles.photo}
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            {...(hasRealPhoto ? {} : { width: PLACEHOLDER_WIDTH, height: PLACEHOLDER_HEIGHT })}
          />
          {showPhotoNote ? <span className={styles.note}>Practice photo</span> : null}
          <div className={styles.banner}>
            <span className={styles.name}>{name}</span>
            {skill ? <span className={styles.skill}>{skill}</span> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
