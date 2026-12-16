import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'طير السعد',
  slug: 'tayralsaad',
  scheme: 'tayralsaad',
  version: '1.0.4',
  icon: './assets/icon.png',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#F8F3EA',
  splash: {
    image: './assets/splash.png',
    backgroundColor: '#F8F3EA',
    resizeMode: 'contain',
  },
  newArchEnabled: true,
  platforms: ['ios', 'android'],
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    'expo-notifications',
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        backgroundColor: '#F8F3EA',
        imageWidth: 200,
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission:
          'Tayr Al-Saad uses the camera to scan pre-printed QR/Barcode parcel stickers.',
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Tayr Al-Saad uses your location to set pickup and drop-off pins on the map.',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Tayr Al-Saad needs photo access for delivery proof uploads.',
        cameraPermission: 'Tayr Al-Saad uses the camera for pickup and delivery photos.',
      },
    ],
  ],
  extra: {
    eas: {
      projectId: '7ba2aea9-1abd-444a-9c2c-9a1447a96941',
    },
    apiUrl:
      process.env.EXPO_PUBLIC_API_URL ??
      (process.env.NODE_ENV !== 'production'
        ? 'http://127.0.0.1:4000/api/v1'
        : 'https://tayeralsaad2-qxsugap6.b4a.run/api/v1'),
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? '',
    easProjectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? '7ba2aea9-1abd-444a-9c2c-9a1447a96941',
    webPublicUrl:
      process.env.EXPO_PUBLIC_WEB_URL ??
      (process.env.NODE_ENV !== 'production' ? 'http://localhost:5173' : 'https://tayeralsaad.vercel.app'),
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'iq.utu.tayralsaad',
    buildNumber: '6',
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'iq.utu.tayralsaad',
    versionCode: 7,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#0F172A',
    },
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          {
            scheme: 'https',
            host: 'tayeralsaad.vercel.app',
            pathPrefix: '/track',
          },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
};

export default config;
