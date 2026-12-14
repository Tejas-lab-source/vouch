// @ts-check
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FieldValue } from '../src/entities/field/FieldValue.jsx';

/**
 * Phase 26 follow-up: the clubs panel shows each club's logo, or its generated placeholder
 * (initials on the category colour). Staff never upload a logo; the claimer does.
 */
describe('admin club logo column', () => {
  it('shows the placeholder for a club without a logo', () => {
    render(
      <FieldValue
        value={null}
        kind="clubLogo"
        label="Logo"
        row={{ name: 'Robotics Club', category: 'tech' }}
      />,
    );
    const logo = screen.getByRole('img', { name: 'Logo: RC' });
    expect(logo.textContent).toBe('RC');
    expect(logo.style.background).toBe('var(--color-celebrate-from)');
    expect(logo.style.color).toBe('var(--color-on-primary)');
  });

  it('colours by category, legacy categories included', () => {
    render(
      <FieldValue
        value={null}
        kind="clubLogo"
        label="Logo"
        row={{ name: 'Dramatics', category: 'drama' }}
      />,
    );
    expect(screen.getByRole('img', { name: 'Logo: DR' }).style.background).toBe(
      'var(--color-primary)',
    );
  });

  it('shows the real logo when the club has one', () => {
    render(
      <FieldValue
        value={{ w400: 'https://cdn.example/clubs/k/l_400.webp', w1080: 'x' }}
        kind="clubLogo"
        label="Logo"
        row={{ name: 'Robotics Club', category: 'tech' }}
      />,
    );
    const img = screen.getByRole('img', { name: 'Logo' });
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toBe('https://cdn.example/clubs/k/l_400.webp');
  });
});
