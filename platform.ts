import { Capacitor } from '@capacitor/core';

export const isNativeApp = Capacitor.isNativePlatform();
export const isDesktopApp = navigator.userAgent.includes('Electron');

// The installed phone app has no server of its own: it talks to the hosted one.
const SERVER = isNativeApp
  ? String(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')
  : '';

export function apiUrl(path: string): string {
  return SERVER && path.startsWith('/') ? `${SERVER}${path}` : path;
}

export function wsUrl(path: string): string {
  if (SERVER) return `${SERVER.replace(/^http/, 'ws')}${path}`;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}

if (isNativeApp) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      // Updates come from the store, not from the web version check.
      if (input.startsWith('/api/app-version')) {
        return Promise.resolve(new Response('{}', { status: 404 }));
      }
      const headers = new Headers(init?.headers);
      headers.set('X-Requested-With', 'XMLHttpRequest');
      return nativeFetch(apiUrl(input), { ...init, headers, credentials: 'include' });
    }
    return nativeFetch(input, init);
  };
}
