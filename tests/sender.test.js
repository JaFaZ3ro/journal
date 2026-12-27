'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { fakeGoogle } = require('./fake-google');

const entry = (extra) => ({
  id: 'a'.repeat(32), title: 'My title', text: 'Hello\n\n  <b>there</b> & you 🌧️',
  createdAt: '2026-12-27T23:20:00.000Z', utcOffsetMinutes: -480, attachments: [], ...extra,
});
const request = (extra, entryExtra) => ({
  version: 1, action: 'send', passcode: 'test-passcode-only', entry: entry(entryExtra), ...extra,
});

test('sends one email with date, time and title in the subject', () => {
  const g = fakeGoogle();
  const reply = g.post(request());
  assert.equal(reply.ok, true);
  assert.equal(reply.status, 'sent');
  assert.equal(reply.id, entry().id);
  assert.equal(g.sent.length, 1);
  assert.equal(g.sent[0].to, 'inbox@example.com');
  assert.equal(g.sent[0].subject, 'Journal: 27 Dec 2026, 3:20 PM: My title');
  assert.equal(g.sent[0].body, entry().text);
  assert.match(g.sent[0].htmlBody, /&lt;b&gt;there&lt;\/b&gt; &amp; you/);
});

test('a retry never sends twice', () => {
  const g = fakeGoogle();
  g.post(request());
  assert.equal(g.post(request()).status, 'already_sent');
  assert.equal(g.sent.length, 1);
});

test('wrong, missing or odd passcodes are rejected', () => {
  const g = fakeGoogle();
  for (const passcode of ['nope', '', undefined, null, 5, {}, 'test-passcode-onl', 'test-passcode-only1']) {
    assert.equal(g.post(request({ passcode })).code, 'wrong_passcode');
  }
  assert.equal(g.sent.length, 0);
});

test('an unset passcode never lets anyone in', () => {
  const g = fakeGoogle({ PASSCODE: '' });
  assert.equal(g.post(request({ passcode: '' })).code, 'not_set_up');
});

test('addresses in the request are ignored', () => {
  const g = fakeGoogle();
  const bad = { to: 'x@example.net', cc: 'x@example.net', bcc: 'x@example.net', JOURNAL_EMAIL: 'x@example.net' };
  g.post(request(bad, bad));
  assert.equal(g.sent.length, 1);
  assert.ok(!JSON.stringify(g.sent).includes('example.net'));
});

test('JOURNAL_EMAIL must be exactly one address', () => {
  for (const JOURNAL_EMAIL of ['', 'nope', 'a@example.com,b@example.com']) {
    assert.equal(fakeGoogle({ JOURNAL_EMAIL }).post(request()).code, 'not_set_up');
  }
});

test('if Google stops partway, a retry asks instead of sending again', () => {
  for (const sendMode of ['throw-before', 'throw-after']) {
    const g = fakeGoogle();
    g.sendMode = sendMode;
    assert.equal(g.post(request()).code, 'unsure');
    const count = g.sent.length;
    g.sendMode = 'ok';
    assert.equal(g.post(request()).code, 'unsure');
    assert.equal(g.sent.length, count);
  }
});

test('trouble noting a sent email still reports success, and never resends', () => {
  const g = fakeGoogle();
  g.failSentNote = true;
  assert.equal(g.post(request()).status, 'sent');
  assert.equal(g.post(request()).code, 'unsure');
  assert.equal(g.sent.length, 1);
});

test('failures known to happen before sending can be retried', () => {
  const g = fakeGoogle();
  g.quota = 0;
  assert.equal(g.post(request()).code, 'daily_limit');
  g.quota = null;
  assert.equal(g.post(request()).code, 'not_authorised');
  g.quota = 5;
  g.locked = true;
  assert.equal(g.post(request()).code, 'busy');
  g.locked = false;
  assert.equal(g.post(request()).status, 'sent');
});

test('bad requests get clear errors', () => {
  const g = fakeGoogle();
  for (const raw of ['', 'not json', 'null', '5']) assert.equal(g.postRaw(raw).code, 'bad_request');
  assert.equal(g.post(request({ version: 2 })).code, 'wrong_version');
  assert.equal(g.post(request({ action: 'x' })).code, 'bad_request');
  assert.equal(g.post(request({ entry: null })).code, 'bad_request');
  assert.equal(g.post(request({}, { id: 'short' })).code, 'bad_request');
  assert.equal(g.post(request({}, { text: '  \n' })).code, 'empty');
  assert.equal(g.post(request({}, { text: '🌧️'.repeat(40000) })).code, 'too_long');
  assert.equal(g.post(request({}, { attachments: [{}] })).code, 'attachments_not_supported');
  assert.equal(g.sent.length, 0);
});

test('titles stay on one line and may be empty', () => {
  const g = fakeGoogle();
  g.post(request({}, { title: 'a\r\nBcc: x' }));
  g.post(request({}, { title: '', id: 'b'.repeat(32) }));
  assert.equal(g.sent[0].subject, 'Journal: 27 Dec 2026, 3:20 PM: a Bcc: x');
  assert.equal(g.sent[1].subject, 'Journal: 27 Dec 2026, 3:20 PM');
});

test('Test checks everything but sends nothing', () => {
  const g = fakeGoogle();
  assert.equal(g.post(request({ action: 'test' })).status, 'ready');
  assert.equal(g.sent.length, 0);
});

test('old IDs are forgotten, recent ones and settings are kept', () => {
  const g = fakeGoogle({
    entry_old: JSON.stringify({ status: 'sent', at: 1 }),
    entry_new: JSON.stringify({ status: 'sent', at: Date.now() }),
  });
  g.post(request());
  assert.ok(!('entry_old' in g.props));
  assert.ok('entry_new' in g.props && 'PASSCODE' in g.props && 'JOURNAL_EMAIL' in g.props);
});

test('without a usable phone clock, falls back to the script time zone', () => {
  const g = fakeGoogle();
  g.post(request({}, { utcOffsetMinutes: 'x' }));
  assert.equal(g.sent[0].subject, 'Journal: 27 Dec 2026, 11:20 PM: My title');
});
