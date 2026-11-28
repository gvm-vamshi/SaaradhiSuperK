'use client';

// Runs only inside the Capacitor Android app (no-op in a normal browser).
// - Handles the Android back button (go to previous screen; exit only at root)
// - Requests notification permission and registers for FCM
// - Saves the device token to /api/push/register
// - Deep-links when a notification is tapped (data.path)
import { useEffect } from 'react';

export function NativeBridge() {
  useEffect(() => {
    let cleanup = () => {};

    (async () => {
      const { Capacitor } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) return; // browser → do nothing

      const { App } = await import('@capacitor/app');
      const { PushNotifications } = await import('@capacitor/push-notifications');

      // --- Android back button: previous screen, exit only from the root ---
      const backSub = await App.addListener('backButton', () => {
        // On the SP home there is nothing to go back to → exit.
        const atRoot = window.location.pathname === '/sp' || window.location.pathname === '/';
        if (!atRoot && window.history.length > 1) window.history.back();
        else App.exitApp();
      });

      // --- Push: permission → register → save token ---
      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
        perm = await PushNotifications.requestPermissions();
      }
      if (perm.receive === 'granted') {
        await PushNotifications.register();
      }

      const regSub = await PushNotifications.addListener('registration', async (token) => {
        try {
          await fetch('/api/push/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token.value, platform: 'android' }),
          });
        } catch { /* will retry on next app open */ }
      });

      // Tapped a notification → deep link to its screen.
      const tapSub = await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const path = action?.notification?.data?.path;
        if (path && typeof path === 'string') window.location.href = path;
      });

      cleanup = () => { backSub.remove(); regSub.remove(); tapSub.remove(); };
    })();

    return () => cleanup();
  }, []);

  return null;
}
