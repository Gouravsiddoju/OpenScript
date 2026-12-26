import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { fitZoom, LETTER_HEIGHT, LETTER_WIDTH, MAX_ZOOM, MIN_ZOOM, nextZoom, readPaperZoom, ZOOM_KEY, type PaperZoom } from '../utils/paperZoom';

interface Props {
  paper: RefObject<HTMLDivElement | null>;
  host: HTMLDivElement | null;
  toolbarVisible: boolean;
  focusMode: boolean;
  mobile: boolean;
}

export function PaperZoomControls({ paper, host, toolbarVisible, focusMode, mobile }: Props) {
  const [mode, setMode] = useState<PaperZoom>(() => {
    try { return readPaperZoom(window.localStorage); } catch { return 100; }
  });
  const [percent, setPercent] = useState(100);
  const applied = useRef(1);

  useLayoutEffect(() => {
    const body = paper.current;
    const stack = body?.parentElement;
    const desk = stack?.parentElement;
    if (!body || !stack || !desk) return;
    const toolbar = stack.querySelector<HTMLElement>('[data-tour="format-bar"]');
    function measure() {
      if (!body || !stack || !desk) return;
      const css = getComputedStyle(desk);
      const width = desk.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const deskRect = desk.getBoundingClientRect();
      const top = deskRect.top + parseFloat(css.paddingTop);
      const bottom = deskRect.top + desk.clientHeight - parseFloat(css.paddingBottom);
      const bar = toolbarVisible && !focusMode ? toolbar?.getBoundingClientRect() : null;
      const inset = bar && !mobile ? Math.max(0, bar.bottom + 6 - top) : 0;
      const end = bar && mobile ? Math.min(bottom, bar.top - 6) : bottom;
      // Mobile already has responsive paper typography and a fluid page width.
      // Freeze its unzoomed width so scaling never rewraps the text.
      const isNarrowViewport = matchMedia('(max-width: 768px)').matches;
      const paperWidth = isNarrowViewport ? Math.max(1, width) : LETTER_WIDTH;
      const value = mode === 'fit' ? fitZoom(width, end - top - inset, paperWidth) : mode;
      const scale = isNarrowViewport && mode === 100 ? 1 : value / 100;
      const pages = Array.from(stack.querySelectorAll<HTMLElement>(':scope > .screenplay-page'));
      const anchor = pages.find(page => page.getBoundingClientRect().bottom > top + inset) ?? body;
      const offset = Math.max(0, (top + inset - anchor.getBoundingClientRect().top) / applied.current);
      const changed = scale !== applied.current || stack.dataset.paperFit !== String(mode === 'fit');
      stack.style.setProperty('--paper-scale', String(scale));
      if (isNarrowViewport && mode === 100) {
        stack.style.removeProperty('--paper-width');
      } else {
        stack.style.setProperty('--paper-width', paperWidth + 'px');
      }
      stack.style.setProperty('--paper-top', inset + 'px');
      stack.dataset.paperFit = String(mode === 'fit');
      if (changed && desk.scrollTop > 0) {
        const target = mode === 'fit' ? Math.floor(offset / LETTER_HEIGHT) * LETTER_HEIGHT : offset;
        desk.scrollTop += anchor.getBoundingClientRect().top + target * scale - top - inset;
      }
      applied.current = scale;
      setPercent(value);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(desk);
    if (toolbar) observer.observe(toolbar);
    return () => observer.disconnect();
  }, [paper, mode, focusMode, mobile, toolbarVisible]);

  function choose(value: PaperZoom) {
    setMode(value);
    try { localStorage.setItem(ZOOM_KEY, String(value)); } catch { /* Session-only preference. */ }
  }
  if (!host) return null;
  return createPortal(
    <div className="paper-zoom-controls" role="group" aria-label="Screenplay zoom">
      <button type="button" aria-label="Zoom out" title="Zoom out" disabled={percent <= MIN_ZOOM} onClick={() => choose(nextZoom(percent, -1))}><Minus size={13} /></button>
      <button type="button" aria-label={`Reset zoom to 100%, current zoom ${percent}%`} title="Reset zoom to 100%" onClick={() => choose(100)}>{percent}%</button>
      <button type="button" aria-label="Zoom in" title="Zoom in" disabled={percent >= MAX_ZOOM} onClick={() => choose(nextZoom(percent, 1))}><Plus size={13} /></button>
      <button type="button" title="Fit the current page in the editor" aria-pressed={mode === 'fit'} onClick={() => choose('fit')}>Fit Page</button>
    </div>, host);
}
