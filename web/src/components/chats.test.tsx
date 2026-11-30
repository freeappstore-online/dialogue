// @vitest-environment happy-dom
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Chat } from '../dialogue/chat';
import { ChatsProvider, useChats } from './chats';

// The device store opens only when the test says so.
const opening = vi.hoisted(() => { let open!: (v: unknown) => void; return { promise: new Promise(r => { open = r; }), open: (v: unknown) => open(v) }; });
const put = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('@freeappstore/sdk/persist', () => ({ openStore: () => opening.promise, putRecord: put, deleteRecord: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('a chat saved before the device store opens is written once it does', async () => {
  const chat: Chat = { id: 'early', created: 1, updated: 1, messages: [] };
  function Save() { const { save } = useChats(); useEffect(() => save(chat), []); return null; }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<ChatsProvider><Save /></ChatsProvider>));
  expect(put).not.toHaveBeenCalled();
  const store = { database: { getAll: async () => [] } };
  await act(async () => opening.open({ ok: true, value: store }));
  expect(put).toHaveBeenCalledWith(store, 'early', chat, expect.any(Function));
  act(() => root.unmount());
});
