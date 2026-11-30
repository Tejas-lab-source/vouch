// @ts-check
import { t } from '@vouch/i18n';
import { Stack, useLocalSearchParams } from 'expo-router';
import { PostScreen } from '../../../pages/feed/PostScreen.jsx';

/** A shared post link (`vouch://feed/posts/{id}` or the web link). */
export default function Post() {
  const { postId } = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('feed.title') }} />
      <PostScreen postId={String(postId ?? '')} />
    </>
  );
}
