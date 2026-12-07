export const REVISION_MARKS_VISIBILITY_KEY = 'openscript_show_revision_marks';

export function readRevisionMarksVisibility(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(REVISION_MARKS_VISIBILITY_KEY) !== 'false';
  } catch (error) {
    console.warn('Unable to read the revision marks visibility preference.', error);
    return true;
  }
}

export function writeRevisionMarksVisibility(
  storage: Pick<Storage, 'setItem'>,
  visible: boolean,
): boolean {
  try {
    storage.setItem(REVISION_MARKS_VISIBILITY_KEY, String(visible));
    return true;
  } catch (error) {
    console.warn('Unable to save the revision marks visibility preference.', error);
    return false;
  }
}
