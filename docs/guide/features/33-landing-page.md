# Feature 33 · Landing page

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

The landing page is the public front page of Vouch. It explains what the app is, shows the
safety promises, answers common questions, says how to delete an account, and links to the web
app. It is one static HTML page with no JavaScript at all.

## 2. Status and flag

**Status: Working.** No flag. It is built by `scripts/landing-build.js` and deployed to Cloudflare
Pages by `scripts/deploy-pages.sh`, but only when `PAGES_PROJECT_LANDING`, `SITE_URL` and
`WEB_URL` are set. I cannot see whether it is deployed in production (Not confirmed).

## 3. What the user sees

1. A hero ("Your campus is full of people …") and an "Open Vouch" button.
2. Sections: "More than swiping…", "Made for campus life", "Up and running in two minutes",
   "Built so you can relax and be yourself", "Questions, answered".
3. A "Delete your account" section: open Settings in the web app, or email the grievance address
   from your college email.
4. A footer with links to sign in and to the privacy notice.
5. Every "Open Vouch" button goes to `{WEB_URL}/sign-in` ([feature 01](01-sign-up-college-email.md)).

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant Dev as Deploy script
  participant B as landing-build.js
  participant T as ui-tokens and i18n operator
  participant CF as Cloudflare Pages
  participant V as Visitor
  Dev->>B: SITE_URL, WEB_URL
  B->>T: cssVariables, wordmark, grievance email
  B->>B: renderLanding fills every placeholder
  B->>Dev: dist with index.html, fonts, art, robots.txt, sitemap.xml
  Dev->>CF: pages-headers.js landing, then upload
  V->>CF: GET /
  CF-->>V: static HTML (no scripts)
  V->>V: click Open Vouch → WEB_URL/sign-in
```

## 5. Full code flow

1. **Source:** `apps/landing/index.html` holds the page, with placeholders like `{{SITE_URL}}`,
   `{{WEB_URL}}`, `{{WORDMARK}}`, `{{TOKENS_CSS}}` and `{{GRIEVANCE_EMAIL}}`. The pictures are in
   `apps/landing/art` (WebP).
2. **Build:** `scripts/landing-build.js` → `buildLanding(dist, values)`:
   - Reads the HTML and calls `renderLanding`. It replaces each `{{NAME}}` and **throws**
     "`NAME` is required" if any value is missing, so a page with a placeholder is never
     shipped. URL values are reduced to their origin (for example `https://app.example.app`).
   - `TOKENS_CSS` comes from `cssVariables` (`packages/ui-tokens/src/index.js`) plus the
     `fontFaces`. `WORDMARK` comes from `wordmarkSvg`. The grievance email comes from
     `OPERATOR` in `packages/i18n/src/operator.js`.
   - Copies the self-hosted fonts (EB Garamond and Inter) and the art next to the page, so no
     request leaves the site.
   - `crawlerFiles` writes `robots.txt` and `sitemap.xml`.
3. **Headers:** `scripts/pages-headers.js` with `--app landing` → `landingHeaders`, a strict
   **Content Security Policy** for a page with an inline stylesheet and no scripts.
4. **Deploy:** `scripts/deploy-pages.sh` runs the two steps above and `deploy_app landing`
   (Cloudflare Pages project from `apps/landing/wrangler.toml`, output `./dist`).
5. **Visit:** the browser gets plain HTML. There are no API calls, no cookies and no tracking.

## 6. Data flow with fake examples

```bash
SITE_URL=https://vouch.example WEB_URL=https://app.vouch.example node scripts/landing-build.js
```

Before: `<a href="{{WEB_URL}}/sign-in">`. After: `<a href="https://app.vouch.example/sign-in">`.
Without `WEB_URL`: the build fails with `WEB_URL is required`.

## 7. Tables and Redis keys

None.

## 8. External services

Cloudflare Pages (hosting only). Fonts and images are served from the same site.

## 9. Security checks and limits

- No JavaScript, so there is very little to attack.
- A strict Content Security Policy from `landingHeaders`.
- The build refuses to leave any placeholder, and a test checks public files for placeholders.
- No third-party requests: fonts and images are self-hosted.

## 10. What can go wrong

| Problem                          | What happens                                       |
| -------------------------------- | -------------------------------------------------- |
| A value is not set at build time | The build stops: "`NAME` is required"              |
| `PAGES_PROJECT_LANDING` not set  | The deploy script skips the landing page           |
| Web app is down                  | "Open Vouch" leads to an error page in the web app |

## 11. Tests that cover it

- `apps/api/test/platform/public-placeholders.test.js` (no placeholder is left in public files).
- `apps/api/test/platform/pages-headers.test.js` (the landing headers).
- `apps/api/test/platform/deploy-preflight.test.js`.
- `apps/web/e2e-design/design.spec.js` and `apps/web/e2e-design/tour.spec.js` (screenshots).

## 12. Summary

1. One static HTML page explains Vouch and links to sign-in.
2. `landing-build.js` fills in URLs, brand colours and the grievance email.
3. A missing value stops the build, so no placeholder is shipped.
4. It has no scripts, a strict security policy and no third-party requests.
5. It is deployed to Cloudflare Pages only when its settings are present.
