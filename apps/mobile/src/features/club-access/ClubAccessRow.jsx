// @ts-check
import { t } from '@vouch/i18n';
import { Card, ChevronRight, Icon, ListItem } from '@vouch/ui-native';
import { useRouter } from 'expo-router';

/** Settings → "Get club access" (Phase 15B; shown only while the `club.feed` flag is on). */
export function ClubAccessRow() {
  const router = useRouter();
  return (
    <Card>
      <ListItem
        title={t('clubAccess.row')}
        subtitle={t('clubAccess.rowHint')}
        trailing={<Icon icon={ChevronRight} size={20} />}
        onPress={() => router.push('/club-access')}
      />
    </Card>
  );
}
