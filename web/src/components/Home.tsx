import { useMemo } from 'react';
import { categories, scenarioById } from '../dialogue/catalog';
import { chatTitle, endingsReached, messageText, newId } from '../dialogue/chat';
import { href } from '../route';
import { UNSAVED_NOTE, useChats } from './chats';
import { AudioChip, Icon, SettingsButton, TabBar } from './common';

const when = (at: number) => {
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Every chat saved on this device, newest first. */
export function Chats() {
  const { chats, status } = useChats();
  const started = chats.filter(c => c.messages.length);
  return <div className="app">
    <div className="app-body">
      <header className="screen-head">
        <div className="screen-title"><h1 tabIndex={-1} data-fas-page-heading="">Chats</h1><SettingsButton /></div>
        <p>Every conversation is saved on this device.</p>
      </header>
      {status === 'unsaved' && <p className="hint-text warn" role="status">{UNSAVED_NOTE}</p>}
      <div className="new-chat">
        <a className="btn primary" href={href.practice}><Icon name="book" /> Practise</a>
        <a className="btn" href={href.chat(newId())}><Icon name="plus" /> Blank chat</a>
      </div>
      {status === 'loading' ? <p className="empty" role="status">Loading chats…</p>
        : !started.length ? <div className="empty-state">
          <span aria-hidden="true">💬</span>
          <p><strong>No chats yet.</strong></p>
          <p>Pick a real-life conversation and reply with the suggestions, or type your own — as yourself or as the other person.</p>
        </div>
        : <ul className="list chat-list">{started.map(c => {
          const last = c.messages[c.messages.length - 1];
          const first = c.messages.find(m => m.ref);
          const icon = first ? scenarioById(first.ref!.scenarioId)?.icon : undefined;
          return <li key={c.id}><a className="list-row" href={href.chat(c.id)}>
            <span className="chat-icon" aria-hidden="true">{icon ?? '💬'}</span>
            <span className="list-main">
              <span className="chat-top"><strong>{chatTitle(c, scenarioById)}</strong><time dateTime={new Date(c.updated).toISOString()}>{when(c.updated)}</time></span>
              <span className="chat-preview">{`${last.from === 'you' ? 'You' : last.speaker ?? 'Them'}: `}<span lang="zh-CN">{messageText(last)}</span></span>
            </span>
          </a></li>;
        })}</ul>}
    </div>
    <TabBar active="chats" />
  </div>;
}

/** The conversation catalogue: tapping one starts a new chat with its suggestions. */
export function Practice() {
  const { chats } = useChats();
  const found = useMemo(() => endingsReached(chats, scenarioById), [chats]);
  return <div className="app">
    <div className="app-body">
      <header className="screen-head">
        <div className="screen-title"><h1 tabIndex={-1} data-fas-page-heading="">Practice</h1><SettingsButton /></div>
        <p>Short, real-life Mandarin conversations. Each one opens a new chat.</p>
      </header>
      {!chats.some(c => c.messages.length) && <ol className="how" aria-label="How it works">
        <li><span aria-hidden="true">👂</span><span><strong>Listen</strong> to what they say</span></li>
        <li><span aria-hidden="true">👆</span><span><strong>Pick</strong> a suggested reply, or type your own</span></li>
        <li><span aria-hidden="true">🗣️</span><span><strong>Say it</strong> out loud in Mandarin</span></li>
      </ol>}
      <a className="search-pill" href={href.find()}><Icon name="search" /><span>Heard something? Find a phrase</span></a>
      <AudioChip />
      {categories.map(c => <section key={c.id} className="section" aria-labelledby={`cat-${c.id}`}>
        <h2 id={`cat-${c.id}`} className="section-label">{c.title}</h2>
        <ul className="tiles">{c.scenarios.map(s => {
          const total = Object.values(s.nodes).filter(n => !n.choices.length).length;
          const got = found.get(s.id)?.size ?? 0;
          return <li key={s.id}>
            <a className="tile" href={href.play(s.id)}>
              <span className="tile-icon" aria-hidden="true">{s.icon}</span>
              <span className="tile-title">{s.title}</span>
              <span className="tile-meta">{s.summary}</span>
              {got > 0 && <span className={`tag ${got === total ? 'ok' : ''}`}>✓ {got} of {total} endings</span>}
            </a>
          </li>;
        })}</ul>
      </section>)}
    </div>
    <TabBar active="practice" />
  </div>;
}
