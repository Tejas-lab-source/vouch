// @ts-check
import { Stack, useLocalSearchParams } from 'expo-router';
import { ClubPostingScreen } from '../../pages/club-posting/ClubPostingScreen.jsx';

export default function ClubPosting() {
  const { clubId } = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: '' }} />
      <ClubPostingScreen clubId={String(clubId ?? '')} />
    </>
  );
}
