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
        ? 'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-mono text-gray-200 hover:bg-[#21242d] transition-colors'
        : 'col-span-2 min-h-[44px] w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#14161f] border border-[#262b3a] text-xs font-mono text-gray-200'}
    >
      <span className="flex items-center gap-2">
        {visible ? <Eye className="w-3.5 h-3.5 text-amber-400" /> : <EyeOff className="w-3.5 h-3.5 text-gray-400" />}
        <span>Show Revision Marks</span>
      </span>
      <span className={visible ? 'text-amber-300' : 'text-gray-400'}>{visible ? 'On' : 'Off'}</span>
    </button>
  );
}
