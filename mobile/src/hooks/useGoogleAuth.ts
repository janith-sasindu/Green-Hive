import { useEffect, useRef } from 'react';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';

WebBrowser.maybeCompleteAuthSession();

export interface GoogleTokens {
  idToken?: string;
  accessToken?: string;
}

interface UseGoogleAuthOptions {
  onSuccess: (tokens: GoogleTokens) => void | Promise<void>;
  onError?: (message: string) => void;
}

/**
 * Shared Expo Google OAuth hook used by LoginScreen and CreateAccountScreen.
 */
export function useGoogleAuth({ onSuccess, onError }: UseGoogleAuthOptions) {
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId,
    androidClientId,
    ...(iosClientId ? { iosClientId } : {}),
  });

  useEffect(() => {
    if (!response) return;

    if (response.type === 'success') {
      const idToken =
        response.authentication?.idToken ??
        (typeof response.params?.id_token === 'string' ? response.params.id_token : undefined);
      const accessToken =
        response.authentication?.accessToken ??
        (typeof response.params?.access_token === 'string'
          ? response.params.access_token
          : undefined);

      if (!idToken && !accessToken) {
        onErrorRef.current?.('Google did not return an authentication token.');
        return;
      }

      void onSuccessRef.current({ idToken, accessToken });
      return;
    }

    if (response.type === 'error') {
      onErrorRef.current?.(
        response.error?.message || 'Google authentication failed. Please try again.'
      );
    }
  }, [response]);

  return {
    isConfigured: Boolean(webClientId || androidClientId),
    isReady: Boolean(request),
    promptGoogleAuth: () => promptAsync(),
  };
}
