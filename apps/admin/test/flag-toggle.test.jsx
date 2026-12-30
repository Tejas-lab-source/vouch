// @ts-check
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FlagToggle } from '../src/features/flag-toggle/FlagToggle.jsx';

const client = /** @type {any} */ ({});

describe('flag toggle (Phase 32)', () => {
  it('warns when the face sign-up flag has rules, because a rule turns it off for everyone', () => {
    render(
      <FlagToggle
        client={client}
        flag={{
          key: 'auth.face_signup.v1',
          enabled: false,
          rules: [{ type: 'percent', percent: 10 }],
        }}
        onDone={() => {}}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/1 rule/);
    expect(alert.textContent).toMatch(/turn it on with no rules/);
  });

  it('shows no warning for the face sign-up flag without rules, or for other flags with rules', () => {
    const { unmount } = render(
      <FlagToggle
        client={client}
        flag={{ key: 'auth.face_signup.v1', enabled: false, rules: [] }}
        onDone={() => {}}
      />,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    unmount();
    render(
      <FlagToggle
        client={client}
        flag={{ key: 'radar.v1', enabled: true, rules: [{ type: 'percent', percent: 10 }] }}
        onDone={() => {}}
      />,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
