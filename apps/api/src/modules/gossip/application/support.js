// @ts-check

/**
 * Support resources (ADR 0075). Every number, address and link comes from configuration
 * (`GOSSIP_SUPPORT_*`, `GOSSIP_SAFETY_HELP_URL`, `SUPPORT_EMAIL`); nothing is hard-coded here.
 * @param {import('../ports.js').GossipSettings} settings
 */
export function makeSupport(settings) {
  /** @param {unknown} value @param {number} max */
  const text = (value, max) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= max
      ? value.trim()
      : null;

  /** Accepts `[...]` or `{ resources: [...] }`; drops anything that does not fit. @param {any} source */
  const resourcesOf = (source) => {
    const list = Array.isArray(source)
      ? source
      : Array.isArray(source?.resources)
        ? source.resources
        : [];
    return list
      .map((/** @type {any} */ r) => ({
        label: text(r?.label, 120),
        phone: text(r?.phone, 40),
        url: text(r?.url, 300),
        email: text(r?.email, 200),
      }))
      .filter((/** @type {any} */ r) => r.label)
      .slice(0, 20);
  };

  /** @param {'self_harm' | 'sexual_violence' | 'general'} kind */
  const supportFor = (kind) => ({
    kind,
    resources: resourcesOf(
      kind === 'self_harm'
        ? settings.supportSelfHarm
        : kind === 'sexual_violence'
          ? settings.supportSexualViolence
          : null,
    ),
    safetyHelpUrl: text(settings.safetyHelpUrl, 300),
    supportEmail: text(settings.supportEmail, 200),
  });

  return { supportFor };
}
