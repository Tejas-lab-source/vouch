// @ts-check
import { StudentOnly } from '../../features/profile-status/ProfileStatus.jsx';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ClubScreen } from '../../pages/club/ClubScreen.jsx';

export default function Club() {
  const { clubId } = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: '' }} />
      <StudentOnly>
        <ClubScreen clubId={String(clubId ?? '')} />
      </StudentOnly>
    </>
  );
}
