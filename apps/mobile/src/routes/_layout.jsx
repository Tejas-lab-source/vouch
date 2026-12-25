// @ts-check
// Phase 29 (ADR 0133): first, so the OS finds Radar's background task even with no screen.
import '../app/radar-task.js';
import { font, NightSky, useTheme } from '@vouch/ui-native';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { View } from 'react-native';
import { AppRoot } from '../app/AppRoot.jsx';

/** Expo Router's root: routes are thin; composition lives in src/app (FSD `app` layer). */
export default function RootLayout() {
  const { colors } = useTheme();
  // Screens are see-through, so the one night sky behind them shows on every screen.
  const navigationTheme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      background: 'transparent',
      card: colors.background,
      text: colors.text,
      border: colors.borderSubtle,
      primary: colors.accent,
    },
  };
  return (
    <AppRoot>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <NightSky />
        <ThemeProvider value={navigationTheme}>
          <Stack
            screenOptions={{
              headerShown: false,
              headerStyle: { backgroundColor: colors.background },
              headerShadowVisible: false,
              headerTintColor: colors.text,
              headerTitleStyle: {
                fontFamily: font('h2').fontFamily,
                fontSize: 18,
                color: colors.text,
              },
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
        </ThemeProvider>
      </View>
    </AppRoot>
  );
}
