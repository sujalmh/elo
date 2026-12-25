import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ReactNode,
} from 'react';
import Link from 'next/link';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ink' | 'underline';
export type ButtonSize = 'md' | 'lg';

function buttonClasses(
  variant: ButtonVariant,
  size: ButtonSize,
  full: boolean,
  className?: string,
): string {
  return [
    styles.button,
    styles[variant],
    styles[size],
    full ? styles.full : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
}

/**
 * Hand-painted button. Primary = marigold fill, ink border, hard offset ink
 * shadow. One primary filled button per view. Defaults to type="button".
 */
export function Button({
  variant = 'primary',
  size = 'md',
  full = false,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={buttonClasses(variant, size, full, className)} {...rest}>
      {children}
    </button>
  );
}

export interface ButtonLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'type'> {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  full?: boolean;
  children: ReactNode;
}

/** Same visual language as Button, rendered as a next/link anchor. */
export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  full = false,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link href={href} className={buttonClasses(variant, size, full, className)} {...rest}>
      {children}
    </Link>
  );
}
