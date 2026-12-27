/** Source rect of the hero Ollie assistant pill for the pill → Talk to Ollie sheet morph. */
export interface OllieMorphRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

let origin: OllieMorphRect | null = null;

export function rememberOllieOrigin(rect: OllieMorphRect): void {
  if (rect.width > 0 && rect.height > 0) origin = rect;
}

export function peekOllieOrigin(): OllieMorphRect | null {
  return origin;
}

export function clearOllieOrigin(): void {
  origin = null;
}
