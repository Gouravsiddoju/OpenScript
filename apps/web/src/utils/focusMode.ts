/**
 * Helpers for Issue #74: True Distraction-Free Fullscreen Writing Mode.
 */

const NON_DESK_SELECTOR =
  '.screenplay-page, .screenplay-title-page, [data-floating-ui], button, a, input, textarea, select, [role="dialog"], [role="menu"]';

/**
 * Returns true only when the user double-clicks / double-taps the calm desk backdrop
 * outside the screenplay paper, title page, floating controls, or interactive elements.
 */
export function shouldToggleFocusModeOnDoubleClick(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') {
    return false;
  }
  return !(target as Element).closest(NON_DESK_SELECTOR);
}

export interface FocusModeEscapeParams {
  focusMode: boolean;
  hasBlockingOverlay: boolean;
}

/**
 * Returns true when pressing Escape should cleanly exit Focus Mode
 * (i.e. Focus Mode is active and no modal, dialog, or autocomplete popup is handling Escape).
 */
export function shouldExitFocusModeOnEscape(params: FocusModeEscapeParams): boolean {
  return params.focusMode && !params.hasBlockingOverlay;
}
