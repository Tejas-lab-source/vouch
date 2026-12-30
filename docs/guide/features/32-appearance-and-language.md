# Feature 32 · Appearance (theme) and language

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

The user can choose how the app looks: **System**, **Light** or **Dark**. The choice is saved
only on their device, and nothing is sent to the server. All app text comes from one shared
**translation catalog** (a list of keys and their English or Hindi text), so every screen uses
the same words.

## 2. Status and flag

**Status: Working** for themes. Language is **Partly built**: the whole app is in English. Hindi
can be chosen only on the victim help page ([feature 31](31-safety-help-and-notices.md)). There is
no app-wide language setting in the code. No flag.

## 3. What the user sees

1. In **Settings → Appearance** there are three choices: System, Light, Dark.
2. Choosing Dark changes the colours at once. On the web there is no white flash on the next
   visit, because a small script applies the theme before the page appears.
3. "System" follows the phone or computer setting. For example, the app turns dark at night if
   the phone does.
4. On the help page there is a "हिन्दी / English" switch.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant S as AppearanceSetting
  participant L as theme.js
  participant B as Browser storage
  participant H as html element
  U->>S: choose Dark
  S->>L: setThemePreference('dark')
  L->>B: localStorage vouch.theme = dark
  L->>H: data-theme = dark
  H-->>U: dark colours (CSS variables)
  Note over B,H: Next visit, theme-init.js reads vouch.theme before the first paint
```

## 5. Full code flow

**Web theme:**

1. `apps/web/src/pages/settings/SettingsPage.jsx` shows `AppearanceSetting`
   (`apps/web/src/features/appearance/AppearanceSetting.jsx`) with the options from
   `THEME_PREFERENCES`.
2. A choice calls `setThemePreference` (`apps/web/src/shared/lib/theme.js`). It saves the value
   under `THEME_KEY` (`vouch.theme`) in `localStorage` (the browser's small key-value store), or
   removes it for "system". It then sets `data-theme` on `<html>`, or removes it for "system".
3. `getThemePreference` reads it back, and returns "system" if storage is blocked.
4. **Before the first paint**, `apps/web/public/theme-init.js` reads `vouch.theme` and sets
   `data-theme`. It is a separate file because the **Content Security Policy** (a browser rule
   that says which scripts may run) allows scripts from this site only, never inline ones.
5. The colours are CSS variables made by `cssVariables` (`packages/ui-tokens/src/index.js`). The
   dark set applies under `data-theme="dark"`, or under `prefers-color-scheme: dark` when the page
   does not say `data-theme="light"`.

**Mobile theme:**

6. `apps/mobile/src/app/AppRoot.jsx` calls `loadThemePreference` (`packages/ui-native/src/theme.js`)
   with `AsyncStorage` (the phone's key-value store) once at start-up.
7. `apps/mobile/src/features/appearance/AppearanceSetting.jsx` uses `useThemePreference` and
   `setThemePreference`. `useTheme` gives the light or dark tokens, using `useColorScheme` from
   React Native for "system".

**Language:**

8. All text keys live in `packages/i18n/src/en.js` and the feature catalogs (`en-radar.js`,
   `en-gossip.js` and others). Each feature catalog is added with `registerStrings` when its code
   loads, to keep the first download small.
9. `t(key)` and `createTranslator(locale)` (`packages/i18n/src/translator.js`) look up a key. An
   unknown key **throws**, so a missing string is caught by tests and never shown. Missing Hindi
   text falls back to English.
10. Hindi is in `hi-core.js` (in the first download) and `hi.js` (loaded with `loadHindi`). In the
    code today only `VictimHelpPage.jsx` and the mobile `VictimHelpScreen.jsx` use
    `createTranslator('hi')`. `loadHindi` has no caller in the apps.

## 6. Data flow with fake examples

Nothing goes to the server. In the browser: `localStorage["vouch.theme"] = "dark"` and
`<html data-theme="dark">`. With "system": the key is removed and the attribute is removed.

Translation: `t('safety.chatTip.money')` → "Never send money to someone you met here, even if the
story sounds urgent.".

## 7. Tables and Redis keys

None. Only the device key `vouch.theme`.

## 8. External services

None.

## 9. Security checks and limits

- The theme is a small non-personal setting, kept on the device only.
- `theme-init.js` is a file, not inline code, so the strict Content Security Policy stays on.
- Only `system`, `light` and `dark` are accepted. Anything else counts as "system".

## 10. What can go wrong

| Problem                        | What happens                              |
| ------------------------------ | ----------------------------------------- |
| Storage blocked (private mode) | The choice applies for this visit only    |
| Unknown text key in code       | `t` throws, and tests fail before release |
| Hindi text missing             | The English text is shown                 |

## 11. Tests that cover it

- `apps/web/test/appearance.test.jsx` (theme choice and storage).
- `packages/i18n/test/i18n.test.js` (keys, placeholders, Hindi fallback).
- `packages/ui-native/test/exports.test.js` (theme exports).

## 12. Summary

1. Users pick System, Light or Dark in Settings.
2. The choice is stored on the device under `vouch.theme`.
3. On the web, a small script applies it before the first paint.
4. All text comes from shared catalogs, and missing keys fail tests.
5. Hindi is only on the victim help page for now.
