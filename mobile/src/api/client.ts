import axios, { isAxiosError } from 'axios';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Dynamically resolves backend API base URL for physical devices (via Expo Go), emulators, and web.
 */
const getBaseUrl = (): string => {
  // If explicitly pointing to a remote cloud server (e.g. Render / Heroku / AWS), use it
  if (
    process.env.EXPO_PUBLIC_API_URL &&
    !process.env.EXPO_PUBLIC_API_URL.includes('localhost') &&
    !process.env.EXPO_PUBLIC_API_URL.includes('127.0.0.1')
  ) {
    return process.env.EXPO_PUBLIC_API_URL;
  }

  // On physical mobile devices (Expo Go / standalone), 'localhost' points to the phone itself.
  // Extract your computer's local Wi-Fi IP automatically from Expo Constants.
  if (Platform.OS !== 'web') {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const hostIp = hostUri.split(':')[0];
      if (Platform.OS === 'android' && ['localhost', '127.0.0.1'].includes(hostIp)) {
        return 'http://10.0.2.2:5000/api';
      }
      return `http://${hostIp}:5000/api`;
    }
  }

  // Default for Web / Local browser
  return Platform.OS === 'android' ? 'http://10.0.2.2:5000/api' : 'http://localhost:5000/api';
};

export const resolvedBaseUrl = getBaseUrl();
export const getSocketBaseUrl = (): string => resolvedBaseUrl.replace(/\/api\/?$/, '');
export const resolveProductImage = (uri?: string | null) =>
  uri?.startsWith('/farmer/products/') ? resolvedBaseUrl.replace(/\/$/, '') + uri : uri || undefined;

type SessionUser = import('../types/auth').User & { location?: string; avatarLetter?: string };
type SessionListener = (user: SessionUser | null, token: string | null) => void;
let sessionUser: SessionUser | null = null;
let sessionToken: string | null = null;
const sessionListeners = new Set<SessionListener>();

export const setSession = (user: SessionUser | null, token: string | null) => {
  sessionUser = user;
  sessionToken = token;
  sessionListeners.forEach((listener) => listener(user, token));
};
export const getActiveUser = () => sessionUser;
export const getAuthToken = () => sessionToken;
export const subscribeSession = (listener: SessionListener) => {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
};

export function authenticatedFetch(input: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (sessionToken) headers.set('Authorization', 'Bearer ' + sessionToken);
  return fetch(input, { ...init, headers });
}

console.log('🌐 Mobile API Base URL:', resolvedBaseUrl);

// API Base Client Configuration
export const apiClient = axios.create({
  baseURL: resolvedBaseUrl,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor to attach Authorization Bearer JWT token
apiClient.interceptors.request.use((config) => {
  const token = sessionToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError(error)) return fallback;
  const status = error.response?.status;
  const data: unknown = error.response?.data;
  if (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string') {
    return data.message;
  }
  if (status === 404) return 'This feature is unavailable on the current server version.';
  if (status === 413) return 'The upload exceeds the server size limit.';
  if (status === 429) return 'Too many requests to the server right now. Please wait 30–60 seconds and try again.';
  if (status && status >= 500) return 'The server could not complete the request. Try again shortly.';
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'The request timed out. Please try again.';
  if (!error.response) return 'Unable to reach Green Hive. Check your connection and try again.';
  return fallback;
}
