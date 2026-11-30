// @ts-check
import { useSession } from '@vouch/features-core';
import { Redirect } from 'expo-router';
import { VerifyScreen } from '../pages/verify/VerifyScreen.jsx';

export default function Verify() {
  const { signedIn } = useSession();
  return signedIn ? <VerifyScreen /> : <Redirect href="/sign-in" />;
}
