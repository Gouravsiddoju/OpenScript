import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EarlyAccessScreen } from '../EarlyAccessScreen';

describe('EarlyAccessScreen (Coming Soon + Request Beta Access + Google SSO)', () => {
  it('renders manual Request Beta Access form, Google SSO button, and Early Access Sign In link', () => {
    const markup = renderToStaticMarkup(
      <EarlyAccessScreen
        enableGoogleOauth={true}
        onAuthSuccess={vi.fn()}
        onOpenSignIn={vi.fn()}
      />
    );

    expect(markup).toContain('OpenScript is Coming Soon');
    expect(markup).toContain('Request Beta Access');
    expect(markup).toContain('data-testid="early-access-google-sso"');
    expect(markup).toContain('Continue with Google');
    expect(markup).toContain('Early Access Sign In');
  });

  it('hides Google SSO button when enableGoogleOauth is false', () => {
    const markup = renderToStaticMarkup(
      <EarlyAccessScreen
        enableGoogleOauth={false}
        onAuthSuccess={vi.fn()}
        onOpenSignIn={vi.fn()}
      />
    );

    expect(markup).toContain('Request Beta Access');
    expect(markup).not.toContain('data-testid="early-access-google-sso"');
  });
});
