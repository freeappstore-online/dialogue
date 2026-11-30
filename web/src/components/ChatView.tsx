import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { StatusBar } from '@freeappstore/sdk/ui';
import { canSpeakText, speakText, stopAudio } from '../dialogue/audio';
import { categoryOf, nextScenario, repairs, scenarioById, scenarios } from '../dialogue/catalog';
import { chatTitle, deleteMessage, editMessage, fromSuggestion, messageText, newId, position, scripted, suggestions, switchSide, typed, type Chat, type Message, type Speaker, type Suggestion } from '../dialogue/chat';
import { applyRepair, type Repair, type Scenario } from '../dialogue/model';
import { pwa } from '../fas-capabilities/pwa';
import { href, navigate } from '../route';
import { AUDIO_NOTE, HeaderActions, Icon, IconButton, ListenButton, PlayButton, Sheet } from './common';
import { UNSAVED_NOTE, useChats } from './chats';
import { DisplaySettings, useDisplay, useSpeak, Zh } from './prefs';

const HAN = /\p{Script=Han}/u;
const REPLY_DELAY = 700;

type Tools = { menu: ReactNode; editor: ReactNode | null };

function Bubble({ m, prev, revealed, tools }: { m: Message; prev?: Message; revealed: boolean; tools: Tools }) {
  const [{ meaning, playThem, playYou, speed }] = useDisplay();
  const speak = useSpeak();
  const them = m.from === 'them';
  const showPlay = them ? playThem : playYou;
  const label = them ? 'Play' : 'Play my message';
  const body = tools.editor ?? (m.line
    ? <>
        <p className="bubble-text"><Zh line={m.line} className="bubble-zh" /></p>
        {(meaning || revealed) && <p className="meaning">{m.line.en}</p>}
        <div className="bubble-actions">
          {showPlay && <PlayButton voice={m.from} line={m.line} label={`${label}: ${m.line.en}`} />}
          {showPlay && <button type="button" className="speed-btn" aria-label={`${label} slower`} title={`${label} slower`} onClick={() => { void speak(m.from, m.line!, true).catch(() => {}); }}>Slow</button>}
          {tools.menu}
        </div>
      </>
    : <>
        <p className="bubble-text typed" lang={HAN.test(m.text ?? '') ? 'zh-CN' : undefined}>{m.text}</p>
        <div className="bubble-actions">
          {showPlay && HAN.test(m.text ?? '') && canSpeakText() && <button type="button" className="speed-btn" aria-label={`${label} with the device voice`} title="Device voice" onClick={() => { void speakText(m.text!, speed).catch(() => {}); }}>▶ Device voice</button>}
          {tools.menu}
        </div>
      </>);
  if (!them) return <div className="bubble-row you"><div className="bubble you">{body}</div></div>;
  const first = prev?.from !== 'them';
  return <div className="bubble-row them">
    <span className="avatar" aria-hidden="true">{first ? (m.speaker ?? 'Them')[0] : ''}</span>
    <div className="bubble them">
      {first && <span className="bubble-speaker">{m.speaker ?? 'Them'}</span>}
      {body}
    </div>
  </div>;
}

