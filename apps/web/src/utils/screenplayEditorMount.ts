export interface ScreenplayEditorMountState {
  isScreenplayMode: boolean;
  isAuthenticated: boolean;
  hasDocumentId: boolean;
  hasYdoc: boolean;
  hasCollabProvider: boolean;
  collabEnabled?: boolean;
}

/** Avoid mounting a temporary standalone editor while an authenticated Yjs room initializes. */
export function shouldMountScreenplayEditor(state: ScreenplayEditorMountState): boolean {
  if (!state.isScreenplayMode) return false;
  if (!state.isAuthenticated) return true;
  if (!state.hasDocumentId) return false;
  if (state.collabEnabled === false) return true;
  return state.hasYdoc && state.hasCollabProvider;
}
