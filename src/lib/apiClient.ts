import { auth } from './firebase';

// Session token is kept strictly in JS memory (never localStorage or sessionStorage).
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

const API_BASE_URL = (import.meta.env.VITE_STREAMX_API_BASE_URL as string | undefined)?.trim().replace(/\\/+$/, '') || '';

export function apiUrl(input: string): string {
  if (!input.startsWith('/api/')) return input;
  return API_BASE_URL ? `${API_BASE_URL}${input}` : input;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);

  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  } else {
    await auth.authStateReady();
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${idToken}`);
    }
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(apiUrl(input), { ...init, headers });
}
