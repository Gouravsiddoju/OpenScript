import { useEffect, useRef, RefObject } from 'react';

/**
 * Pure predicate returning true when an event target lies outside all protected menu container elements.
 */
export function shouldDismissOnTarget(
  target: EventTarget | null,
  containers: Array<Pick<Node, 'contains'> | null | undefined>
): boolean {
  if (!target) return false;
  return !containers.some((container) => Boolean(container && container.contains(target as Node)));
}

/**
 * Dismisses an open popover, dropdown, or drawer when the user clicks/taps outside
 * its container refs or presses the Escape key.
 */
export function useDismissibleMenu(
  isOpen: boolean,
  onDismiss: () => void,
  refs: Array<RefObject<HTMLElement | null>>
): void {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const refsRef = useRef(refs);
  refsRef.current = refs;

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const containers = refsRef.current.map((ref) => ref.current);
      if (shouldDismissOnTarget(event.target, containers)) {
        onDismissRef.current();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismissRef.current();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);
}
