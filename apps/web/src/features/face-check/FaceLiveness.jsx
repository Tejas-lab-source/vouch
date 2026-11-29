// @ts-check
import { FaceLivenessDetectorCore } from '@aws-amplify/ui-react-liveness';
import '@aws-amplify/ui-react/styles.css';

/**
 * The AWS Face Liveness check (oval and light challenge), loaded only on the verification
 * routes (lazy chunk, ADR 0032). The stream uses the server's 15-minute credentials, allowed
 * only to stream this check: no Cognito, no long-lived key in the browser.
 * @param {{
 *   start: { sessionId: string, credentials: { region: string, accessKeyId: string, secretAccessKey: string, sessionToken: string, expiration: string } },
 *   onDone: () => void,
 *   onError: (error: unknown) => void,
 * }} props
 */
export default function FaceLiveness({ start, onDone, onError }) {
  const { credentials } = start;
  return (
    <FaceLivenessDetectorCore
      sessionId={start.sessionId}
      region={credentials.region}
      onAnalysisComplete={async () => onDone()}
      onError={(error) => onError(error)}
      config={{
        credentialProvider: async () => ({
          accessKeyId: credentials.accessKeyId,
          secretAccessKey: credentials.secretAccessKey,
          sessionToken: credentials.sessionToken,
          expiration: new Date(credentials.expiration),
        }),
      }}
    />
  );
}
