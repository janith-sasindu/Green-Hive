import axios from 'axios';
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
type SessionUser = import('../types/auth').User & { location?: string; avatarLetter?: string };
let sessionUser: SessionUser | null = null;
let sessionToken: string | null = null;

export const setSession = (user: SessionUser | null, token: string | null) => {
  sessionUser = user;
  sessionToken = token;
};
export const getActiveUser = () => sessionUser;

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
