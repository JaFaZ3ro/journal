'use strict';
// Drives the real app in a phone-sized browser, answered by the real Code.gs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const { fakeGoogle } = require('./fake-google');

const LINK = 'https://script.google.com/macros/s/FAKE/exec';
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let server, browser, base;

test.before(async () => {
  server = http.createServer((req, res) => {
    const file = path.join(root, req.url === '/journal/' ? 'index.html' : req.url.replace('/journal/', ''));
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
  }).listen(0);
  await new Promise((done) => server.once('listening', done));
  base = `http://localhost:${server.address().port}/journal/`;
  browser = await chromium.launch();
});
test.after(async () => { await browser.close(); server.close(); });

async function open({ setUp = true, colorScheme = 'light' } = {}) {
  const google = fakeGoogle();
  const net = { mode: 'ok', requests: [], others: [], errors: [], google };
  const context = await browser.newContext({ ...devices['iPhone 13'], colorScheme, timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith(LINK)) net.others.push(r.url()); });
  page.on('pageerror', (e) => net.errors.push(String(e)));
  await context.route('https://script.google.com/**', async (route) => {
    const req = route.request();
    net.requests.push({ method: req.method(), type: req.headers()['content-type'], body: req.postData() });
    if (net.mode === 'offline') return route.abort();
    const reply = google.postRaw(req.postData());
    if (net.mode === 'reply-lost') return route.abort();
    if (net.mode === 'html') return route.fulfill({ body: '<html>Sign in</html>', headers: { 'Access-Control-Allow-Origin': '*' } });
    if (net.mode === 'wrong-id') reply.id = 'different';
    if (net.wait) await net.wait;
    return route.fulfill({ json: reply, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.goto(base);
  if (setUp) {
    await page.click('#open-settings');
    await page.fill('#sender-link', LINK);
    await page.fill('#passcode', 'test-passcode-only');
    await page.click('#close-settings');
  }
  return { page, net, google, context };
}
const status = (page, words) => page.locator('#status', { hasText: words }).waitFor({ timeout: 5000 });
const text = (page) => page.inputValue('#text');

test('Send emails the entry, then clears the draft', async () => {
  const { page, net, google, context } = await open();
  await page.fill('#title', 'Rain');
  await page.fill('#text', 'Line one\nLine two');
  await page.click('#send');
  await status(page, 'Sent to your journal.');
  assert.equal(await text(page), '');
  assert.equal(google.sent.length, 1);
  const phoneTime = new Date(JSON.parse(net.requests[0].body).entry.createdAt)
    .toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
  assert.match(google.sent[0].subject, /^Journal: \d.*: Rain$/);
  assert.ok(google.sent[0].subject.includes(phoneTime));
  assert.match(net.requests[0].type, /^text\/plain/);
  await page.reload();
  assert.equal(await text(page), '');
  assert.deepEqual(net.others, []);
  assert.deepEqual(net.errors, []);
  await context.close();
});

test('the draft survives closing the app', async () => {
  const { page, context } = await open();
  await page.fill('#title', 'T');
  await page.fill('#text', 'keep me');
  await page.reload();
  assert.equal(await text(page), 'keep me');
  assert.equal(await page.inputValue('#title'), 'T');
  await context.close();
});

test('every kind of failure keeps the draft', async () => {
  const { page, net, google, context } = await open();
  await page.fill('#text', 'precious');
  for (const [mode, words] of [['offline', 'Couldn\'t reach'], ['html', 'not like your sender'], ['wrong-id', 'didn\'t confirm']]) {
    net.mode = mode;
    await page.click('#send');
    await status(page, words);
    assert.equal(await text(page), 'precious');
  }
  net.mode = 'ok';
  google.props.PASSCODE = 'changed';
  await page.click('#send');
  await status(page, 'passcode is wrong');
  await page.reload();
  assert.equal(await text(page), 'precious');
  await context.close();
});

test('if the reply is lost, sending again (even after closing) gives one email', async () => {
  const { page, net, google, context } = await open();
  await page.fill('#text', 'once only');
  net.mode = 'reply-lost';
  await page.click('#send');
  await status(page, 'Your draft is safe');
  await page.reload();
  net.mode = 'ok';
  await page.click('#send');
  await status(page, 'Sent to your journal.');
  assert.equal(google.sent.length, 1);
  await context.close();
});

test('words changed after a lost reply are still sent', async () => {
  const { page, net, google, context } = await open();
  await page.fill('#text', 'first');
  net.mode = 'reply-lost';
  await page.click('#send');
  await status(page, 'Your draft is safe');
  net.mode = 'ok';
  await page.fill('#text', 'first, plus more');
  await page.click('#send');
  await status(page, 'Sent to your journal.');
  assert.equal(google.sent.at(-1).body, 'first, plus more');
  await context.close();
});

test('when unsure, you choose: clear it or send it again', async () => {
  const { page, google, context } = await open();
  await page.fill('#text', 'maybe');
  google.sendMode = 'throw-before';
  await page.click('#send');
  await page.click('#send-again');
  await page.locator('#send:not([disabled])').waitFor();
  assert.equal(await text(page), 'maybe');
  google.sendMode = 'ok';
  await page.click('#send-again');
  await status(page, 'Sent to your journal.');
  assert.equal(google.sent.length, 1);
  google.sendMode = 'throw-after';
  await page.fill('#text', 'arrived');
  await page.click('#send');
  await page.click('#it-arrived');
  assert.equal(await text(page), '');
  await context.close();
});

test('double taps send once, and the words are locked while sending', async () => {
  const { page, net, google, context } = await open();
  let go;
  net.wait = new Promise((r) => { go = r; });
  await page.fill('#text', 'tap tap');
  await page.evaluate(() => { document.getElementById('send').click(); document.getElementById('send').click(); });
  assert.equal(await page.locator('#text').evaluate((el) => el.readOnly), true);
  go();
  await status(page, 'Sent to your journal.');
  assert.equal(net.requests.length, 1);
  assert.equal(google.sent.length, 1);
  await context.close();
});

test('Settings are remembered, and Test gives clear answers without emailing', async () => {
  const { page, google, context } = await open({ setUp: false });
  const result = (words) => page.locator('#test-status', { hasText: words }).waitFor({ timeout: 5000 });
  await status(page, 'add your sender link');
  await page.click('#open-settings');
  await page.click('#test');
  await result('Add your sender link');
  await page.fill('#sender-link', 'https://evil.example/exec');
  await page.click('#test');
  await result('doesn\'t look right');
  await page.fill('#sender-link', LINK);
  await page.fill('#passcode', 'wrong');
  await page.click('#test');
  await result('passcode is wrong');
  await page.fill('#passcode', 'test-passcode-only');
  await page.click('#test');
  await result('It works');
  assert.equal(google.sent.length, 0);
  await page.reload();
  assert.equal(await page.inputValue('#sender-link'), LINK);
  assert.equal(await page.inputValue('#passcode'), 'test-passcode-only');
  await context.close();
});

test('Home Screen files exist', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  for (const icon of [...manifest.icons.map((i) => i.src), 'icons/icon-180.png']) assert.ok(fs.existsSync(path.join(root, icon)));
});

test('screenshots, when SHOTS names a folder', { skip: !process.env.SHOTS }, async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { page, context } = await open({ colorScheme });
    const shot = (name) => page.screenshot({ path: path.join(process.env.SHOTS, `${colorScheme}-${name}.png`) });
    await shot('empty');
    await page.fill('#title', 'First snow');
    await page.fill('#text', 'Walked the long way home tonight. Everything was quiet, and the street lights looked soft.\n\nMade soup.');
    await shot('writing');
    await page.click('#open-settings');
    await page.click('#test');
    await page.locator('#test-status', { hasText: 'It works' }).waitFor();
    await shot('settings');
    await context.close();
  }
});
