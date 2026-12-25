export interface ImportedProjectActivationSteps {
  isAuthenticated: boolean;
  registerProject: () => Promise<void>;
  saveInitialDocument: () => Promise<void>;
  activate: () => void;
}

/**
 * Create the backend project and its canonical document before opening the
 * collaboration room, so Hocuspocus cannot persist an unowned blank document.
 */
export async function persistImportedProjectBeforeActivation(
  steps: ImportedProjectActivationSteps
): Promise<void> {
  if (steps.isAuthenticated) {
    await steps.registerProject();
    await steps.saveInitialDocument();
  }
  steps.activate();
}
