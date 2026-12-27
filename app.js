'use strict';

const FORMAT_VERSION = 1;
const TIMEOUT_MS = 60000;
const $ = (id) => document.getElementById(id);

/* ---------- Saved on this phone ---------- */

// draft:    { title, text } saved on every keystroke
// attempt:  the exact entry last handed to the sender but not yet confirmed.
//           Offline sending can later grow this into a waiting list.
// settings: { link, passcode }
const store = {
  get(name) {
    try { return JSON.parse(localStorage.getItem('journal.' + name)); } catch { return null; }
  },
  set(name, value) {
    try {
      localStorage.setItem('journal.' + name, JSON.stringify(value));
      return true;
    } catch { return false; }
  },
  remove(name) {
    try { localStorage.removeItem('journal.' + name); } catch { /* nothing saved */ }
  },
};

/* ---------- Talking to the sender ---------- */

function linkProblem(link) {
  if (!link) return 'Add your sender link in Settings first.';
  let url;
  try { url = new URL(link); } catch { url = null; }
  if (!url || url.protocol !== 'https:' || url.hostname !== 'script.google.com' || !url.pathname.endsWith('/exec')) {
    return 'That sender link doesn\'t look right. It should start with https://script.google.com/ and end with /exec.';
  }
  return '';
}

// Always resolves to { ok: true, … } or { ok: false, code, message }.
async function callSender(settings, action, entry) {
  const link = settings.link.trim();
  const problem = linkProblem(link) || (settings.passcode.trim() ? '' : 'Add your passcode in Settings first.');
  if (problem) return { ok: false, code: 'settings', message: problem };

  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(link, {
      method: 'POST',
      // text/plain avoids a CORS check that Apps Script can't answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ version: FORMAT_VERSION, action, passcode: settings.passcode.trim(), entry }),
      credentials: 'omit',
      cache: 'no-store',
      signal: stop.signal,
    });
    const reply = await response.json();
    if (reply && reply.ok === true) return reply;
    if (reply && reply.ok === false && typeof reply.message === 'string') return reply;
    return { ok: false, code: 'bad_reply', message: 'The sender gave an answer the app didn\'t understand.' };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { ok: false, code: 'bad_reply', message: 'That link answered, but not like your sender. Check the sender link in Settings.' };
    }
    if (stop.signal.aborted) {
      return { ok: false, code: 'timeout', message: 'The sender took too long to answer.' };
    }
    return { ok: false, code: 'unreachable', message: 'Couldn\'t reach the sender. Check your internet and the sender link, and that its access is set to Anyone.' };
  } finally {
    clearTimeout(timer);
  }
}

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Trying the same words again reuses the ID, so the sender can spot a repeat.
// Changed words get a new ID, so an edit is never mistaken for a repeat and lost.
function entryFor(draft) {
  const last = store.get('attempt');
  if (last && last.title === draft.title && last.text === draft.text) return last;
  const now = new Date();
  return {
    id: newId(),
    title: draft.title,
    text: draft.text,
    createdAt: now.toISOString(),
    utcOffsetMinutes: -now.getTimezoneOffset(), // so the email shows this phone's time
    attachments: [], // for photos and video later
  };
}

/* ---------- Writing screen ---------- */

const titleBox = $('title');
const textBox = $('text');
let sending = false;

function say(message, kind = 'info', choices = false) {
  $('notice').hidden = !message;
  $('status').textContent = message;
  $('status').dataset.kind = kind;
  $('unsure-choices').hidden = !choices;
}

function saveDraft() {
  return store.set('draft', { title: titleBox.value, text: textBox.value });
}

function onType() {
  if (saveDraft()) say('');
  else say('Your phone isn\'t letting the app save this draft. Keep the app open until it\'s sent.', 'problem');
}

function clearDraft() {
  titleBox.value = '';
  textBox.value = '';
  store.remove('draft');
  store.remove('attempt');
}

