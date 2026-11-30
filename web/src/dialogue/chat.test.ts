import { describe, expect, it } from 'vitest';
import { nextScenario, scenarioById } from './catalog';
import { chatTitle, deleteMessage, editMessage, endingsReached, fromSuggestion, position, scripted, suggestions, switchSide, typed, type Chat, type Message } from './chat';

const ordering = scenarioById('restaurant-ordering')!;
const chat = (messages: Message[]): Chat => ({ id: 'c', created: 1, updated: 1, messages });

describe('chat model: the tree only suggests', () => {
  it('a scenario chat starts at its opening line, awaiting your reply', () => {
    const msgs = scripted(ordering);
    expect(msgs.map(m => m.line?.zh)).toEqual(['请问您想点什么？']);
    expect(position(msgs, scenarioById)).toMatchObject({ nodeId: 'order', awaiting: 'you' });
    expect(suggestions(position(msgs, scenarioById)).map(s => s.line.en)).toContain('What do you recommend?');
  });

  it('a scripted reply suggests their next line; their line suggests your replies', () => {
    const msgs = scripted(ordering);
    const mine = fromSuggestion(suggestions(position(msgs, scenarioById)).find(s => s.ref.choiceId === 'recommend')!);
    const after = position([...msgs, mine], scenarioById)!;
    expect(after).toMatchObject({ nodeId: 'recommend', awaiting: 'them' });
    expect(suggestions(after)).toMatchObject([{ from: 'them', line: { zh: '我们的招牌菜是红烧肉。' }, speaker: 'Waiter' }]);
  });

  it('typed messages never move the script, unless they say a suggestion exactly', () => {
    const msgs = scripted(ordering);
    const sugg = suggestions(position(msgs, scenarioById));
    const free = typed('我饿了！', 'you', sugg);
    expect(free).toMatchObject({ text: '我饿了！', from: 'you' });
    expect(free.ref).toBeUndefined();
    expect(position([...msgs, free], scenarioById)).toMatchObject({ nodeId: 'order', awaiting: 'you' });
    const same = typed('你们有什么推荐', 'you', sugg);
    expect(same.ref).toEqual({ scenarioId: 'restaurant-ordering', nodeId: 'order', choiceId: 'recommend' });
    expect(typed('你们有什么推荐', 'them', sugg, 'Waiter')).toMatchObject({ text: '你们有什么推荐', speaker: 'Waiter' });
  });

  it('deleting the last message puts the script back where it was', () => {
    const msgs = scripted(ordering, ['recommend', 'spicy']);
    expect(position(msgs, scenarioById)?.nodeId).toBe('pork-spicy');
    expect(position(msgs.slice(0, -1), scenarioById)).toMatchObject({ nodeId: 'pork-spicy', awaiting: 'them' });
    expect(position(msgs.slice(0, -2), scenarioById)).toMatchObject({ nodeId: 'recommend', awaiting: 'you' });
    expect(position([], scenarioById)).toBeNull();
    expect(suggestions(null)).toEqual([]);
  });

  it('an ending suggests nothing; the next conversation in the category follows', () => {
    const msgs = scripted(ordering, ['minute']);
    expect(suggestions(position(msgs, scenarioById))).toEqual([]);
    expect(nextScenario(ordering)?.id).toBe('restaurant-bill');
    expect(nextScenario(scenarioById('restaurant-bill')!)).toBeUndefined();
    expect(nextScenario(scenarioById('directions-subway')!)?.id).toBe('directions-taxi');
  });

  it('tracks endings reached across chats, and names chats', () => {
    const a = chat(scripted(ordering, ['minute']));
    const b = chat([...scripted(ordering, ['recommend', 'look']), ...scripted(scenarioById('hotel-checkin')!)]);
    expect(endingsReached([a, b], scenarioById).get('restaurant-ordering')).toEqual(new Set(['minute-end', 'more-end']));
    expect(chatTitle(b, scenarioById)).toBe('Ordering food and drinks');
    expect(chatTitle(chat([typed('你好！今天天气不错。', 'you', [])]), scenarioById)).toBe('你好！今天天气不错。');
    expect(chatTitle(chat([]), scenarioById)).toBe('New chat');
  });

  it('ignores refs to scenarios or nodes that no longer exist', () => {
    const stale: Message = { id: 'x', from: 'them', at: 1, line: { zh: '旧', pinyin: 'jiù', en: 'old' }, ref: { scenarioId: 'gone', nodeId: 'n' } };
    const msgs = [...scripted(ordering), stale];
    expect(position(msgs, scenarioById)).toMatchObject({ nodeId: 'order' });
  });
});

describe('editing messages (#15)', () => {
  const msgs = scripted(ordering, ['recommend', 'spicy']);

  it('an edited scripted line becomes your own text, and the script steps back', () => {
    const mine = msgs[3]; // 辣不辣？
    const edited = editMessage(msgs, mine.id, '这个菜辣吗？');
    expect(edited[3]).toEqual({ id: mine.id, from: 'you', at: mine.at, text: '这个菜辣吗？', speaker: undefined });
    // Their scripted answer to "spicy" no longer has a scripted question: it still marks their turn.
    expect(position(edited, scenarioById)).toMatchObject({ nodeId: 'pork-spicy', awaiting: 'you' });
    expect(position(editMessage(msgs, msgs[4].id, '一点都不辣。'), scenarioById)).toMatchObject({ nodeId: 'pork-spicy', awaiting: 'them' });
  });

  it('unchanged or empty text keeps the message', () => {
    expect(editMessage(msgs, msgs[3].id, ' 辣不辣？ ')).toEqual(msgs);
    expect(editMessage(msgs, msgs[3].id, '   ')).toEqual(msgs);
  });

  it('deleting and switching sides re-derive the suggestions', () => {
    expect(position(deleteMessage(msgs, msgs[4].id), scenarioById)).toMatchObject({ nodeId: 'pork-spicy', awaiting: 'them' });
    const moved = switchSide(msgs, msgs[4].id, 'Waiter');
    expect(moved[4]).toMatchObject({ from: 'you', line: msgs[4].line });
    expect(moved[4].ref).toBeUndefined();
    expect(switchSide(moved, msgs[4].id, 'Waiter')[4]).toMatchObject({ from: 'them', speaker: 'Waiter' });
  });
});
