import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deleteRecord, openStore, putRecord, type LocalStore } from '@freeappstore/sdk/persist';
import type { Chat } from '../dialogue/chat';

// Every chat is saved on this device (IndexedDB, one record per chat). Nothing goes to a server.
type Status = 'loading' | 'ready' | 'unsaved';
type Store = {
  chats: Chat[];
  status: Status;
  save: (chat: Chat) => void;
  remove: (id: string) => void;
};
const Ctx = createContext<Store>({ chats: [], status: 'loading', save: () => {}, remove: () => {} });

const isChat = (v: unknown): v is Chat =>
  typeof v === 'object' && v !== null && typeof (v as Chat).id === 'string' && Array.isArray((v as Chat).messages);

export function ChatsProvider({ children }: { children: ReactNode }) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [status, setStatus] = useState<Status>('loading');
  const store = useRef<LocalStore | null>(null);
  /** Chats saved before the store opened, written once it does. */
  const early = useRef(new Map<string, Chat>());

  useEffect(() => {
    let live = true;
    void openStore({ namespace: 'dialogue', version: 1 }).then(async opened => {
      if (!live) return;
      if (!opened.ok) { setStatus('unsaved'); return; }
      store.current = opened.value;
      for (const c of early.current.values()) void putRecord(opened.value, c.id, c, isChat).then(r => { if (!r.ok) setStatus('unsaved'); });
      early.current.clear();
      const all = (await opened.value.database.getAll('records').catch(() => [])) as unknown[];
      if (!live) return;
      // Chats started before loading finished are kept alongside the stored ones.
      setChats(now => [...now, ...all.filter(isChat).filter(c => !now.some(n => n.id === c.id))]);
      setStatus('ready');
    }).catch(() => { if (live) setStatus('unsaved'); });
    return () => { live = false; };
  }, []);

  const save = useCallback((chat: Chat) => {
    setChats(all => [chat, ...all.filter(c => c.id !== chat.id)]);
    if (!store.current) { early.current.set(chat.id, chat); return; }
    void putRecord(store.current, chat.id, chat, isChat).then(r => { if (!r.ok) setStatus('unsaved'); });
  }, []);
  const remove = useCallback((id: string) => {
    early.current.delete(id);
    setChats(all => all.filter(c => c.id !== id));
    if (store.current) void deleteRecord(store.current, id).then(r => { if (!r.ok) setStatus('unsaved'); });
  }, []);

  const sorted = useMemo(() => [...chats].sort((a, b) => b.updated - a.updated), [chats]);
  const value = useMemo(() => ({ chats: sorted, status, save, remove }), [sorted, status, save, remove]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useChats = () => useContext(Ctx);

export const UNSAVED_NOTE = 'This browser isn’t letting Dialogue save chats on this device, so they will be lost when you close it.';
