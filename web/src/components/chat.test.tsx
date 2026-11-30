// @vitest-environment happy-dom
import { act, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scenarioById } from '../dialogue/catalog';
import { scripted, type Chat } from '../dialogue/chat';
import { ChatsProvider, useChats } from './chats';
import { ChatView } from './ChatView';
import { HEADER_SLOT } from './common';
import { DisplayProvider } from './prefs';
import { Finder } from './Finder';
import { Chats } from './Home';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  // No audio device and no speech recognition: everything must still work.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('no audio'));
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); window.location.hash = ''; vi.restoreAllMocks(); });

function Seed({ chat, children }: { chat: Chat; children: ReactNode }) {
  const { chats, save } = useChats();
  useEffect(() => { save(chat); }, []);
  return chats.some(c => c.id === chat.id) ? children : null;
}
// The Shell's top bar holds the slot screens put their buttons in.
const wrap = (el: ReactNode) => <DisplayProvider><ChatsProvider><div id={HEADER_SLOT} />{el}</ChatsProvider></DisplayProvider>;
const render = async (el: ReactNode) => { await act(async () => root.render(wrap(el))); };
/** A chat started with a scenario (optionally already along a path), as the Practice tiles do. */
const open = async (scenarioId: string, path: string[] = [], at = 0) => {
  const chat: Chat = { id: 'c1', created: 1, updated: 1, messages: scripted(scenarioById(scenarioId)!, path, at) };
  await render(<Seed chat={chat}><ChatView chatId="c1" /></Seed>);
};
const button = (text: string | RegExp) => [...host.querySelectorAll('button')].find(b => (typeof text === 'string' ? b.textContent?.includes(text) : text.test(b.textContent ?? '')))!;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); };
const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const options = () => [...host.querySelectorAll('.reply-option')].map(b => b.textContent);
/** Visible characters, without the pinyin shown above them. */
const zhText = (el: Element | null) => { const c = el!.cloneNode(true) as Element; c.querySelectorAll('rt, .pinyin-line').forEach(r => r.remove()); return c.textContent ?? ''; };
const bubbles = () => [...host.querySelectorAll('.bubble-row:not(:has(.typing))')].map(r => `${r.classList.contains('you') ? 'you' : 'them'}:${zhText(r.querySelector('.bubble-zh, .bubble-text'))}`);
const setDisplay = (d: object) => localStorage.setItem('dialogue:display', JSON.stringify(d));
const type = async (text: string) => {
  const box = host.querySelector<HTMLTextAreaElement>('#msg')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
};

it('a suggested reply goes straight into the thread, and they answer from the script', async () => {
  await open('restaurant-ordering');
  expect(bubbles()).toEqual(['them:请问您想点什么？']);
  expect(options()).toEqual(['I would like a bowl of noodles', 'I would like fried rice', 'What do you recommend?', 'Could I have another minute?']);
  await click(button('What do you recommend?'));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(bubbles()).toEqual(['them:请问您想点什么？', 'you:你们有什么推荐？']);
  await wait(800);
  expect(bubbles().at(-1)).toBe('them:我们的招牌菜是红烧肉。');
  expect(options()).toContain('Is it spicy?');
  expect(document.activeElement?.id).toBe('msg');
});

it('you can type anything at any time, as yourself or as them, without losing the suggestions', async () => {
  await open('restaurant-ordering');
  const before = options();
  await type('我先喝点水。');
  expect(bubbles().at(-1)).toBe('you:我先喝点水。');
  // After you speak, the composer speaks as them; you can switch back any time.
  expect(host.querySelector('.as-btn')?.textContent).toBe('Waiter');
  await type('好的，马上来。');
  expect(bubbles().slice(-2)).toEqual(['you:我先喝点水。', 'them:好的，马上来。']);
  expect(host.querySelectorAll('.bubble-row.them .bubble-speaker')[1]?.textContent).toBe('Waiter');
  expect(options()).toEqual(before);
});

