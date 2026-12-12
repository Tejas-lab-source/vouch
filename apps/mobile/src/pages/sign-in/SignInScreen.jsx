// @ts-check
import { t } from '@vouch/i18n';
import { Button, FadedArt, GoldPill, Text, useTheme, Wordmark } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SignInForm } from '../../features/auth/SignInForm.jsx';
import { campusNight } from '../../shared/assets/index.js';

/**
 * Sign-in. A welcome first, as on the landing page: the couple on the campus at night, the
 * headline with its gold words and the pink call to action. Both buttons lead to the same
 * college-email form: sign-up and sign-in are one flow.
 */
export function SignInScreen() {
  const { colors, space } = useTheme();
  const [started, setStarted] = useState(false);
  if (!started) {
    return (
      <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: space[6] }}>
          <View>
            <FadedArt source={campusNight} alt={t('brand.artAlt')} height={430} focus="top" />
            <SafeAreaView
              edges={['top']}
              style={{
                position: 'absolute',
                top: space[4],
                left: 0,
                right: 0,
                alignItems: 'center',
              }}
            >
              <Wordmark height={30} />
            </SafeAreaView>
          </View>
          <View style={{ paddingHorizontal: space[5], marginTop: -space[7], gap: space[4] }}>
            <GoldPill>{t('brand.audience')}</GoldPill>
            <Text variant="h1">
              {t('brand.headline.lead')}{' '}
              <Text variant="h1" color={colors.accent}>
                {t('brand.headline.gold')}
              </Text>{' '}
              {t('brand.headline.end')}
            </Text>
            <Text muted>{t('brand.motto')}</Text>
            <View style={{ gap: space[3], marginTop: space[2] }}>
              <Button title={t('auth.welcome.start')} block onPress={() => setStarted(true)} />
              <Button
                title={t('auth.welcome.signIn')}
                variant="secondary"
                block
                onPress={() => setStarted(true)}
              />
            </View>
          </View>
        </ScrollView>
      </View>
    );
  }
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScrollView contentContainerStyle={{ padding: space[5] }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: space[5] }}>
          <Wordmark height={30} />
        </View>
        <SignInForm />
      </ScrollView>
    </SafeAreaView>
  );
}