/** One saved chat: the whole thread, script suggestions, and a composer that is always there. */
export function ChatView({ chatId }: { chatId: string }) {
  const { chats, status, save, remove } = useChats();
  const stored = chats.find(c => c.id === chatId);
  const chat: Chat = stored ?? { id: chatId, created: 0, updated: 0, messages: [] };
  const latest = useRef(chat);
  latest.current = chat;
  const [display] = useDisplay();
  const { autoplay, autoReply, suggestZh } = display;
  const speak = useSpeak();
  const speakNow = useRef(speak);
  speakNow.current = speak;

  const pos = useMemo(() => position(chat.messages, scenarioById), [chat.messages]);
  const sugg = useMemo(() => suggestions(pos), [pos]);
  const ended = pos?.awaiting === 'you' && !sugg.length ? pos : null;
  const next = ended ? nextScenario(ended.scenario) : undefined;
  const last = chat.messages[chat.messages.length - 1];
  const partner = (pos && pos.scenario.nodes[pos.nodeId].speaker) ?? [...chat.messages].reverse().find(m => m.speaker)?.speaker ?? 'Them';

  const [draft, setDraft] = useState('');
  const [as, setAs] = useState<Speaker>(last?.from === 'you' ? 'them' : 'you');
  const [panel, setPanel] = useState<'suggest' | 'help' | 'hidden'>('suggest');
  const [sheet, setSheet] = useState<'menu' | 'topic' | 'delete' | null>(null);
  const [note, setNote] = useState('');
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [typing, setTyping] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const [deleted, setDeleted] = useState<{ message: Message; index: number } | null>(null);
  // A saved chat that was still loading: whoever spoke last, the other side speaks next.
  useEffect(() => { if (stored) setAs(last?.from === 'you' ? 'them' : 'you'); }, [!!stored]);
  const input = useRef<HTMLTextAreaElement>(null);
  const seen = useRef<string | undefined>(undefined);
  /** Their answer to a Help phrase, on its way. Anything you do next cancels it. */
  const pending = useRef<number | undefined>(undefined);
  const cancelPending = () => {
    if (pending.current === undefined) return;
    window.clearTimeout(pending.current);
    pending.current = undefined;
    setTyping(false);
  };
  useEffect(() => () => window.clearTimeout(pending.current), []);

  const post = (msgs: Message[]) => {
    const now = latest.current;
    const updated = { ...now, created: now.created || Date.now(), updated: Date.now(), messages: [...now.messages, ...msgs] };
    latest.current = updated;
    save(updated);
    setAs(msgs[msgs.length - 1].from === 'you' ? 'them' : 'you');
    setNote('');
    setDeleted(null);
  };

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    cancelPending();
    post([typed(text, as, sugg, as === 'them' ? partner : undefined)]);
    setDraft('');
    input.current?.focus();
  };
  const choose = (s: Suggestion) => { cancelPending(); stopAudio(); post([fromSuggestion(s)]); setPanel('suggest'); input.current?.focus({ preventScroll: true }); };
  const startTopic = (s: Scenario) => { cancelPending(); setSheet(null); post(scripted(s)); };
  /** Replace the message list (undo, edit, delete): nothing auto-replies to or replays the result. */
  const rewrite = (messages: Message[]) => {
    stopAudio();
    cancelPending();
    const updated = { ...latest.current, updated: Date.now(), messages };
    latest.current = updated;
    save(updated);
    seen.current = messages[messages.length - 1]?.id;
    setAs(messages[messages.length - 1]?.from === 'you' ? 'them' : 'you');
  };
  const undo = () => { rewrite(latest.current.messages.slice(0, -1)); setSheet(null); };
  const removeMessage = (m: Message) => {
    const index = latest.current.messages.findIndex(x => x.id === m.id);
    rewrite(deleteMessage(latest.current.messages, m.id));
    setDeleted({ message: m, index });
    setMenuFor(null);
    input.current?.focus({ preventScroll: true });
  };
  const restore = () => {
    if (!deleted) return;
    const msgs = [...latest.current.messages];
    msgs.splice(Math.min(deleted.index, msgs.length), 0, deleted.message);
    rewrite(msgs);
    setDeleted(null);
  };
  const saveEdit = () => {
    if (!editing) return;
    if (editing.draft.trim()) rewrite(editMessage(latest.current.messages, editing.id, editing.draft));
    setEditing(null);
  };
  const toolsFor = (m: Message): Tools => {
    if (editing?.id === m.id) return {
      menu: null,
      editor: <div className="edit-box">
        <label htmlFor={`edit-${m.id}`} className="sr-only">Edit message</label>
        <textarea id={`edit-${m.id}`} autoFocus rows={2} value={editing.draft} lang={HAN.test(editing.draft) ? 'zh-CN' : undefined}
          onChange={e => setEditing({ id: m.id, draft: e.target.value })}
          onKeyDown={e => {
            if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); saveEdit(); }
          }} />
        <div className="edit-actions">
          <button type="button" className="text-btn" onClick={() => setEditing(null)}>Cancel</button>
          <button type="button" className="btn primary small" disabled={!editing.draft.trim()} onClick={saveEdit}>Save</button>
        </div>
      </div>,
    };
    const open = menuFor === m.id;
    return {
      editor: null,
      menu: <>
        <button type="button" className="icon-btn small msg-more" aria-expanded={open} aria-label="Message options" title="Message options" onClick={() => setMenuFor(open ? null : m.id)}><Icon name="more" /></button>
        {open && <span className="msg-menu" role="group" aria-label="Message options">
          <button type="button" className="text-btn" onClick={() => { setMenuFor(null); setEditing({ id: m.id, draft: messageText(m) }); }}>Edit</button>
          <button type="button" className="text-btn" onClick={() => { rewrite(switchSide(latest.current.messages, m.id, partner)); setMenuFor(null); }}>{m.from === 'you' ? (partner === 'Them' ? 'Make it theirs' : `Make it ${partner}’s`) : 'Make it mine'}</button>
          <button type="button" className="text-btn danger" onClick={() => removeMessage(m)}>Delete</button>
        </span>}
      </>,
    };
  };

  const askRepair = (r: Repair) => {
    const node = pos && pos.awaiting === 'you' ? pos.scenario.nodes[pos.nodeId] : null;
    cancelPending();
    const mine: Message = { id: newId(), from: 'you', at: Date.now(), line: { zh: r.zh, pinyin: r.pinyin, en: r.en } };
    setPanel('suggest');
    if (!node || !pos) { post([mine]); return; }
    const outcome = applyRepair(node, r);
    const theirs: Message[] = [];
    const at = Date.now();
    if (outcome.response) theirs.push({ id: newId(), from: 'them', at, line: outcome.response, speaker: node.speaker });
    // Repeating their line keeps its place in the script; a rephrasing is extra.
    if (outcome.replay) theirs.push(outcome.replay === node
      ? fromSuggestion({ from: 'them', line: node, ref: { scenarioId: pos.scenario.id, nodeId: pos.nodeId }, speaker: node.speaker }, at)
      : { id: newId(), from: 'them', at, line: outcome.replay, speaker: node.speaker });
    post([mine]);
    if (outcome.revealMeaning) {
      const target = [...latest.current.messages].reverse().find(m => m.from === 'them' && m.ref?.nodeId === pos.nodeId);
      if (target) setRevealed(r => new Set(r).add(target.id));
    }
    if (outcome.fallback) setNote(outcome.fallback);
    if (!theirs.length) return;
    const rate = outcome.rate !== undefined;
    setTyping(true);
    pending.current = window.setTimeout(() => {
      pending.current = undefined;
      setTyping(false);
      post(theirs);
      seen.current = theirs[theirs.length - 1].id;
      if (!autoplay) return;
      void (async () => { for (const m of theirs) await speakNow.current('them', m.line!, rate && m === theirs[theirs.length - 1]).catch(() => {}); })();
    }, REPLY_DELAY);
  };

  // New messages: the other person answers from the script, and their lines play as they arrive.
  useEffect(() => {
    if (!last || last.id === seen.current) return;
    const before = seen.current;
    const first = before === undefined;
    seen.current = last.id;
    // Reopening a saved chat plays nothing; a chat started a moment ago plays its opening line.
    if (first && Date.now() - last.at > 3000) return;
    if (last.from === 'them' && last.line && autoplay) { void speakNow.current('them', last.line).catch(() => {}); return; }
    if (last.from === 'you' && last.ref && autoReply && pos?.awaiting === 'them') {
      setTyping(true);
      const answer = sugg[0];
      let fired = false;
      const timer = window.setTimeout(() => {
        fired = true;
        setTyping(false);
        if (latest.current.messages[latest.current.messages.length - 1]?.id === last.id) post([fromSuggestion(answer)]);
      }, REPLY_DELAY);
      // Cancelled before answering (StrictMode re-runs, or leaving): let a re-run answer instead.
      return () => { window.clearTimeout(timer); setTyping(false); if (!fired) seen.current = before; };
    }
  }, [last?.id]);

  useEffect(() => () => stopAudio(), []);
  // An open message menu closes on Escape or a tap anywhere outside it.
  useEffect(() => {
    if (!menuFor) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' ? (e as globalThis.KeyboardEvent).key === 'Escape' : !(e.target as Element).closest?.('.msg-menu, .msg-more')) setMenuFor(null);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [menuFor]);
  useEffect(() => pwa.addBusyGuard(() => draft.trim() !== ''), [draft]);

  // Keep the newest message in view.
  useEffect(() => {
    const frame = requestAnimationFrame(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
    return () => cancelAnimationFrame(frame);
  }, [chat.messages.length, typing, note, ended?.nodeId]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  if (!stored && status === 'loading') return <div className="app"><p className="empty" role="status">Loading chat…</p></div>;
  const title = stored ? chatTitle(chat, scenarioById) : 'New chat';
  const topic = pos?.scenario;

  return <div className="app">
    <HeaderActions><IconButton icon="more" label="Chat menu" onClick={() => setSheet('menu')} /></HeaderActions>

    <div className="app-body thread" aria-live="polite">
      <header className="chat-head">
        <h1 tabIndex={-1} data-fas-page-heading="">{title}</h1>
        <p>{topic ? `${topic.icon} ${categoryOf(topic).title}` : 'Your own chat'}</p>
      </header>
      {status === 'unsaved' && <p className="system-note warn" role="status">{UNSAVED_NOTE}</p>}
      {!chat.messages.length && <div className="empty-chat">
        <p><strong>Chat with yourself in Mandarin.</strong> Type as <em>Me</em> or as <em>Them</em> — switch with the button next to the message box.</p>
        <p>Want suggestions? Start a topic and the script will offer replies.</p>
        <button type="button" className="btn" onClick={() => setSheet('topic')}>Start a topic</button>
      </div>}
      {chat.messages.map((m, i) => <Bubble key={m.id} m={m} prev={chat.messages[i - 1]} revealed={revealed.has(m.id)} tools={toolsFor(m)} />)}
      {deleted && <p className="system-note" role="status">Message deleted. <button type="button" className="text-btn" onClick={restore}>Undo</button></p>}
      {typing && <div className="bubble-row them"><span className="avatar" aria-hidden="true" /><div className="bubble them typing" aria-label={`${partner} is typing`}><span /><span /><span /></div></div>}
      {note && <p className="system-note" role="status">{note}</p>}
      {ended && <div className="end-card" role="status">
        <span aria-hidden="true">🎉</span>
        <strong>{ended.scenario.nodes[ended.nodeId].outcome}</strong>
        <p>Keep chatting freely, or carry on:</p>
        <div className="end-actions">
          {next && <button type="button" className="btn primary" onClick={() => startTopic(next)}>{next.icon} Next: {next.title}</button>}
          <button type="button" className="btn" onClick={() => startTopic(ended.scenario)}>Try another ending</button>
        </div>
      </div>}
    </div>

    <div className="dock">
      {panel !== 'hidden' && (panel === 'help' || sugg.length > 0) && <div className="suggest" aria-label={panel === 'help' ? 'Help phrases' : 'Suggestions'} role="group">
        <div className="suggest-head">
          <span className="composer-label">{panel === 'help' ? 'Ask for help' : sugg[0].from === 'you' ? 'Suggested replies' : `${partner}’s next line`}</span>
          {panel === 'help'
            ? <button type="button" className="text-btn" onClick={() => setPanel('suggest')}>Back</button>
            : <button type="button" className="text-btn" onClick={() => setPanel('hidden')}>Hide</button>}
        </div>
        <div className="reply-options">
          {panel === 'help'
            ? repairs.map(r => <button type="button" key={r.id} className="reply-option" onClick={() => askRepair(r)}>{r.en}{suggestZh && <span className="option-zh" lang="zh-CN">{r.zh}</span>}</button>)
            : sugg.map(s => <button type="button" key={s.ref.choiceId ?? s.ref.nodeId} className={`reply-option ${s.from}`} onClick={() => choose(s)}>
                {s.from === 'them' ? <><span className="option-zh" lang="zh-CN">{s.line.zh}</span><span className="option-en">{s.line.en}</span></> : <>{s.line.en}{suggestZh && <span className="option-zh" lang="zh-CN">{s.line.zh}</span>}</>}
              </button>)}
        </div>
      </div>}
      <div className="composer">
        <div className="composer-tools">
          {panel === 'hidden' && sugg.length > 0 && <button type="button" className="pill small" onClick={() => setPanel('suggest')}><Icon name="chat" /><span>Suggestions</span></button>}
          {panel !== 'help' && <button type="button" className="pill small" onClick={() => setPanel('help')}><Icon name="help" /><span>Help</span></button>}
          {!topic && chat.messages.length > 0 && <button type="button" className="pill small" onClick={() => setSheet('topic')}><Icon name="script" /><span>Topic</span></button>}
          <a className="pill small" href={href.find(chat.messages.length ? chatId : undefined)}><Icon name="search" /><span>Phrases</span></a>
        </div>
        <div className="composer-row">
          <button type="button" className={`as-btn ${as}`} onClick={() => setAs(as === 'you' ? 'them' : 'you')}
            aria-label={`Sending as ${as === 'you' ? 'me' : partner}. Switch speaker`} title="Switch who is speaking">
            {as === 'you' ? 'Me' : partner}
          </button>
          <label htmlFor="msg" className="sr-only">{as === 'you' ? 'Your message' : `${partner}’s message`}</label>
          <textarea id="msg" ref={input} rows={1} value={draft} placeholder={as === 'you' ? 'Type in Mandarin…' : `Type as ${partner}…`} enterKeyHint="send"
            onChange={e => setDraft(e.target.value)} onKeyDown={onKey} />
          <ListenButton compact label="Dictate in Mandarin" onHeard={alts => setDraft(d => (d ? `${d} ${alts[0]}` : alts[0]))} onError={setNote} />
          <button type="button" className="icon-btn send" aria-label="Send" title="Send" disabled={!draft.trim()} onClick={send}><Icon name="send" /></button>
        </div>
      </div>
      <StatusBar />
    </div>

    <Sheet open={sheet === 'menu'} onClose={() => setSheet(null)} title="Chat">
      <div className="list">
        {topic && <a className="list-row" href={href.script(topic.id, chatId)}><span className="list-main"><strong>Full script</strong><span>Every line of {topic.title} and where each reply leads</span></span><Icon name="script" /></a>}
        <button type="button" className="list-row" onClick={() => setSheet('topic')}><span className="list-main"><strong>Start a topic</strong><span>Bring in a conversation’s opening line and suggestions</span></span><Icon name="chevron" /></button>
        {chat.messages.length > 0 && <button type="button" className="list-row" onClick={undo}><span className="list-main"><strong>Undo last message</strong></span><Icon name="back" /></button>}
        {stored && <button type="button" className="list-row danger" onClick={() => setSheet('delete')}><span className="list-main"><strong>Delete this chat</strong></span><Icon name="trash" /></button>}
      </div>
      <h3 className="section-label sheet-section">Display</h3>
      <DisplaySettings />
      <p className="hint-text">{AUDIO_NOTE}</p>
    </Sheet>

    <Sheet open={sheet === 'delete'} onClose={() => setSheet(null)} title="Delete this chat?">
      <p>“{title}” and all its {chat.messages.length} messages will be removed from this device. This can’t be undone.</p>
      <div className="sheet-actions">
        <button type="button" className="btn" onClick={() => setSheet(null)}>Keep it</button>
        <button type="button" className="btn danger" onClick={() => { stopAudio(); remove(chatId); navigate(href.chats, true); }}>Delete</button>
      </div>
    </Sheet>

    <Sheet open={sheet === 'topic'} onClose={() => setSheet(null)} title="Start a topic">
      <div className="list">{scenarios.map(s => <button type="button" key={s.id} className="list-row" onClick={() => startTopic(s)}>
        <span className="list-main"><strong>{s.icon} {s.title}</strong><span>{categoryOf(s).title}</span></span><Icon name="chevron" />
      </button>)}</div>
    </Sheet>
  </div>;
}
