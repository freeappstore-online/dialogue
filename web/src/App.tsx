import { useEffect, useRef } from 'react';
import { initApp } from '@freeappstore/sdk';
import { NavBar, Shell } from '@freeappstore/sdk/ui';
import { ChatsProvider, useChats } from './components/chats';
import { ChatView } from './components/ChatView';
import { Finder } from './components/Finder';
import { HEADER_SLOT } from './components/common';
import { Chats, Practice, Settings } from './components/Home';
import { DisplayProvider } from './components/prefs';
import { ScriptView } from './components/ScriptView';
import { scenarioById } from './dialogue/catalog';
import { newId, scripted } from './dialogue/chat';
import { href, navigate, useRoute, type Route } from './route';

export const fas = initApp({ appId: 'dialogue' });

/** A conversation link (#/play/…) opens a new chat at that point, replacing the link in history. */
function Start({ scenarioId, path }: { scenarioId: string; path: string[] }) {
  const { save } = useChats();
  const done = useRef(false); // StrictMode runs effects twice: start one chat, not two
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const now = Date.now();
    const chat = { id: newId(), created: now, updated: now, messages: scripted(scenarioById(scenarioId)!, path, now) };
    save(chat);
    navigate(href.chat(chat.id), true);
  }, [scenarioId, path.join('/')]);
  return null;
}

const NAV = [
  { label: 'Chats', href: `/${href.chats}` },
  { label: 'Practice', href: `/${href.practice}` },
  { label: 'Phrases', href: `/${href.find()}` },
];
/** The top-bar section each screen belongs to. */
const SECTION: Partial<Record<Route['view'], string>> = { chats: href.chats, chat: href.chats, practice: href.practice, script: href.practice, find: href.find() };
const go = (to: string) => navigate(to.replace(/^\//, ''));

function Screen({ route }: { route: Route }) {
  switch (route.view) {
    case 'start': return <Start scenarioId={route.scenarioId} path={route.path} />;
    case 'chat': return <ChatView key={route.chatId} chatId={route.chatId} />;
    case 'script': return <ScriptView scenario={scenarioById(route.scenarioId)!} chatId={route.chatId} />;
    case 'find': return <Finder key={route.chatId ?? ''} chatId={route.chatId} />;
    case 'practice': return <Practice />;
    case 'settings': return <Settings />;
    default: return <Chats />;
  }
}

export default function App() {
  const route = useRoute();
  // Screens start at the top; a chat scrolls itself to its newest message.
  const screen = route.view === 'chat' ? 'chat' : JSON.stringify(route);
  useEffect(() => { if (screen !== 'chat') window.scrollTo(0, 0); }, [screen]);
  // All navigation lives in the Shell's top bar; a screen adds its own buttons there through HeaderActions.
  // The chat pins its composer to the bottom, so it carries the status bar inside that dock.
  return <DisplayProvider><ChatsProvider>
    <Shell app={fas} appName="Dialogue" nav={NAV} onNavigate={go} profileHref={`/${href.settings}`} headerAppearance={false}
      renderNav={() => <NavBar items={NAV} currentPath={`/${SECTION[route.view] ?? ''}`} onNavigate={go} />}
      headerActions={<div id={HEADER_SLOT} className="screen-actions" />} statusBar={route.view !== 'chat'}>
      <Screen route={route} />
    </Shell>
  </ChatsProvider></DisplayProvider>;
}
