// @ts-check
import { StudentOnly } from '../../features/profile-status/ProfileStatus.jsx';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ClubPostingScreen } from '../../pages/club-posting/ClubPostingScreen.jsx';

export default function ClubPosting() {
  const { clubId } = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: '' }} />
      <StudentOnly>
        <ClubPostingScreen clubId={String(clubId ?? '')} />
      </StudentOnly>
    </>
  );
}
