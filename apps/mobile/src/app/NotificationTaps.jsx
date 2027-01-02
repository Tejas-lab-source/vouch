// @ts-check
import { notificationTarget, usePushRegistration } from '@vouch/features-core';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

/**
 * Signed-in only: registers the push token when permission was already granted, and opens the
 * right screen when a notification is tapped (also the one that launched the app).
 */
export function NotificationTaps() {
  const router = useRouter();
  usePushRegistration();
  useEffect(() => {
    // The design-screenshot web export has no notifications to open.
    if (Platform.OS === 'web') return undefined;
    /** @param {Notifications.NotificationResponse | null} response */
    const open = (response) => {
      if (!response) return;
      const target = notificationTarget(response.notification.request.content.data);
      if (target.screen === 'chat') router.push(`/chat/${target.conversationId}`);
      else if (target.screen === 'matches') router.push('/(tabs)/matches');
      else if (target.screen === 'freeNow') router.push('/(tabs)?tab=free');
      else if (target.screen === 'radarLikes') router.push('/(tabs)/matches?radar=likes');
      else router.push('/(tabs)');
    };
    void Notifications.getLastNotificationResponseAsync()
      .then(open)
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router]);
  return null;
}
