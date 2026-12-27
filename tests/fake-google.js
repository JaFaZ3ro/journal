'use strict';
// Runs the real Code.gs against a stand-in for Google's services.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeGoogle(properties = {}) {
  const g = {
    props: { PASSCODE: 'test-passcode-only', JOURNAL_EMAIL: 'inbox@example.com', ...properties },
    sent: [], quota: 100, locked: false, sendMode: 'ok', failSentNote: false,
  };
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in g.props ? g.props[k] : null),
      setProperty: (k, v) => {
        if (g.failSentNote && v.includes('"sent"')) throw new Error('storage');
        g.props[k] = String(v);
      },
      deleteProperty: (k) => { delete g.props[k]; },
      getProperties: () => ({ ...g.props }),
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !g.locked, releaseLock() {} }) },
    MailApp: {
      getRemainingDailyQuota() { if (g.quota === null) throw new Error('permission'); return g.quota; },
      sendEmail(mail) {
        if (g.sendMode === 'throw-before') throw new Error('service');
        g.sent.push({ ...mail });
        if (g.sendMode === 'throw-after') throw new Error('service');
      },
    },
    Utilities: {
      newBlob: (s) => ({ getBytes: () => Buffer.from(s) }),
      formatDate(date, timeZone, pattern) {
        if (pattern !== 'd MMM yyyy, h:mm a') throw new Error('unexpected pattern');
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
          timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
        }).formatToParts(date).map((x) => [x.type, x.value]));
        return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod}`;
      },
    },
    Session: { getScriptTimeZone: () => 'UTC' },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } }),
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), context);
  g.postRaw = (contents) => JSON.parse(context.doPost({ postData: { contents } }).text);
  g.post = (body) => g.postRaw(JSON.stringify(body));
  return g;
}
module.exports = { fakeGoogle };
