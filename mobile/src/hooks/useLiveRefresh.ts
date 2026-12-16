import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

export function useLiveRefresh(refresh: () => Promise<void>) {
  useFocusEffect(useCallback(() => {
    let busy = false;
    const tick = () => {
      if (busy || AppState.currentState === 'background') return;
      busy = true;
      void refresh().finally(() => { busy = false; }).catch(() => {});
    };
    tick();
    const timer = setInterval(tick, 15000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refresh]));
}
