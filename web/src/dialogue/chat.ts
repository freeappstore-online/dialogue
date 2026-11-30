// A chat is a saved log of messages, like any messenger. The scenario trees only suggest what
// to say next: a message posted from a suggestion carries a `ref` to its place in a tree, and the
// chat's position in the tree is derived from those refs. Typed messages never move it, so
// deleting or undoing any message keeps the suggestions consistent.
import { normalizeZh } from './finder';
import type { Line, Scenario } from './model';

export type Speaker = 'them' | 'you';
/** A scripted line's place: the node they said, or the choice you made at it. */
export type Ref = { scenarioId: string; nodeId: string; choiceId?: string };
export type Message = {
  id: string;
  from: Speaker;
  at: number;
  /** Scripted (or repair) lines carry Mandarin, pinyin and meaning; typed ones carry text. */
  line?: Line;
  text?: string;
  ref?: Ref;
  /** The other person's role, e.g. "Waiter". */
  speaker?: string;
};
export type Chat = { id: string; created: number; updated: number; messages: Message[] };

export type Position = { scenario: Scenario; nodeId: string; awaiting: Speaker };
export type Suggestion = { from: Speaker; line: Line; ref: Ref; speaker?: string };

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function position(messages: Message[], byId: (id: string) => Scenario | undefined): Position | null {
  let pos: Position | null = null;
  for (const m of messages) {
    const s = m.ref && byId(m.ref.scenarioId);
    const node = s && s.nodes[m.ref!.nodeId];
    if (!node) continue;
    if (m.from === 'them') pos = { scenario: s, nodeId: m.ref!.nodeId, awaiting: 'you' };
    else {
      const choice = node.choices.find(c => c.id === m.ref!.choiceId);
      if (choice) pos = { scenario: s, nodeId: choice.next, awaiting: 'them' };
    }
  }
  return pos;
}

/** What the script would say next: your possible replies, or their next line. */
export function suggestions(pos: Position | null): Suggestion[] {
  if (!pos) return [];
  const { scenario: s, nodeId } = pos;
  const node = s.nodes[nodeId];
  if (pos.awaiting === 'them') return [{ from: 'them', line: node, ref: { scenarioId: s.id, nodeId }, speaker: node.speaker }];
  return node.choices.map(c => ({ from: 'you', line: c, ref: { scenarioId: s.id, nodeId, choiceId: c.id } }));
}

export const fromSuggestion = (s: Suggestion, at = Date.now()): Message =>
  ({ id: newId(), from: s.from, at, line: { zh: s.line.zh, pinyin: s.line.pinyin, en: s.line.en }, ref: s.ref, speaker: s.speaker });

/** A typed message; Mandarin typed exactly as a suggestion says it follows the script. */
export function typed(text: string, from: Speaker, sugg: Suggestion[], speaker?: string, at = Date.now()): Message {
  const key = normalizeZh(text);
  const same = key ? sugg.find(s => s.from === from && normalizeZh(s.line.zh) === key) : undefined;
  return same ? fromSuggestion(same, at) : { id: newId(), from, at, text: text.trim(), speaker: from === 'them' ? speaker : undefined };
}

/** The opening of a scenario, or the thread up to a node, as scripted messages. */
export function scripted(s: Scenario, path: string[] = [], at = Date.now()): Message[] {
  const out: Message[] = [];
  let nodeId = s.start;
  const say = (id: string) => out.push(fromSuggestion({ from: 'them', line: s.nodes[id], ref: { scenarioId: s.id, nodeId: id }, speaker: s.nodes[id].speaker }, at));
  say(nodeId);
  for (const choiceId of path) {
    const choice = s.nodes[nodeId].choices.find(c => c.id === choiceId);
    if (!choice) break;
    out.push(fromSuggestion({ from: 'you', line: choice, ref: { scenarioId: s.id, nodeId, choiceId } }, at));
    nodeId = choice.next;
    say(nodeId);
  }
  return out;
}

/** Endings reached in any chat, per scenario. */
export function endingsReached(chats: Chat[], byId: (id: string) => Scenario | undefined): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const c of chats) for (const m of c.messages) {
    const s = m.from === 'them' && m.ref ? byId(m.ref.scenarioId) : undefined;
    if (s?.nodes[m.ref!.nodeId] && !s.nodes[m.ref!.nodeId].choices.length) {
      if (!found.has(s.id)) found.set(s.id, new Set());
      found.get(s.id)!.add(m.ref!.nodeId);
    }
  }
  return found;
}

/** A chat's name: the first conversation it practised, else its first words. */
export function chatTitle(chat: Chat, byId: (id: string) => Scenario | undefined): string {
  for (const m of chat.messages) { const s = m.ref && byId(m.ref.scenarioId); if (s) return s.title; }
  const first = chat.messages.find(m => m.text)?.text;
  return first ? (first.length > 40 ? `${first.slice(0, 40)}…` : first) : 'New chat';
}

export const messageText = (m: Message) => m.line ? m.line.zh : m.text ?? '';

// Editing (#15). Each returns the new message list; the script position re-derives from it.

/** New wording: unchanged text keeps the message as it was; anything else becomes your own text. */
export function editMessage(messages: Message[], id: string, text: string): Message[] {
  const value = text.trim();
  return messages.map(m => {
    if (m.id !== id || !value || value === messageText(m)) return m;
    return { id: m.id, from: m.from, at: m.at, text: value, speaker: m.speaker };
  });
}

export const deleteMessage = (messages: Message[], id: string) => messages.filter(m => m.id !== id);

/** Said by the other side: it no longer follows the script (its place there was for the first speaker). */
export function switchSide(messages: Message[], id: string, partner: string): Message[] {
  return messages.map(m => {
    if (m.id !== id) return m;
    const from: Speaker = m.from === 'you' ? 'them' : 'you';
    return { id: m.id, from, at: m.at, ...(m.line ? { line: m.line } : { text: m.text }), speaker: from === 'them' ? partner : undefined };
  });
}
