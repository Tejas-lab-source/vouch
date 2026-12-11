// @ts-check
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { WEB_URL } from '../config/index.js';
import { captchaPage, parseCaptchaMessage } from '../lib/captcha-page.js';
import { subscribeCaptcha } from '../lib/captcha.js';

/**
 * Runs Cloudflare Turnstile for the pending captcha request (shared/lib/captcha.js). Mounted
 * once at the app root. The web view loads the page on the web app's origin, a hostname the
 * widget allows, and stays invisible unless Cloudflare asks for a click.
 */
export function CaptchaHost() {
  const [request, setRequest] = useState(
    /** @type {import('../lib/captcha.js').CaptchaRequest | null} */ (null),
  );
  const [visible, setVisible] = useState(false);
  useEffect(
    () =>
      subscribeCaptcha((next) => {
        setRequest(next);
        setVisible(false);
      }),
    [],
  );
  if (!request) return null;
  return (
    <View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.box, visible ? styles.shown : styles.hidden]}
    >
      <WebView
        key={request.id}
        originWhitelist={['*']}
        source={{ html: captchaPage(request.siteKey), baseUrl: WEB_URL }}
        javaScriptEnabled
        style={styles.view}
        onMessage={(event) => {
          const message = parseCaptchaMessage(event.nativeEvent.data);
          if (message?.type === 'token') request.resolve(message.token);
          else if (message?.type === 'error')
            request.reject(new Error(`captcha failed (${message.code})`));
          else if (message?.type === 'interactive') setVisible(true);
        }}
        onError={() => request.reject(new Error('captcha page failed to load'))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 48,
    height: 80,
    alignItems: 'center',
  },
  shown: { opacity: 1 },
  hidden: { opacity: 0 },
  view: { width: 320, height: 80, backgroundColor: 'transparent' },
});
