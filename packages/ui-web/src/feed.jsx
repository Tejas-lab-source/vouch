// @ts-check
import { t } from '@vouch/i18n';
import { ChevronLeft, ChevronRight, X as XIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Icon } from './components.jsx';

/**
 * Phase 25 (ADR 0126): the feed's shared pieces. No outer boxes, hairline dividers, the night
 * theme tokens. Every gesture has a visible, keyboard-reachable alternative.
 */

/** @param {...(string | false | null | undefined)} names */
const cx = (...names) => names.filter(Boolean).join(' ');

/** Whether the user asked for less motion. */
const reducedMotion = () =>
  typeof globalThis.matchMedia === 'function' &&
  globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- Tabs -------------------------------------------------------------------------------------

/**
 * An accessible tablist (arrow keys, Home/End move and select; roving tabindex). `sticky` keeps
 * it under the header while scrolling.
 * @template {string} V
 * @param {{ label: string, value: V, tabs: readonly { id: V, label: string }[], onChange: (id: V) => void, sticky?: boolean, idPrefix?: string }} props
 */
export function Tabs({ label, value, tabs, onChange, sticky = false, idPrefix = 'tab' }) {
  const refs = useRef(/** @type {Map<string, HTMLButtonElement>} */ (new Map()));
  /** @param {import('react').KeyboardEvent} e @param {number} index */
  function onKeyDown(e, index) {
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : e.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    const tab = tabs.at(next);
    if (!tab) return;
    onChange(tab.id);
    refs.current.get(tab.id)?.focus();
  }
  return (
    <div className={cx('v-tabs', sticky && 'v-tabs--sticky')} role="tablist" aria-label={label}>
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(el) => {
            if (el) refs.current.set(tab.id, el);
            else refs.current.delete(tab.id);
          }}
          type="button"
          role="tab"
          id={`${idPrefix}-${tab.id}`}
          aria-selected={tab.id === value}
          aria-controls={`${idPrefix}-panel`}
          tabIndex={tab.id === value ? 0 : -1}
          className={cx('v-tabs__tab', tab.id === value && 'v-tabs__tab--on')}
          onClick={() => onChange(tab.id)}
          onKeyDown={(e) => onKeyDown(e, index)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

// --- Stories ----------------------------------------------------------------------------------

/**
 * A round story button: a gradient ring while unseen, a muted ring once seen.
 * @param {{ label: string, seen: boolean, onOpen: () => void, children: import('react').ReactNode }} props
 */
export function StoryRing({ label, seen, onOpen, children }) {
  return (
    <button
      type="button"
      className={cx('v-story-ring', seen && 'v-story-ring--seen')}
      onClick={onOpen}
    >
      <span className="v-story-ring__ring" aria-hidden="true">
        <span className="v-story-ring__inner">{children}</span>
      </span>
      {/* The visible label is the accessible name; "new" is added for screen readers only. */}
      <span className="v-story-ring__label">{label}</span>
      {seen ? null : <span className="v-visually-hidden">{t('ui.story.unseenSuffix')}</span>}
    </button>
  );
}

/**
 * The stories row: a horizontal list of rings (scrolls sideways; keyboard reaches each one).
 * @param {{ label: string, children: import('react').ReactNode }} props
 */
export function StoriesRow({ label, children }) {
  return (
    <nav className="v-stories" aria-label={label}>
      <ul className="v-stories__list">{children}</ul>
    </nav>
  );
}

/**
 * The full-screen story viewer: one frame at a time, a progress bar per frame, tap left/right
 * or the arrow keys to move, Escape or the close button to leave. Frames advance by themselves
 * every `durationMs` unless the user prefers reduced motion or pauses (hold, or Space).
 * @param {{
 *   open: boolean, title: string, frames: readonly import('react').ReactNode[],
 *   onClose: () => void, onDone?: () => void, durationMs?: number, startAt?: number,
 * }} props
 */
export function StoryViewer({
  open,
  title,
  frames,
  onClose,
  onDone,
  durationMs = 6000,
  startAt = 0,
}) {
  const ref = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const titleId = useId();
  const [index, setIndex] = useState(startAt);
  const [paused, setPaused] = useState(reducedMotion());
  const count = frames.length;

  useEffect(() => setIndex(startAt), [startAt, open]);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  const next = useCallback(() => {
    setIndex((i) => {
      if (i + 1 >= count) {
        onDone?.();
        onClose();
        return i;
      }
      return i + 1;
    });
  }, [count, onClose, onDone]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    if (!open || paused || count === 0) return undefined;
    const timer = setTimeout(next, durationMs);
    return () => clearTimeout(timer);
  }, [open, paused, index, next, durationMs, count]);

  /** @param {import('react').KeyboardEvent} e */
  function onKeyDown(e) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      next();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      prev();
    } else if (e.key === ' ' && e.target === e.currentTarget) {
      e.preventDefault();
      setPaused((p) => !p);
    }
  }

  return (
    <dialog
      ref={ref}
      className="v-story-viewer"
      aria-labelledby={titleId}
      onCancel={onClose}
      onClose={onClose}
      onKeyDown={onKeyDown}
    >
      {open ? (
        <div className="v-story-viewer__stage">
          <ol className="v-story-viewer__bars" aria-hidden="true">
            {frames.map((_, i) => (
              <li
                key={i}
                className={cx(
                  'v-story-viewer__bar',
                  i < index && 'v-story-viewer__bar--done',
                  i === index && !paused && 'v-story-viewer__bar--run',
                  i === index && paused && 'v-story-viewer__bar--held',
                )}
                style={/** @type {any} */ ({ '--story-ms': `${durationMs}ms` })}
              />
            ))}
          </ol>
          <header className="v-story-viewer__head">
            <h2 id={titleId} className="v-story-viewer__title">
              {title}
            </h2>
            <span className="v-story-viewer__count" aria-live="polite">
              {t('ui.story.position', { n: Math.min(index + 1, count), total: count })}
            </span>
            <button
              type="button"
              className="v-icon-button"
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? t('ui.story.play') : t('ui.story.pause')}
            </button>
            <button
              type="button"
              className="v-icon-button"
              aria-label={t('ui.story.close')}
              onClick={onClose}
            >
              <Icon icon={XIcon} />
            </button>
          </header>
          <div
            className="v-story-viewer__frame"
            onPointerDown={() => setPaused(true)}
            onPointerUp={() => setPaused(reducedMotion())}
          >
            {frames.at(index)}
          </div>
          <button
            type="button"
            className="v-story-viewer__nav v-story-viewer__nav--prev"
            aria-label={t('ui.story.prev')}
            disabled={index === 0}
            onClick={prev}
          >
            <Icon icon={ChevronLeft} />
          </button>
          <button
            type="button"
            className="v-story-viewer__nav v-story-viewer__nav--next"
            aria-label={t('ui.story.next')}
            onClick={next}
          >
            <Icon icon={ChevronRight} />
          </button>
        </div>
      ) : null}
    </dialog>
  );
}

