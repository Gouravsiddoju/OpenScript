import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UpgradeModal } from '../UpgradeModal';

function renderUpgrade(props: Parameters<typeof UpgradeModal>[0]) {
  return renderToStaticMarkup(<UpgradeModal {...props} />);
}

describe('UpgradeModal - content', () => {
  it('renders project upgrade content for free users', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'project',
      currentPlan: 'free',
    });
    expect(markup).toContain('Upgrade to Unlock');
    expect(markup).toContain('More Screenplays');
    expect(markup).toContain('Pro Writer');
    expect(markup).toContain('Upgrade to Pro Writer');
    expect(markup).toContain('more than 3 screenplays');
  });

  it('renders PDF upgrade content for free users', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'pdf',
      currentPlan: 'free',
    });
    expect(markup).toContain('Clean PDF Export');
    expect(markup).toContain('Pro Writer');
    expect(markup).toContain('Clean PDF export is a Pro Writer feature');
  });

  it('renders co-writer upgrade content recommending Co-Write Room', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'cowriter',
      currentPlan: 'free',
    });
    expect(markup).toContain('Co-Writer Invites');
    expect(markup).toContain('Co-Write Room');
    expect(markup).toContain('Upgrade to Co-Write Room');
  });

  it('renders AI upgrade content', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'ai',
      currentPlan: 'free',
    });
    expect(markup).toContain('Higher AI Quota');
    expect(markup).toContain('higher monthly AI credit allowance');
  });

  it('renders checkpoint upgrade content', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'checkpoint',
      currentPlan: 'free',
    });
    expect(markup).toContain('Draft Checkpoints');
    expect(markup).toContain('Draft Checkpoints are a Pro Writer feature');
  });
});

describe('UpgradeModal - dismissal controls', () => {
  it('renders a close (X) button', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'project',
      currentPlan: 'free',
    });
    expect(markup).toContain('title="Close"');
  });

  it('renders a dismiss option (Maybe later / Got it)', () => {
    const freeMarkup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'project',
      currentPlan: 'free',
    });
    expect(freeMarkup).toContain('Maybe later');

    const studioMarkup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'cowriter',
      currentPlan: 'studio',
    });
    expect(studioMarkup).toContain('Got it');
  });

  it('renders an upgrade call-to-action button when not eligible', () => {
    const markup = renderUpgrade({
      isOpen: true,
      onClose: () => {},
      feature: 'project',
      currentPlan: 'free',
    });
    expect(markup).toContain('Upgrade to Pro Writer');
  });

  it('returns null when closed', () => {
    const markup = renderUpgrade({
      isOpen: false,
      onClose: () => {},
      feature: 'project',
      currentPlan: 'free',
    });
    expect(markup).toBe('');
  });
});
