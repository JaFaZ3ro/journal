'use strict';
// This repo is public. Fails if a real email address or sender link gets into it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
test('no real email addresses or sender links in any file', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter((f) => f && !f.endsWith('.png') && fs.existsSync(path.join(root, f)));
  for (const file of files) {
    const words = fs.readFileSync(path.join(root, file), 'utf8');
    const emails = (words.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).filter((e) => !/@example\.(com|net)$/.test(e));
    assert.equal(emails.length, 0, `${file} contains an email address`);
    assert.doesNotMatch(words, /\/s\/AKfy[\w-]+/, `${file} contains a sender link`);
  }
});