// --- Media ------------------------------------------------------------------------------------

/**
 * Post photos as a swipeable carousel (scroll-snap) with dots and previous/next buttons. Each
 * box keeps the first photo's ratio (no layout shift) and shows its dominant colour while the
 * image loads.
 * @param {{ images: readonly { src400: string, src1080: string, alt: string, width?: number, height?: number, color?: string }[], label: string, onDoubleTap?: () => void }} props
 */
export function Carousel({ images, label, onDoubleTap }) {
  const track = useRef(/** @type {HTMLUListElement | null} */ (null));
  const [index, setIndex] = useState(0);
  if (images.length === 0) return null;
  const first = images[0];
  const ratio =
    first?.width && first.height ? Math.min(1.25, Math.max(0.8, first.height / first.width)) : 1;
  /** @param {number} i */
  const go = (i) => {
    const el = track.current;
    const clamped = Math.max(0, Math.min(images.length - 1, i));
    if (el)
      el.scrollTo({
        left: clamped * el.clientWidth,
        behavior: reducedMotion() ? 'auto' : 'smooth',
      });
    setIndex(clamped);
  };
  return (
    <div className="v-carousel" role="region" aria-roledescription="carousel" aria-label={label}>
      <ul
        ref={track}
        className="v-carousel__track"
        style={{ aspectRatio: `1 / ${ratio}` }}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth > 0) setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        onDoubleClick={onDoubleTap}
      >
        {images.map((image, i) => (
          <li
            key={`${image.src400}-${i}`}
            className="v-carousel__slide"
            style={{ background: image.color ?? 'var(--color-surface-muted)' }}
            aria-roledescription="slide"
            aria-label={t('ui.carousel.slide', { n: i + 1, total: images.length })}
          >
            <img
              src={image.src1080}
              srcSet={`${image.src400} 400w, ${image.src1080} 1080w`}
              sizes="(max-width: 640px) 100vw, 600px"
              alt={image.alt}
              loading="lazy"
              decoding="async"
              width={image.width}
              height={image.height}
            />
          </li>
        ))}
      </ul>
      {images.length > 1 ? (
        <>
          <button
            type="button"
            className="v-carousel__nav v-carousel__nav--prev"
            aria-label={t('ui.carousel.prev')}
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            <Icon icon={ChevronLeft} size={18} />
          </button>
          <button
            type="button"
            className="v-carousel__nav v-carousel__nav--next"
            aria-label={t('ui.carousel.next')}
            disabled={index === images.length - 1}
            onClick={() => go(index + 1)}
          >
            <Icon icon={ChevronRight} size={18} />
          </button>
          <ol className="v-carousel__dots" aria-hidden="true">
            {images.map((image, i) => (
              <li
                key={`${image.src400}-dot-${i}`}
                className={cx('v-carousel__dot', i === index && 'v-carousel__dot--on')}
              />
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}

/**
 * A text-only post as a tinted card (also Gossip). The tint comes from `seed` (deterministic).
 * @param {{ seed: string, children: import('react').ReactNode, onDoubleTap?: () => void, className?: string }} props
 */
export function GradientTextCard({ seed, children, onDoubleTap, className }) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return (
    <div
      className={cx('v-gradient-card', `v-gradient-card--${hash % 5}`, className)}
      onDoubleClick={onDoubleTap}
    >
      {children}
    </div>
  );
}

/**
 * A calendar badge: month above day, with an accessible full date.
 * @param {{ date: string | Date, locale?: string }} props
 */
export function DateBadge({ date, locale }) {
  const d = new Date(date);
  return (
    <span
      className="v-date-badge"
      role="img"
      aria-label={d.toLocaleDateString(locale, { dateStyle: 'full' })}
    >
      <span className="v-date-badge__month" aria-hidden="true">
        {d.toLocaleDateString(locale, { month: 'short' }).toUpperCase()}
      </span>
      <span className="v-date-badge__day" aria-hidden="true">
        {d.getDate()}
      </span>
    </span>
  );
}

/**
 * "N interested" with a few coloured dots: a sense of a crowd, never faces or names.
 * @param {{ count: number, label: string, max?: number }} props
 */
export function AvatarDotStack({ count, label, max = 3 }) {
  if (count <= 0) return null;
  return (
    <span className="v-dot-stack">
      <span className="v-dot-stack__dots" aria-hidden="true">
        {Array.from({ length: Math.min(max, count) }, (_, i) => (
          <span key={i} className={`v-dot-stack__dot v-dot-stack__dot--${i}`} />
        ))}
      </span>
      <span>{label}</span>
    </span>
  );
}

// --- Actions ----------------------------------------------------------------------------------

/**
 * The icon action row under a card: buttons on the left, one (Save) on the right.
 * @param {{ children: import('react').ReactNode, end?: import('react').ReactNode, label: string }} props
 */
export function ActionBar({ children, end, label }) {
  return (
    <div className="v-action-bar" role="group" aria-label={label}>
      <div className="v-action-bar__start">{children}</div>
      {end ? <div className="v-action-bar__end">{end}</div> : null}
    </div>
  );
}

/**
 * The double-tap burst (a heart or an emoji), shown for a moment; nothing under reduced motion.
 * @param {{ show: boolean, symbol?: string }} props
 */
export function Burst({ show, symbol = '♥' }) {
  if (!show || reducedMotion()) return null;
  return (
    <span className="v-burst" aria-hidden="true">
      {symbol}
    </span>
  );
}

/**
 * State for a double-tap gesture with its burst: `trigger()` runs the action and shows the
 * burst for 700 ms.
 * @param {() => void} action
 */
export function useDoubleTap(action) {
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    if (!burst) return undefined;
    const timer = setTimeout(() => setBurst(false), 700);
    return () => clearTimeout(timer);
  }, [burst]);
  const trigger = useCallback(() => {
    action();
    setBurst(true);
  }, [action]);
  return { burst, trigger };
}

/**
 * "New posts ↑": a pill that scrolls back up and loads the new items.
 * @param {{ show: boolean, onClick: () => void, label?: string }} props
 */
export function NewPostsPill({ show, onClick, label }) {
  if (!show) return null;
  return (
    <button type="button" className="v-new-posts" onClick={onClick}>
      {label ?? t('ui.feed.newPosts')} <span aria-hidden="true">↑</span>
    </button>
  );
}

/**
 * Calls `onVisible` when it scrolls into view (infinite scroll). A real button stays as the
 * fallback (no IntersectionObserver, keyboard users, or a failed load).
 * @param {{ onVisible: () => void, disabled?: boolean, loading?: boolean, label: string }} props
 */
export function InfiniteScrollSentinel({ onVisible, disabled = false, loading = false, label }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled || typeof globalThis.IntersectionObserver !== 'function') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onVisible();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible, disabled]);
  if (disabled) return null;
  return (
    <div ref={ref} className="v-sentinel">
      <button
        type="button"
        className="v-button v-button--secondary"
        aria-busy={loading || undefined}
        disabled={loading}
        onClick={onVisible}
      >
        {loading ? <span className="v-spinner" aria-hidden="true" /> : null}
        <span className="v-button__label">{label}</span>
      </button>
    </div>
  );
}

/**
 * A side or bottom sheet (native `<dialog>`): from the bottom on phones, from the right on wide
 * screens. Focus moves in; Escape closes.
 * @param {{ open: boolean, onClose: () => void, title: string, children: import('react').ReactNode }} props
 */
export function Sheet({ open, onClose, title, children }) {
  const ref = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="v-sheet"
      aria-labelledby={titleId}
      onCancel={onClose}
      onClose={onClose}
    >
      <div className="v-sheet__header">
        <h2 id={titleId} className="v-sheet__title">
          {title}
        </h2>
        <button
          type="button"
          className="v-icon-button"
          aria-label={t('ui.modal.close')}
          onClick={onClose}
        >
          <Icon icon={XIcon} />
        </button>
      </div>
      <div className="v-sheet__body">{open ? children : null}</div>
    </dialog>
  );
}