it('typing a suggestion’s exact Mandarin follows the script', async () => {
  setDisplay({ autoReply: false });
  await open('restaurant-ordering');
  await type('你们有什么推荐？');
  expect(host.querySelector('.suggest-head')?.textContent).toContain('Waiter’s next line');
  await click(host.querySelector('.reply-option.them')!);
  expect(bubbles().at(-1)).toBe('them:我们的招牌菜是红烧肉。');
});

it('repairs stay on the same turn with the same suggestions', async () => {
  await open('restaurant-ordering');
  const before = options();
  await click(button(/^Help$/));
  await click(button('Could you say it a different way?'));
  await wait(800);
  expect(zhText(host.querySelector('.thread'))).toContain('您决定好要吃什么了吗？');
  expect(options()).toEqual(before);
});

it('asking for English reveals the meaning when it is hidden', async () => {
  setDisplay({ meaning: false });
  await open('directions-subway');
  expect(host.querySelector('.bubble .meaning')).toBeNull();
  await click(button(/^Help$/));
  await click(button('Could you say that in English?'));
  expect(host.querySelector('.bubble .meaning')?.textContent).toBe('Where are you going?');
});

it('says so when no alternate wording exists', async () => {
  await open('restaurant-ordering', ['recommend', 'spicy']);
  await click(button(/^Help$/));
  await click(button("I don't understand"));
  expect(host.textContent).toContain('No other wording is prepared');
});

it('an ending carries on with the next conversation in the same chat', async () => {
  await open('restaurant-arrival', ['two', 'window', 'tea', 'green']);
  expect(host.querySelector('.end-card')?.textContent).toContain('next, order your food');
  await click(button('Next: Ordering food and drinks'));
  expect(bubbles().at(-1)).toBe('them:请问您想点什么？');
  expect(options()).toContain('What do you recommend?');
  expect(bubbles()).toHaveLength(10);
});

it('undo removes the last message and the suggestions follow', async () => {
  setDisplay({ autoReply: false });
  await open('restaurant-ordering');
  await click(button('What do you recommend?'));
  expect(options()).toHaveLength(1);
  await click(host.querySelector('[aria-label="Chat menu"]')!);
  await click(button('Undo last message'));
  expect(bubbles()).toEqual(['them:请问您想点什么？']);
  expect(options()).toHaveLength(4);
});

it('every display option is respected', async () => {
  setDisplay({ pinyin: 'below', playThem: false, playYou: false, size: 'xl', bold: true });
  await open('restaurant-ordering', ['recommend']);
  expect(host.querySelector('ruby')).toBeNull();
  expect(host.querySelector('.bubble-row.you .pinyin-line')?.textContent).toBe('Nǐmen yǒu shénme tuījiàn?');
  expect(host.querySelector('.bubble [aria-label^="Play"]')).toBeNull();
  expect(document.documentElement.dataset.zhSize).toBe('xl');
  expect(document.documentElement.dataset.zhWeight).toBe('bold');
});

it('suggestions show Mandarin only when asked to', async () => {
  await open('restaurant-ordering');
  expect(host.querySelector('.reply-option.you .option-zh')).toBeNull();
  await click(host.querySelector('[aria-label="Chat menu"]')!);
  await click([...host.querySelectorAll('label')].find(l => l.textContent?.includes('Mandarin on suggested replies'))!.querySelector('input')!);
  expect(host.querySelector('.reply-option.you .option-zh')?.textContent).toBe('我想要一碗面条。');
});

it('changing a setting in the menu updates the chat live', async () => {
  await open('restaurant-ordering');
  expect(host.querySelector('.bubble ruby')).not.toBeNull();
  await click(host.querySelector('[aria-label="Chat menu"]')!);
  await click(host.querySelector('button[aria-pressed][aria-label="No pinyin"]')!);
  expect(host.querySelector('.bubble ruby')).toBeNull();
  expect(JSON.parse(localStorage.getItem('dialogue:display')!).pinyin).toBe('off');
});

it('a chat started just now plays its opening line; a reopened one plays nothing', async () => {
  const spy = vi.mocked(HTMLMediaElement.prototype.play);
  await open('restaurant-ordering', [], 0);
  expect(spy).not.toHaveBeenCalled();
  act(() => root.unmount());
  root = createRoot(host);
  await open('restaurant-ordering', [], Date.now());
  expect(spy).toHaveBeenCalled();
});

