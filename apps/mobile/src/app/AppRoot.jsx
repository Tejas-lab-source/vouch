// @ts-check
// Every feature's strings at start: the mobile bundle has no first-download budget.
import '@vouch/i18n/all';
import { compareVersions } from '@vouch/domain';
import { EBGaramond_400Regular, EBGaramond_600SemiBold } from '@expo-google-fonts/eb-garamond';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppServicesProvider, useConfig } from '@vouch/features-core';
import { loadThemePreference, useTheme } from '@vouch/ui-native';
import { useFonts } from 'expo-font';
import { QueryClientProvider } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { UpdateRequired } from '../pages/update/UpdateRequired.jsx';
import { APP_VERSION } from '../shared/config/index.js';
import { CaptchaHost } from '../shared/ui/CaptchaHost.jsx';
import { startMonitoring } from './monitoring.js';
import { createServices } from './services.js';

void SplashScreen.preventAutoHideAsync().catch(() => {});
startMonitoring();

/**
 * The app root: services, the query cache, the session restore from secure storage and the
 * fonts (behind the splash screen), and the forced-update gate (`minSupportedVersion` from `/v1/config`).
 * @param {{ children: import('react').ReactNode }} props
 */
export function AppRoot({ children }) {
  const [services] = useState(createServices);
  const [restored, setRestored] = useState(false);
  // The design's fonts, bundled with the app (no network): EB Garamond for headings, Inter for text.
  const [fontsLoaded, fontsFailed] = useFonts({
    EBGaramond_400Regular,
    EBGaramond_600SemiBold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const fontsReady = fontsLoaded || Boolean(fontsFailed);
  // Phase 28 (D4): the saved Appearance choice is applied before the first screen draws.
  const [themeReady, setThemeReady] = useState(false);
  const { scheme } = useTheme();
  useEffect(() => {
    const storage = /** @type {any} */ (AsyncStorage).default ?? AsyncStorage;
    void loadThemePreference(storage).finally(() => setThemeReady(true));
  }, []);
  useEffect(() => {
    services.session
      .refresh()
      .catch(() => {})
      .finally(() => setRestored(true));
  }, [services]);
  return (
    // Gestures (the deck swipe) run on the UI thread: the root view hosts their handlers.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={services.queryClient}>
          <AppServicesProvider services={services}>
            <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
            {restored && fontsReady && themeReady ? <UpdateGate>{children}</UpdateGate> : null}
            <CaptchaHost />
          </AppServicesProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Shows the update screen when this build is older than `minSupportedVersion`. @param {{ children: import('react').ReactNode }} props */
function UpdateGate({ children }) {
  const config = useConfig();
  useEffect(() => {
    if (!config.isPending) void SplashScreen.hideAsync().catch(() => {});
  }, [config.isPending]);
  if (config.isPending) return null;
  const minimum = config.data?.minSupportedVersion;
  if (minimum && compareVersions(APP_VERSION, minimum) < 0) return <UpdateRequired />;
  return <>{children}</>;
}
