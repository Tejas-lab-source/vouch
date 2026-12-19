// @ts-check
import { t } from '@vouch/i18n';
import { Button, FadedArt, GoldPill, Text, useTheme, Wordmark } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SignInForm } from '../../features/auth/SignInForm.jsx';
import { campusNight } from '../../shared/assets/index.js';

/**
 * Sign-in. A welcome first: the wordmark, the campus art in a framed card (Phase 28, C5), the
 * headline with its burgundy words and the primary call to action. Both buttons lead to the same
 * college-email form: sign-up and sign-in are one flow.
 */
export function SignInScreen() {
  const { colors, space } = useTheme();
  const [started, setStarted] = useState(false);
  if (!started) {
    return (
      <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: space[7] }}>
          <SafeAreaView edges={['top']} style={{ alignItems: 'center', paddingVertical: space[4] }}>
            <Wordmark height={30} />
          </SafeAreaView>
          {/* Phase 28 (C5): the campus art sits in a framed card on paper. */}
          <View style={{ paddingHorizontal: space[6] }}>
            <FadedArt source={campusNight} alt={t('brand.artAlt')} height={260} focus="top" />
          </View>
          <View style={{ paddingHorizontal: space[6], marginTop: space[5], gap: space[4] }}>
            <GoldPill>{t('brand.audience')}</GoldPill>
            <Text variant="h1">
              {t('brand.headline.lead')}{' '}
              <Text variant="h1" color={colors.primaryText}>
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
      <ScrollView contentContainerStyle={{ padding: space[6] }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', marginBottom: space[6] }}>
          <Wordmark height={30} />
        </View>
        <SignInForm />
      </ScrollView>
    </SafeAreaView>
  );
}
