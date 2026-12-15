'use client';

// Runs only inside the Capacitor Android app (no-op in a normal browser).
// - Handles the Android back button (go to previous screen; exit only at root)
// - Requests notification permission, creates the alert channel, registers for FCM
// - Saves the device token to /api/push/register
// - On notification tap: records the open (/api/push/opened) then deep-links (data.path)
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
        const atRoot = window.location.pathname === '/sp' || window.location.pathname === '/';
        if (!atRoot && window.history.length > 1) window.history.back();
        else App.exitApp();
      });

      // --- Push: permission → channel → register → save token ---
      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
        perm = await PushNotifications.requestPermissions();
      }
      if (perm.receive === 'granted') {
        try {
          await PushNotifications.createChannel({
            id: 'mitra_default',
            name: 'Mitra alerts',
            description: 'Ticket replies, campaigns and updates',
            importance: 5,
            visibility: 1,
            sound: 'default',
            vibration: true,
          });
        } catch { /* channel already exists */ }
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

      // Tapped a notification → record the open, then deep link to its screen.
      const tapSub = await PushNotifications.addListener('pushNotificationActionPerformed', async (action) => {
        const data = action?.notification?.data || {};
        const logId = data.log_id;
        const path = data.path;
        if (logId && typeof logId === 'string') {
          try {
            await Promise.race([
              fetch('/api/push/opened', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ log_id: logId }),
                keepalive: true,
              }),
              new Promise(r => setTimeout(r, 1500)), // never delay navigation for long
            ]);
          } catch { /* tracking must never block the tap */ }
        }
        if (path && typeof path === 'string') window.location.href = path;
      });

      cleanup = () => { backSub.remove(); regSub.remove(); tapSub.remove(); };
    })();

    return () => cleanup();
  }, []);

  return null;
}
