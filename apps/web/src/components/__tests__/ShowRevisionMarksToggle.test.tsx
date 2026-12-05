import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ShowRevisionMarksToggle } from '../ShowRevisionMarksToggle';

describe('Show Revision Marks toggle', () => {
  it('switches the requested visibility when activated', () => {
    const onChange = vi.fn();
    const visibleToggle = ShowRevisionMarksToggle({ visible: true, onChange });
    const hiddenToggle = ShowRevisionMarksToggle({ visible: false, onChange });

    visibleToggle.props.onClick();
    hiddenToggle.props.onClick();

    expect(onChange).toHaveBeenNthCalledWith(1, false);
    expect(onChange).toHaveBeenNthCalledWith(2, true);
  });

  it('exposes an accessible switch and its current ON or OFF state', () => {
    const onChange = vi.fn();
    const visibleMarkup = renderToStaticMarkup(
      <ShowRevisionMarksToggle visible onChange={onChange} />,
    );
    const hiddenMarkup = renderToStaticMarkup(
      <ShowRevisionMarksToggle visible={false} onChange={onChange} />,
    );

    expect(visibleMarkup).toContain('role="switch"');
    expect(visibleMarkup).toContain('aria-label="Show Revision Marks"');
    expect(visibleMarkup).toContain('aria-checked="true"');
    expect(visibleMarkup).toContain('>On</span>');
    expect(hiddenMarkup).toContain('aria-checked="false"');
    expect(hiddenMarkup).toContain('>Off</span>');
  });

  it('uses a menu checkbox role when placed in the revision draft menu', () => {
    const markup = renderToStaticMarkup(
      <ShowRevisionMarksToggle visible onChange={() => {}} menuItem />,
    );

    expect(markup).toContain('role="menuitemcheckbox"');
    expect(markup).toContain('aria-checked="true"');
  });
});
