// @ts-check
import { StoryViewer } from '@vouch/ui-web';
import { FeedItem } from '../../widgets/club-post/FeedCards.jsx';

/**
 * The full-screen story viewer (its own chunk, loaded on the first story tap). Each frame is
 * one feed item, with the same actions and the same privacy as in the list.
 * @param {{ story: any, title: string, pending: boolean, onClose: () => void, onOpenEvent: (id: string) => void }} props
 */
export default function StoryOverlay({ story, title, pending, onClose, onOpenEvent }) {
  const frames = story.items.map((/** @type {any} */ item) => (
    <div key={item.key} className="w-f2-story-frame">
      <FeedItem item={item} pending={pending} onOpenEvent={onOpenEvent} />
    </div>
  ));
  return <StoryViewer open title={title} frames={frames} onClose={onClose} />;
}