function setSending(on) {
  sending = on;
  $('send').disabled = on;
  $('send').textContent = on ? 'Sending…' : 'Send';
  titleBox.readOnly = on;
  textBox.readOnly = on;
  $('open-settings').disabled = on;
}

async function send() {
  if (sending) return;
  if (!textBox.value.trim()) {
    say('Write something first.');
    textBox.focus();
    return;
  }
  setSending(true);
  say('');
  try {
    const entry = entryFor({ title: titleBox.value, text: textBox.value });
    // Without this note, closing the app mid-send could lead to a second email.
    if (!saveDraft() || !store.set('attempt', entry)) {
      say('Not sent. Your phone isn\'t letting the app save, so it can\'t send safely. Free up some space and try again.', 'problem');
      return;
    }
    const reply = await callSender(readSettings(), 'send', entry);
    const confirmed = reply.ok && reply.id === entry.id && (reply.status === 'sent' || reply.status === 'already_sent');
    if (confirmed) {
      clearDraft();
      say('Sent to your journal.');
    } else if (reply.code === 'unsure') {
      say(reply.message + ' Your draft is safe.', 'problem', true);
    } else {
      say((reply.ok ? 'The sender didn\'t confirm this entry.' : reply.message) + ' Your draft is safe.', 'problem');
    }
  } finally {
    setSending(false);
  }
}

titleBox.addEventListener('input', onType);
textBox.addEventListener('input', onType);
titleBox.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    textBox.focus();
  }
});
$('send').addEventListener('click', send);
$('it-arrived').addEventListener('click', () => {
  clearDraft();
  say('Draft cleared.');
});
$('send-again').addEventListener('click', () => {
  store.remove('attempt'); // they checked: it never arrived, so use a new ID
  send();
});

/* ---------- Settings ---------- */

function readSettings() {
  return { link: '', passcode: '', ...store.get('settings') };
}

function sayTest(message, kind = 'info') {
  $('test-status').textContent = message;
  $('test-status').dataset.kind = kind;
}

function saveSettings() {
  const saved = store.set('settings', { link: $('sender-link').value.trim(), passcode: $('passcode').value.trim() });
  sayTest(saved ? '' : 'Your phone isn\'t letting the app save these settings.', 'problem');
  return saved;
}

$('open-settings').addEventListener('click', () => {
  sayTest('');
  say('');
  $('settings').showModal();
});
$('close-settings').addEventListener('click', () => $('settings').close());
$('settings').addEventListener('close', () => {
  $('show-passcode').checked = false;
  $('passcode').type = 'password';
});
$('sender-link').addEventListener('input', saveSettings);
$('passcode').addEventListener('input', saveSettings);
$('show-passcode').addEventListener('change', (event) => {
  $('passcode').type = event.target.checked ? 'text' : 'password';
});
$('test').addEventListener('click', async () => {
  if (!saveSettings()) return;
  $('test').disabled = true;
  sayTest('Testing…');
  const reply = await callSender(readSettings(), 'test');
  $('test').disabled = false;
  if (reply.ok && reply.status === 'ready') sayTest('It works. Your link and passcode are right. No email was sent.');
  else sayTest(reply.ok ? 'The sender gave an answer the app didn\'t understand.' : reply.message, 'problem');
});

/* ---------- Start ---------- */

// Keep the page inside the space above the iPhone keyboard.
function fitScreen() {
  const view = window.visualViewport;
  if (!view || view.scale !== 1) return;
  document.documentElement.style.setProperty('--view-height', view.height + 'px');
  document.documentElement.style.setProperty('--view-top', view.offsetTop + 'px');
}
if (window.visualViewport) {
  visualViewport.addEventListener('resize', fitScreen);
  visualViewport.addEventListener('scroll', fitScreen);
  fitScreen();
}

const draft = store.get('draft');
if (draft) {
  titleBox.value = draft.title || '';
  textBox.value = draft.text || '';
}
const saved = readSettings();
$('sender-link').value = saved.link;
$('passcode').value = saved.passcode;
if (!saved.link || !saved.passcode) say('To start sending, add your sender link and passcode in Settings.');
