/** Demo Firebase config for the local emulators; imported before the Firebase SDK initializes. */
const DEMO_ENV: Record<string, string> = {
  NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key',
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'demo-opentree.firebaseapp.com',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-opentree',
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'demo-opentree.appspot.com',
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '0',
  NEXT_PUBLIC_FIREBASE_APP_ID: 'demo-app',
  NEXT_PUBLIC_FIREBASE_USE_EMULATORS: 'true',
};

for (const [key, value] of Object.entries(DEMO_ENV)) process.env[key] ??= value;
