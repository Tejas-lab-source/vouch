// @ts-check
// Phase 28: apply the saved theme before the first paint (no flash). A separate file because
// the Content Security Policy allows scripts from this site only, never inline ones.
// "system" (or nothing saved) leaves the attribute off, so prefers-color-scheme decides.
(() => {
  try {
    const saved = globalThis.localStorage.getItem('vouch.theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  } catch {
    // Storage blocked: follow the system setting.
  }
})();
