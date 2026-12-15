import { useEffect } from 'react';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export const usePushNotifications = () => {
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    if (!accessToken) return;

    void registerForPushNotificationsAsync().then((pushToken) => {
      if (pushToken) {
        api.post('/users/push-token', { token: pushToken }).catch(() => {
          // Silent fallback if push endpoint is pending backend handler
        });
      }
    });
  }, [accessToken]);

  async function registerForPushNotificationsAsync(): Promise<string | null> {
    if (!Device.isDevice) return null;

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    try {
      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ??
        Constants.expoConfig?.extra?.easProjectId ??
        Constants.easConfig?.projectId;
      const pushToken = (
        await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
      ).data;

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'default',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#C4572E',
        });
      }

      return pushToken;
    } catch {
      return null;
    }
  }
};
