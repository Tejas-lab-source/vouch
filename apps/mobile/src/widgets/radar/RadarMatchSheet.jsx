// @ts-check
import { t } from '@vouch/i18n';
import { Button, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * "It is a match!" after a Radar like that matched (Phase 29): open the chat or keep going.
 * @param {{ match: { matchId: string, name: string } | null, onClose: () => void }} props
 */
export function RadarMatchSheet({ match, onClose }) {
  const router = useRouter();
  const { space } = useTheme();
  if (!match) return null;
  return (
    <Sheet open onClose={onClose} title={t('radar.match.title')}>
      <View style={{ gap: space[3] }}>
        <Text>{t('radar.match.body', { name: match.name })}</Text>
        <Button
          block
          title={t('radar.match.chat')}
          onPress={() => {
            onClose();
            router.push(`/chat/${match.matchId}`);
          }}
        />
        <Button block variant="secondary" title={t('radar.match.later')} onPress={onClose} />
      </View>
    </Sheet>
  );
}
