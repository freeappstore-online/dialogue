import { useEffect, useState } from 'react';
import { scenarioById } from './dialogue/catalog';
import { walk } from './dialogue/model';

// App-owned route state lives in the hash, so a chat survives a trip to the Shell's Profile
// screen (which returns to the full URL). Chats themselves are saved on the device.
export type Route =
  | { view: 'chats' }
  | { view: 'practice' }
  | { view: 'chat'; chatId: string }
  /** Starts a new chat with a scenario, already at the node the path leads to. */
  | { view: 'start'; scenarioId: string; path: string[] }
  | { view: 'script'; scenarioId: string; chatId?: string }
  | { view: 'find'; chatId?: string }
  | { view: 'settings' };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseRoute(hash: string): Route {
  const [view, a, ...rest] = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const scenario = scenarioById(a);
  if (view === 'play' && scenario) return { view: 'start', scenarioId: scenario.id, path: walk(scenario, rest).path };
  if (view === 'chat' && a && ID.test(a)) return { view, chatId: a };
  if (view === 'script' && scenario) return { view, scenarioId: scenario.id, ...(rest[0] && ID.test(rest[0]) ? { chatId: rest[0] } : {}) };
  if (view === 'find') return a && ID.test(a) ? { view, chatId: a } : { view };
  if (view === 'practice' || view === 'settings') return { view };
  return { view: 'chats' };
}

export const href = {
  chats: '#/',
  practice: '#/practice',
  settings: '#/settings',
  chat: (chatId: string) => `#/chat/${chatId}`,
  play: (scenarioId: string, path: string[] = []) => ['#/play', scenarioId, ...path].join('/'),
  script: (scenarioId: string, chatId?: string) => (chatId ? `#/script/${scenarioId}/${chatId}` : `#/script/${scenarioId}`),
  /** The phrase finder; from a chat, so it suggests what fits there and Back returns to it. */
  find: (chatId?: string) => (chatId ? `#/find/${chatId}` : '#/find'),
};

export function navigate(to: string, replace = false): void {
  if (replace) window.location.replace(to);
  else window.location.hash = to;
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return parseRoute(hash);
}
