// @ts-check
import { clubPlaceholderLogo, tokenCssVar } from '@vouch/domain';
import { Badge } from '@vouch/ui-web';

/**
 * Phase 26 follow-up: a club's logo, or its generated placeholder (initials on the category's
 * night-theme colour) when it has none. Staff never upload a logo; the claimer does.
 * @param {{ value: unknown, row: any, label: string }} props
 */
function ClubLogoValue({ value, row, label }) {
  const logo = /** @type {{ w400?: unknown } | null | undefined} */ (value);
  if (logo && typeof logo.w400 === 'string') {
    return (
      <img className="a-logo" src={logo.w400} alt={label} width={40} height={40} loading="lazy" />
    );
  }
  const placeholder = clubPlaceholderLogo({
    name: String(row?.name ?? ''),
    category: row?.category ?? null,
  });
  return (
    <span
      className="a-logo a-logo--placeholder"
      role="img"
      aria-label={`${label}: ${placeholder.initials}`}
      style={{
        background: tokenCssVar(placeholder.background),
        color: tokenCssVar(placeholder.foreground),
      }}
    >
      {placeholder.initials}
    </span>
  );
}

/**
 * One value in a panel, rendered by the field's `kind`. Text is escaped by React; images are
 * staff-only signed URLs and get a text alternative.
 * `plain` (Phase 26): a panel rule matched this row, so show plain text (or `plainText`), never
 * a link. `row` (Phase 26 follow-up): the whole row, for kinds built from several fields.
 * @param {{ value: unknown, kind: 'text' | 'timestamp' | 'status' | 'user' | 'image' | 'json' | 'link' | 'clubLogo', label: string, plain?: boolean, plainText?: string, row?: any }} props
 */
export function FieldValue({ value, kind, label, plain = false, plainText, row }) {
  if (plain && plainText) return <span className="a-muted">{plainText}</span>;
  if (kind === 'clubLogo') return <ClubLogoValue value={value} row={row} label={label} />;
  if (value === null || value === undefined || value === '')
    return <span className="a-muted">—</span>;
  switch (kind) {
    case 'link': {
      const url = String(value);
      // Only https links are clickable, and never where a rule says plain.
      if (plain || !url.startsWith('https://')) return <span>{url}</span>;
      return (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {url}
        </a>
      );
    }
    case 'timestamp':
      return <time dateTime={String(value)}>{new Date(String(value)).toLocaleString()}</time>;
    case 'status':
      return (
        <Badge
          tone={value === true || value === 'open' || value === 'active' ? 'accent' : 'neutral'}
        >
          {String(value)}
        </Badge>
      );
    case 'user':
      return <code>{String(value)}</code>;
    case 'image':
      // Phase 15A: a list of images (a user's profile photos) shows each one.
      if (Array.isArray(value)) {
        return value.length === 0 ? (
          <span className="a-muted">—</span>
        ) : (
          <span className="a-images">
            {value.map((src, i) => (
              <img
                key={String(src)}
                className="a-thumb"
                src={String(src)}
                alt={`${label} ${i + 1}`}
                width={120}
                height={150}
                loading="lazy"
              />
            ))}
          </span>
        );
      }
      return (
        <img
          className="a-thumb"
          src={String(value)}
          alt={label}
          width={120}
          height={150}
          loading="lazy"
        />
      );
    case 'json':
      // Scrollable, so keyboard users can focus and scroll it (axe: scrollable-region-focusable).
      return (
        <pre className="a-json" tabIndex={0} aria-label={label}>
          {JSON.stringify(value, null, 2)}
        </pre>
      );
    default:
      return <span>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</span>;
  }
}
