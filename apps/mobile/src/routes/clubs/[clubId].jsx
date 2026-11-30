// @ts-check
import { Stack, useLocalSearchParams } from 'expo-router';
import { ClubScreen } from '../../pages/club/ClubScreen.jsx';

export default function Club() {
  const { clubId } = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: '' }} />
      <ClubScreen clubId={String(clubId ?? '')} />
    </>
  );
}