it('sent replies can be played too, and pinyin sits above each character', async () => {
  await open('restaurant-ordering', ['recommend']);
  const mine = host.querySelector('.bubble-row.you')!;
  const ruby = [...mine.querySelectorAll('ruby:not(.punct)')].map(r => [r.firstChild?.textContent, r.querySelector('rt')?.textContent]);
  expect(ruby.slice(0, 3)).toEqual([['你', 'nǐ'], ['们', 'men'], ['有', 'yǒu']]);
  const spy = vi.mocked(HTMLMediaElement.prototype.play);
  spy.mockClear();
  await click(mine.querySelector('[aria-label="Play my message: What do you recommend?"]')!);
  expect(spy).toHaveBeenCalled();
});

it('speed and pauses between words follow the settings', async () => {
  setDisplay({ speed: 0.8, pause: 600, autoplay: false });
  const play = vi.mocked(HTMLMediaElement.prototype.play);
  await open('restaurant-arrival');
  const srcs: string[] = [];
  const rates: number[] = [];
  play.mockImplementation(function (this: HTMLMediaElement) {
    srcs.push(this.src); rates.push(this.playbackRate);
    const el = this;
    queueMicrotask(() => el.dispatchEvent(new Event('ended')));
    return Promise.resolve();
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await click(host.querySelector('.bubble-row.them [aria-label^="Play:"]')!);
    await act(async () => { for (let i = 0; i < 6; i++) { await vi.advanceTimersByTimeAsync(600); } });
    // 欢迎光临！请问几位？ → 欢迎 · 光临 · 请问 · 几 · 位, one clip each, 600 ms apart, at 0.8×
    expect(srcs).toHaveLength(5);
    expect(srcs.every(src => src.includes('/audio/words/'))).toBe(true);
    expect(rates.every(r => r === 0.8)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it('with pauses off, a line plays as one recording at the chosen speed', async () => {
  setDisplay({ speed: 1.2, pause: 0, autoplay: false });
  await open('restaurant-arrival');
  const p = vi.mocked(HTMLMediaElement.prototype.play);
  p.mockClear();
  await click(host.querySelector('.bubble-row.them [aria-label^="Play:"]')!);
  const el = p.mock.contexts[0] as HTMLMediaElement;
  expect(el.src).toContain('/audio/zh/');
  expect(el.playbackRate).toBe(1.2);
});

it('the chat list shows each saved chat with its latest message', async () => {
  const chat: Chat = { id: 'c1', created: 1, updated: 1, messages: scripted(scenarioById('hotel-checkin')!, ['booked']) };
  await render(<Seed chat={chat}><Chats /></Seed>);
  const row = host.querySelector('.chat-list a')!;
  expect(row.getAttribute('href')).toBe('#/chat/c1');
  expect(row.textContent).toContain('Checking in at a hotel');
  expect(row.querySelector('.chat-preview')?.textContent).toBe('Receptionist: 好的，请出示一下您的护照。');
});

it('the phrase finder suggests for the chat and returns to it', async () => {
  const chat: Chat = { id: 'c1', created: 1, updated: 1, messages: scripted(scenarioById('directions-subway')!) };
  await render(<Seed chat={chat}><Finder chatId="c1" /></Seed>);
  expect(host.querySelector('.context-chip')?.getAttribute('href')).toBe('#/chat/c1');
  expect(host.textContent).toContain('Likely right now');
  const input = host.querySelector<HTMLInputElement>('#find-q')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'exit');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(host.querySelector('.list-row')!);
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Replies you can use');
});

const menu = async (row: number) => click(host.querySelectorAll('.bubble-row')[row].querySelector('[aria-label="Message options"]')!);
const editTo = async (text: string, key = 'Enter') => {
  const box = host.querySelector<HTMLTextAreaElement>('.edit-box textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
};

it('any message can be edited in place; the suggestions follow what remains', async () => {
  setDisplay({ autoReply: false });
  await open('restaurant-ordering', ['recommend']);
  await menu(1);
  await click(button('Edit'));
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector<HTMLTextAreaElement>('.edit-box textarea')?.value).toBe('你们有什么推荐？');
  await editTo('我要一碗牛肉面。');
  expect(bubbles()).toEqual(['them:请问您想点什么？', 'you:我要一碗牛肉面。', 'them:我们的招牌菜是红烧肉。']);
  expect(options()).toContain('Is it spicy?'); // their scripted line still sets the turn
  await menu(2);
  await click(button('Edit'));
  await editTo('不会写', 'Escape');
  expect(bubbles().at(-1)).toBe('them:我们的招牌菜是红烧肉。');
});

it('a deleted message can be brought back', async () => {
  await open('restaurant-ordering', ['recommend']);
  await menu(2);
  await click(button('Delete'));
  expect(bubbles()).toHaveLength(2);
  expect(host.querySelector('.suggest-head')?.textContent).toContain('Waiter’s next line');
  await click(button('Undo'));
  expect(bubbles().at(-1)).toBe('them:我们的招牌菜是红烧肉。');
  expect(options()).toContain('Is it spicy?');
});

it('a message can move to the other side', async () => {
  await open('restaurant-ordering');
  await type('你好！');
  await menu(1);
  await click(button('Make it Waiter’s'));
  expect(bubbles()).toEqual(['them:请问您想点什么？', 'them:你好！']);
  expect(host.querySelectorAll('.bubble-row')[1].querySelector('.bubble-speaker')).toBeNull(); // same speaker continues
});

// #17
it('their answer to a Help phrase shows them typing, and what you send next replaces it', async () => {
  await open('restaurant-ordering');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); // the reply delay, independent of machine speed
  try {
    await click(button(/^Help$/));
    await click(button('Could you say it a different way?'));
    expect(host.querySelector('.typing')).not.toBeNull();
    await type('等一下');
    expect(host.querySelector('.typing')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(bubbles().at(-1)).toBe('them:等一下'); // the cancelled answer never lands after it
    expect(zhText(host.querySelector('.thread'))).not.toContain('您决定好要吃什么了吗？');
  } finally {
    vi.useRealTimers();
  }
});

it('a message’s options close on Escape or a tap elsewhere', async () => {
  await open('restaurant-ordering');
  await menu(0);
  expect(host.querySelector('.msg-menu')).not.toBeNull();
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(host.querySelector('.msg-menu')).toBeNull();
  await menu(0);
  await act(async () => { host.querySelector('.thread')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
  expect(host.querySelector('.msg-menu')).toBeNull();
});

it('in a chat without a topic, your message can be made theirs; undo puts the speaker back', async () => {
  await render(<ChatView chatId="blank" />);
  await type('你好');
  expect(host.querySelector('.as-btn')?.textContent).toBe('Them');
  await menu(0);
  expect(button('Make it theirs')).toBeTruthy();
  await click(host.querySelector('[aria-label="Chat menu"]')!);
  await click(button('Undo last message'));
  expect(host.querySelector('.as-btn')?.textContent).toBe('Me');
});

it('deleting a whole chat asks first', async () => {
  await open('restaurant-ordering');
  await click(host.querySelector('[aria-label="Chat menu"]')!);
  await click(button('Delete this chat'));
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('can’t be undone');
  await click([...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === 'Keep it')!);
  expect(bubbles()).toHaveLength(1);
});

it('a saved chat that finishes loading after the screen opens sends as the other side of its last message', async () => {
  const chat: Chat = { id: 'c2', created: 1, updated: 1, messages: [{ id: 'm1', from: 'you', at: 1, text: '你好' }] };
  function Late() { const { save } = useChats(); useEffect(() => { setTimeout(() => save(chat), 20); }, []); return <ChatView chatId="c2" />; }
  await render(<Late />);
  await wait(50);
  expect(bubbles()).toEqual(['you:你好']);
  expect(host.querySelector('.as-btn')?.textContent).toBe('Them');
});
