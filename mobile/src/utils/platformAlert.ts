import { Alert, Platform } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { setSession } from '../api/client';

/**
 * Displays an informational alert dialog on both native and Expo Web.
 */
export function showAlert(title: string, message?: string): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}

interface ConfirmActionOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

/**
 * Displays a confirmation prompt on both native (Alert.alert) and Expo Web (window.confirm).
 */
export function confirmAction({
  title,
  message,
  confirmText = 'OK',
  cancelText = 'Cancel',
  destructive = false,
  onConfirm,
}: ConfirmActionOptions): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: cancelText, style: 'cancel' },
    {
      text: confirmText,
      style: destructive ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}

/**
 * Clears the active auth session and resets root navigation back to the auth stack.
 */
export function performSignOut(navigation: any, targetRoute: 'Welcome' | 'Login' = 'Welcome'): void {
  setSession(null, null);

  let rootNav = navigation;
  while (rootNav?.getParent && rootNav.getParent()) {
    rootNav = rootNav.getParent();
  }

  if (rootNav?.dispatch) {
    rootNav.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [{ name: targetRoute }],
      })
    );
    return;
  }

  if (navigation?.reset) {
    navigation.reset({
      index: 0,
      routes: [{ name: targetRoute }],
    });
    return;
  }

  navigation?.navigate?.(targetRoute);
}
