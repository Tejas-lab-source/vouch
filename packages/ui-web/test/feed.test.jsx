// @ts-check
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  ActionBar,
  AvatarDotStack,
  Carousel,
  DateBadge,
  GradientTextCard,
  InfiniteScrollSentinel,
  NewPostsPill,
  Sheet,
  StoriesRow,
  StoryRing,
  StoryViewer,
  Tabs,
} from '../src/index.js';

describe('Tabs (Phase 25)', () => {
  function Harness() {
    const [value, setValue] = useState(/** @type {'a' | 'b' | 'c'} */ ('a'));
    return (
      <Tabs
        label="Feed sections"
        value={value}
        onChange={setValue}
        tabs={[
          { id: 'a', label: 'For You' },
          { id: 'b', label: 'Events' },
          { id: 'c', label: 'Clubs' },
        ]}
      />
    );
  }

  it('is a tablist with one selected, roving tabindex, arrows/Home/End move and select', () => {
    render(<Harness />);
    const list = screen.getByRole('tablist', { name: 'Feed sections' });
    expect(list).toBeTruthy();
    const forYou = screen.getByRole('tab', { name: 'For You' });
    expect(forYou.getAttribute('aria-selected')).toBe('true');
    expect(forYou.tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: 'Events' }).tabIndex).toBe(-1);
    fireEvent.keyDown(forYou, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Events' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Events' }));
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Events' }), { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Clubs' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Clubs' }), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'For You' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Clubs' }));
    expect(screen.getByRole('tab', { name: 'Clubs' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('stories (Phase 25)', () => {
  it('rings say "new" until seen and open on click', () => {
    const onOpen = vi.fn();
    render(
      <StoriesRow label="Stories">
        <li>
          <StoryRing label="Robotics" seen={false} onOpen={onOpen}>
            R
          </StoryRing>
        </li>
        <li>
          <StoryRing label="Chess" seen onOpen={() => {}}>
            C
          </StoryRing>
        </li>
      </StoriesRow>,
    );
    expect(screen.getByRole('navigation', { name: 'Stories' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Robotics, new' }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Chess' }).className).toContain('--seen');
  });

  it('the viewer shows one frame at a time, moves with buttons and arrows, closes at the end', () => {
    vi.useFakeTimers();
    try {
      const onClose = vi.fn();
      const onDone = vi.fn();
      render(
        <StoryViewer
          open
          title="Today on campus"
          frames={[<p key="1">Frame one</p>, <p key="2">Frame two</p>]}
          onClose={onClose}
          onDone={onDone}
          durationMs={1000}
        />,
      );
      expect(screen.getByText('Frame one')).toBeTruthy();
      expect(screen.queryByText('Frame two')).toBeNull();
      expect(screen.getByText('1 of 2')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByText('Frame two')).toBeTruthy();
      fireEvent.keyDown(screen.getByText('Frame two'), { key: 'ArrowLeft' });
      expect(screen.getByText('Frame one')).toBeTruthy();
      // Auto-advance, then the end closes the viewer.
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByText('Frame two')).toBeTruthy();
      act(() => vi.advanceTimersByTime(1000));
      expect(onDone).toHaveBeenCalledOnce();
      expect(onClose).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('pause stops auto-advance', () => {
    vi.useFakeTimers();
    try {
      render(
        <StoryViewer
          open
          title="T"
          frames={[<p key="1">One</p>, <p key="2">Two</p>]}
          onClose={() => {}}
          durationMs={500}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      act(() => vi.advanceTimersByTime(2000));
      expect(screen.getByText('One')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('media and actions (Phase 25)', () => {
  const images = [1, 2, 3].map((i) => ({
    src400: `https://cdn.example/${i}_400.webp`,
    src1080: `https://cdn.example/${i}_1080.webp`,
    alt: `Photo ${i}`,
    width: 1080,
    height: 1350,
    color: '#336699',
  }));

  it('the carousel keeps the photo ratio, shows the dominant colour, labels slides, double-tap fires', () => {
    const onDoubleTap = vi.fn();
    const { container } = render(
      <Carousel images={images} label="Robotics" onDoubleTap={onDoubleTap} />,
    );
    expect(screen.getByRole('region', { name: 'Robotics' })).toBeTruthy();
    const track = /** @type {HTMLElement} */ (container.querySelector('.v-carousel__track'));
    expect(track.style.aspectRatio).toBe('1 / 1.25');
    const slide = /** @type {HTMLElement} */ (container.querySelector('.v-carousel__slide'));
    expect(slide.style.background).toContain('51, 102, 153');
    expect(screen.getByRole('img', { name: 'Photo 1' }).getAttribute('loading')).toBe('lazy');
    expect(screen.getByRole('button', { name: 'Previous photo' }).hasAttribute('disabled')).toBe(
      true,
    );
    fireEvent.doubleClick(track);
    expect(onDoubleTap).toHaveBeenCalledOnce();
  });

  it('gradient cards tint deterministically by seed', () => {
    const { container, rerender } = render(<GradientTextCard seed="abc">Hi</GradientTextCard>);
    const first = container.firstElementChild?.className;
    rerender(<GradientTextCard seed="abc">Hi</GradientTextCard>);
    expect(container.firstElementChild?.className).toBe(first);
  });

  it('date badge has a full accessible date; dot stack shows dots, never faces', () => {
    render(<DateBadge date="2027-01-08T12:00:00Z" locale="en-GB" />);
    expect(screen.getByLabelText(/January 2027/)).toBeTruthy();
    const { container } = render(<AvatarDotStack count={12} label="12 interested" />);
    expect(container.querySelectorAll('.v-dot-stack__dot')).toHaveLength(3);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('12 interested')).toBeTruthy();
    const empty = render(<AvatarDotStack count={0} label="none" />);
    expect(empty.container.innerHTML).toBe('');
  });

  it('action bar groups buttons; the pill and the sentinel button work without observers', () => {
    const more = vi.fn();
    const fresh = vi.fn();
    render(
      <>
        <ActionBar label="Post actions" end={<button type="button">Save</button>}>
          <button type="button">Like</button>
        </ActionBar>
        <NewPostsPill show onClick={fresh} label="New posts" />
        <InfiniteScrollSentinel onVisible={more} label="Load more" />
      </>,
    );
    expect(screen.getByRole('group', { name: 'Post actions' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /New posts/ }));
    expect(fresh).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(more).toHaveBeenCalledOnce();
  });

  it('the sentinel loads when it scrolls into view', () => {
    /** @type {(entries: any[]) => void} */
    let fire = () => {};
    const original = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = /** @type {any} */ (
      class {
        /** @param {(entries: any[]) => void} cb */
        constructor(cb) {
          fire = cb;
        }
        observe() {}
        disconnect() {}
      }
    );
    try {
      const more = vi.fn();
      render(<InfiniteScrollSentinel onVisible={more} label="Load more" />);
      fire([{ isIntersecting: true }]);
      expect(more).toHaveBeenCalledOnce();
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });

  it('the sheet is a labelled dialog that renders its body only while open', () => {
    const { rerender } = render(
      <Sheet open={false} onClose={() => {}} title="Event">
        <p>Body</p>
      </Sheet>,
    );
    expect(screen.queryByText('Body')).toBeNull();
    rerender(
      <Sheet open onClose={() => {}} title="Event">
        <p>Body</p>
      </Sheet>,
    );
    expect(screen.getByText('Body')).toBeTruthy();
  });
});
