export const FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyAkBK4hvlii8WX-U-aLfzzOAZTP5fPzqp8',
  projectId: 'din-brief-studio',
  storageBucket: 'din-brief-studio.firebasestorage.app',
});

export async function cloudConfig() {
  let emulators = await globalThis.desktopBridge?.cloudTestConfig?.();
  if (!emulators && ['127.0.0.1', 'localhost'].includes(globalThis.location?.hostname)) emulators = globalThis.__DIN_BRIEF_TEST_CLOUD__;
  if (!emulators) return FIREBASE_CONFIG;
  for (const key of ['auth', 'firestore', 'storage']) {
    if (!/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(emulators[key] || '')) throw new Error('Ungültige lokale Testumgebung.');
  }
  return {...FIREBASE_CONFIG, projectId: 'demo-din-brief', storageBucket: 'demo-din-brief.firebasestorage.app', emulators};
}
