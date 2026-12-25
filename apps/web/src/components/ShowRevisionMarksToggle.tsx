import { Eye, EyeOff } from 'lucide-react';

interface ShowRevisionMarksToggleProps {
  visible: boolean;
  onChange: (visible: boolean) => void;
  menuItem?: boolean;
}

export function ShowRevisionMarksToggle({
  visible,
  onChange,
  menuItem = false,
}: ShowRevisionMarksToggleProps) {
  return (
    <button
      type="button"
      role={menuItem ? 'menuitemcheckbox' : 'switch'}
      aria-label="Show Revision Marks"
      aria-checked={visible}
      data-testid="show-revision-marks-toggle"
      onClick={() => onChange(!visible)}
      className={menuItem
        ? 'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition-colors'
        : 'col-span-2 min-h-[44px] w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface'}
    >
      <span className="flex items-center gap-2">
        {visible ? (
          <Eye className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
        ) : (
          <EyeOff className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant" />
        )}
        <span>Show Revision Marks</span>
      </span>
      <span
        className={
          visible
            ? 'text-light-primary dark:text-dark-primary font-semibold'
            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
        }
      >
        {visible ? 'On' : 'Off'}
      </span>
    </button>
  );
}
