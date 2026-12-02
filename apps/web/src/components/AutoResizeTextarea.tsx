import React, { useLayoutEffect, useRef } from 'react';

export interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
}

/**
 * Shared auto-expanding textarea that grows vertically with its content
 * so writers never hit nested inner scrollbars when drafting multi-line notes.
 */
export const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({
  value,
  className = '',
  rows = 2,
  ...props
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const adjustHeight = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${el.scrollHeight}px`;
    }
  };

  useLayoutEffect(() => {
    adjustHeight();
  }, [value, rows]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    window.addEventListener('resize', adjustHeight);
    return () => window.removeEventListener('resize', adjustHeight);
  }, []);

  return (
    <textarea
      ref={ref}
      value={value}
      rows={rows}
      {...props}
      className={`overflow-hidden resize-none break-words ${className}`}
    />
  );
};
