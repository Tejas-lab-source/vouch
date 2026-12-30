// @ts-check
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../src/en.js';
import { hi } from '../src/hi.js';

const root = new URL('../../../', import.meta.url);
const read = (/** @type {string} */ path) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed repository paths
  readFileSync(new URL(path, root), 'utf8');

/**
 * Phase 32 (ADR 0145, docs/legal/verified-students-claims.md): public wording is true both
 * before and after face sign-up is on, and never says a face check proves someone is a student.
 */
describe('public claims (Phase 32)', () => {
  const pages = {
    landing: read('apps/landing/index.html'),
    web: read('apps/web/index.html'),
  };
  const english = { tagline: en['app.tagline'], audience: en['brand.audience'], ...pages };

  it('no text says every member is a verified student', () => {
    for (const [where, text] of Object.entries(english)) {
      expect(text, where).not.toMatch(/(only|dating) for verified (college )?students/i);
      expect(text, where).not.toMatch(/Only verified students/);
      expect(text, where).not.toMatch(/Real students only/);
      expect(text, where).not.toMatch(/Every account is verified with a college email/);
      expect(text, where).not.toMatch(/with verified students from your campus/);
    }
  });

  it('never says a face check proves student status', () => {
    for (const [where, text] of Object.entries(english))
      expect(text, where).not.toMatch(
        /face (check|verified)[^.]{0,40}(proves|confirms|shows)[^.]{0,20}(a )?student/i,
      );
    expect(pages.landing).toMatch(/does not confirm their college/);
  });

  it('never says we checked or confirmed that someone is an adult (age is only estimated)', () => {
    const everything = { ...pages, ...Object.fromEntries(Object.entries(en)) };
    for (const [where, text] of Object.entries(everything))
      expect(String(text), where).not.toMatch(
        /(checked|confirm\w*|verif\w*|proves?)[^.]{0,30}(an adult|real adult|over 18|18 or (over|older))/i,
      );
  });

  it('names what was checked, and has Hindi drafts for the app texts', () => {
    expect(en['app.tagline']).toMatch(/college email, student ID or a live face check/);
    expect(hi['app.tagline']).toBeTruthy();
    expect(hi['brand.audience']).toBeTruthy();
    expect(pages.landing).toMatch(/Where it is offered/);
  });
});
