import React, { useRef, useState, useCallback } from 'react';

export const DEFAULT_SWIPE_DISMISS_THRESHOLD_PX = 85;

/**
 * Determines whether a vertical touch drag on a mobile bottom sheet should trigger dismissal.
 */
export function shouldDismissBottomSheetSwipe(
  deltaY: number,
  scrollTop = 0,
  threshold = DEFAULT_SWIPE_DISMISS_THRESHOLD_PX
): boolean {
  if (scrollTop > 2) return false;
  return deltaY >= threshold;
}

export interface UseBottomSheetSwipeOptions {
  enabled?: boolean;
  onClose?: () => void;
  threshold?: number;
}

/**
 * Provides touch-drag offset tracking and swipe-down-to-dismiss handlers for mobile bottom sheets.
 */
export function useBottomSheetSwipe({
  enabled = true,
  onClose,
  threshold = DEFAULT_SWIPE_DISMISS_THRESHOLD_PX,
}: UseBottomSheetSwipeOptions) {
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const beginDrag = useCallback(
    (clientY: number, forceFromHandle = false) => {
      if (!enabled) return;
      if (typeof window !== 'undefined' && window.innerWidth >= 640) return;
      const scrollTop = sheetRef.current?.scrollTop ?? 0;
      if (!forceFromHandle && scrollTop > 2) return;
      startYRef.current = clientY;
      setIsDragging(true);
    },
    [enabled]
  );

  const moveDrag = useCallback(
    (clientY: number) => {
      if (startYRef.current === null) return;
      const delta = clientY - startYRef.current;
      if (delta > 0) {
        setDragOffsetY(delta);
      } else {
        setDragOffsetY(0);
      }
    },
    []
  );

  const endDrag = useCallback(() => {
    if (startYRef.current === null) return;
    const scrollTop = sheetRef.current?.scrollTop ?? 0;
    const shouldDismiss = shouldDismissBottomSheetSwipe(dragOffsetY, scrollTop, threshold);
    startYRef.current = null;
    setIsDragging(false);
    setDragOffsetY(0);
    if (shouldDismiss && onClose) {
      onClose();
    }
  }, [dragOffsetY, onClose, threshold]);

  const handleFocusCapture = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        setTimeout(() => {
          try {
            target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          } catch {}
        }, 150);
      }
    }
  }, []);

  return {
    sheetRef,
    dragOffsetY,
    isDragging,
    handleTouchHandlers: {
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches[0]) {
          e.stopPropagation();
          beginDrag(e.touches[0].clientY, true);
        }
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (e.touches[0]) moveDrag(e.touches[0].clientY);
      },
      onTouchEnd: () => endDrag(),
      onTouchCancel: () => endDrag(),
    },
    sheetTouchHandlers: {
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches[0]) beginDrag(e.touches[0].clientY, false);
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (e.touches[0]) moveDrag(e.touches[0].clientY);
      },
      onTouchEnd: () => endDrag(),
      onTouchCancel: () => endDrag(),
      onFocusCapture: handleFocusCapture,
    },
    sheetStyle: dragOffsetY > 0
      ? {
          transform: `translateY(${dragOffsetY}px)`,
          transition: isDragging ? 'none' : 'transform 0.2s ease-out',
        }
      : {
          transition: isDragging ? 'none' : 'transform 0.2s ease-out',
        },
  };
}

interface MobileSheetHandleProps {
  touchHandlers?: {
    onTouchStart: (e: React.TouchEvent) => void;
    onTouchMove: (e: React.TouchEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
}

/**
 * Touch-friendly mobile drag pill indicator shown strictly below `sm` (640px).
 */
export const MobileSheetHandle: React.FC<MobileSheetHandleProps> = ({ touchHandlers }) => (
  <div
    data-testid="bottom-sheet-handle"
    className="sm:hidden w-full flex items-center justify-center min-h-[32px] pt-1 shrink-0 cursor-grab active:cursor-grabbing touch-none"
    aria-hidden="true"
    {...(touchHandlers || {})}
  >
    <div className="w-12 h-1.5 bg-gray-600 rounded-full mx-auto my-2.5" />
  </div>
);

interface BottomSheetModalProps {
  onClose?: () => void;
  dismissible?: boolean;
  backdropClassName?: string;
  sheetClassName?: string;
  children: React.ReactNode;
}

/**
 * Shared responsive modal shell: renders as a slide-up bottom sheet on mobile (< 640px)
 * with swipe-down dismissal and keyboard focus scrolling, and centered dialog on `sm+`.
 */
export const BottomSheetModal: React.FC<BottomSheetModalProps> = ({
  onClose,
  dismissible = true,
  backdropClassName = 'bg-black/45 dark:bg-black/75 backdrop-blur-sm',
  sheetClassName = 'max-w-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-high',
  children,
}) => {
  const { sheetRef, handleTouchHandlers, sheetTouchHandlers, sheetStyle } = useBottomSheetSwipe({
    enabled: dismissible,
    onClose,
  });

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn ${backdropClassName}`}
      onClick={dismissible ? onClose : undefined}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        data-testid="responsive-bottom-sheet"
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        {...sheetTouchHandlers}
        className={`fixed inset-x-0 bottom-0 sm:relative sm:inset-auto sm:bottom-auto w-full rounded-t-3xl sm:rounded-2xl border-t sm:border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface max-h-[90vh] overflow-y-auto studio-dialog-shadow flex flex-col pb-[env(safe-area-inset-bottom,0px)] ${sheetClassName}`}
      >
        <MobileSheetHandle touchHandlers={dismissible ? handleTouchHandlers : undefined} />
        {children}
      </div>
    </div>
  );
};
