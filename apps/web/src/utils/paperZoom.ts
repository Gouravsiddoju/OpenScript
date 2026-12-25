export const ZOOM_KEY = 'openscript_paper_zoom';
export const MIN_ZOOM = 25;
export const MAX_ZOOM = 200;
export type PaperZoom = number | 'fit';

export function readPaperZoom(storage: Pick<Storage, 'getItem'>): PaperZoom {
  try {
    const saved = storage.getItem(ZOOM_KEY);
    if (saved === 'fit') return saved;
    const value = Number(saved);
    if (Number.isInteger(value) && value >= MIN_ZOOM && value <= MAX_ZOOM) return value;
  } catch { /* Storage may be disabled. */ }
  return 100;
}

export function nextZoom(percent: number, direction: -1 | 1) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(percent) + direction * 10));
}

// CSS defines an inch as 96px. Keep the calculation independent of devicePixelRatio.
export const LETTER_HEIGHT = 11 * 96;
export const LETTER_WIDTH = 8.5 * 96;
export function fitZoom(width: number, height: number, paperWidth: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM,
    Math.floor(100 * Math.min(width / paperWidth, height / LETTER_HEIGHT))));
}
