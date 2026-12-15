import { useEffect, useRef } from 'react';
import { Alert, Platform } from 'react-native';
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

export function showAuthAlert(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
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

  // Provide a non-undefined fallback so expo-auth-session's invariantClientId
  // never crashes render on iOS or when Metro hasn't reloaded .env yet.
  const fallbackClientId = webClientId || androidClientId || iosClientId || 'unconfigured';
  const hasPlatformClientId = Boolean(
    Platform.select({
      ios: iosClientId || webClientId,
      android: androidClientId || webClientId,
      default: webClientId,
    })
  );

  const webRedirectUri =
    Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : undefined;

  const [request, response, promptAsync] = Google.useAuthRequest({
    clientId: fallbackClientId,
    webClientId: webClientId || fallbackClientId,
    androidClientId: androidClientId || fallbackClientId,
    iosClientId: iosClientId || fallbackClientId,
    ...(webRedirectUri ? { redirectUri: webRedirectUri } : {}),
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

  const promptGoogleAuth = async () => {
    if (!hasPlatformClientId) {
      onErrorRef.current?.(
        'Google Sign-In is not configured for this platform yet. Check mobile/.env and restart Expo with "npx expo start -c".'
      );
      return;
    }

    if (!request) {
      onErrorRef.current?.('Google Sign-In is still loading. Please try again in a moment.');
      return;
    }

    try {
      const result = await promptAsync();
      if (result.type === 'error') {
        onErrorRef.current?.(
          result.error?.message || 'Google authentication failed. Please try again.'
        );
      } else if (result.type === 'locked') {
        onErrorRef.current?.('Another Google sign-in window is already open.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open Google sign-in.';
      if (msg.toLowerCase().includes('popup') || msg.toLowerCase().includes('blocked')) {
        onErrorRef.current?.(
          'Your browser blocked the Google sign-in popup. Allow popups for this site and click Continue with Google again.'
        );
        return;
      }
      onErrorRef.current?.(msg);
    }
  };

  return {
    isConfigured: hasPlatformClientId,
    isReady: Boolean(request),
    promptGoogleAuth,
  };
}
