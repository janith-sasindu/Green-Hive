import { isAxiosError } from 'axios';
import { apiClient } from './client';
import type { User } from '../types/auth';

export interface AuthRoleOption {
  key: 'farmer' | 'seller' | 'transporter';
  title: string;
  badge: string;
  icon: string;
  description: string;
}

export interface AuthRolesResponse {
  success: boolean;
  roles: AuthRoleOption[];
  vehicleTypes: string[];
  features: {
    googleAuthConfigured: boolean;
    passwordResetEnabled: boolean;
  };
}

export interface AuthSessionUser extends User {
  location?: string;
  avatarLetter?: string;
  authProvider?: 'local' | 'google';
}

export interface LoginResponse {
  success?: boolean;
  token: string;
  user: AuthSessionUser;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  password: string;
  role: 'farmer' | 'seller' | 'transporter';
  vehicleType?: string;
  vehiclePlate?: string;
  emailVerificationToken?: string;
}

export interface GoogleAuthResponse {
  success: boolean;
  token?: string;
  user?: AuthSessionUser;
  isNewUser?: boolean;
  needsRoleSelection?: boolean;
  needsAccountDetails?: boolean;
  googleProfile?: {
    googleId: string;
    email: string;
    name: string;
    avatarUrl: string | null;
  };
}

export function getHomeRouteForRole(role?: string): 'FarmerHome' | 'SellerHome' | 'TransporterHome' {
  const upper = (role || '').toUpperCase();
  if (upper === 'SELLER') return 'SellerHome';
  if (upper === 'TRANSPORTER') return 'TransporterHome';
  return 'FarmerHome';
}

export function isAlreadyRegisteredError(err: unknown): boolean {
  if (isAxiosError(err)) {
    const data = err.response?.data as { alreadyRegistered?: boolean } | undefined;
    return err.response?.status === 409 || Boolean(data?.alreadyRegistered);
  }
  return false;
}

export function extractAuthErrorMessage(err: unknown, fallback: string): string {
  if (isAxiosError(err)) {
    const data = err.response?.data as { message?: string; error?: string } | string | undefined;
    if (typeof data === 'object' && data !== null) {
      if (data.message) return data.message;
      if (data.error) return data.error;
    }
    if (!err.response) {
      return 'Unable to reach the server. Please try again.';
    }
    if (err.response.status === 404) {
      return 'Auth endpoint (/api/auth/google) not found on the backend server yet. Deploy the latest backend to Render or test against your local backend.';
    }
    if (err.response.status === 429) {
      return 'Too many requests to the server right now (HTTP 429). Wait 30–60 seconds (or turn off VPN) and try again.';
    }
    return `${fallback} (HTTP ${err.response.status})`;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export const authApi = {
  async getRoles(): Promise<AuthRolesResponse> {
    const { data } = await apiClient.get<AuthRolesResponse>('/auth/roles');
    return data;
  },

  async sendOtp(email: string): Promise<{
    success: boolean;
    message: string;
    expiresInSeconds?: number;
    resendAfterSeconds?: number;
  }> {
    const { data } = await apiClient.post(
      '/auth/send-otp',
      { email: email.trim().toLowerCase() },
      { timeout: 15000 }
    );
    return data;
  },

  async verifyOtp(
    email: string,
    code: string
  ): Promise<{
    success: boolean;
    message: string;
    emailVerificationToken: string;
  }> {
    const { data } = await apiClient.post(
      '/auth/verify-otp',
      { email: email.trim().toLowerCase(), code: code.trim() },
      { timeout: 15000 }
    );
    return data;
  },

  async register(payload: RegisterPayload): Promise<{ success: boolean; token?: string; user?: AuthSessionUser }> {
    const { data } = await apiClient.post('/auth/register', payload, { timeout: 15000 });
    return data;
  },

  async login(email: string, password: string): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>(
      '/auth/login',
      {
        email: email.trim(),
        password,
      },
      { timeout: 35000 }
    );
    return data;
  },

  async googleAuth(payload: {
    idToken?: string;
    accessToken?: string;
    role?: string;
    intent?: 'login' | 'signup';
    fullName?: string;
    phone?: string;
    location?: string;
    vehicleType?: string;
    vehiclePlate?: string;
  }): Promise<GoogleAuthResponse> {
    const { data } = await apiClient.post<GoogleAuthResponse>('/auth/google', payload, {
      timeout: 15000,
    });
    return data;
  },

  async getMe(): Promise<{ success: boolean; user: AuthSessionUser }> {
    const { data } = await apiClient.get('/auth/me');
    return data;
  },

  async forgotPassword(email: string): Promise<{ success: boolean; message: string; devResetCode?: string }> {
    const { data } = await apiClient.post('/auth/forgot-password', {
      email: email.trim(),
    });
    return data;
  },

  async resetPassword(payload: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<{ success: boolean; message: string }> {
    const { data } = await apiClient.post('/auth/reset-password', {
      email: payload.email.trim(),
      code: payload.code.trim(),
      newPassword: payload.newPassword,
    });
    return data;
  },
};
