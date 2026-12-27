/**
 * Journal sender. Runs in Google Apps Script as a web app
 * (Execute as: Me, Who has access: Anyone).
 *
 * Set these in Project Settings > Script Properties. Never type them in here:
 *   PASSCODE       a long, random passcode
 *   JOURNAL_EMAIL  the one address entries are sent to
 *
 * Every reply is JSON: { ok: true, status, ... } or { ok: false, code, message }.
 */

var FORMAT_VERSION = 1;
var MAX_TITLE_CHARS = 150;
var MAX_TEXT_BYTES = 180000; // Google allows about 200 KB per email body.
var ENTRY_PREFIX = 'entry_';
var KEEP_IDS_DAYS = 90;
var KEEP_IDS_MAX = 2000;

function doGet() {
  return ContentService.createTextOutput('The journal sender is running.');
}

function doPost(e) {
  var result;
  try {
    result = handleRequest_(e);
  } catch (err) {
    // Never include details: they could contain private text.
    result = fail_('server_error', 'The sender hit a problem. Your entry was not confirmed. Please try again.');
  }
  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleRequest_(e) {
  var request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    request = null;
  }
  if (!request || typeof request !== 'object') {
    return fail_('bad_request', 'The sender could not read that request.');
  }

  var props = PropertiesService.getScriptProperties();
  var passcode = (props.getProperty('PASSCODE') || '').trim();
  var journalEmail = (props.getProperty('JOURNAL_EMAIL') || '').trim();

  if (!passcode) {
    return fail_('not_set_up', 'The sender has no PASSCODE yet. Add it in Script Properties.');
  }
  if (typeof request.passcode !== 'string' || !sameText_(request.passcode.trim(), passcode)) {
    return fail_('wrong_passcode', 'The passcode is wrong. Check it in Settings.');
  }
  // Exactly one address, so a stray comma can't add a second recipient.
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(journalEmail)) {
    return fail_('not_set_up', 'JOURNAL_EMAIL is missing or is not one email address. Check it in Script Properties.');
  }
  if (request.version !== FORMAT_VERSION) {
    return fail_('wrong_version', 'The app and the sender are different versions. Update Code.gs in Google.');
  }

  if (request.action === 'test') {
    var problem = mailProblem_();
    return problem || { ok: true, status: 'ready', message: 'The sender is ready.' };
  }
  if (request.action === 'send') {
    return sendEntry_(request.entry, props, journalEmail);
  }
  return fail_('bad_request', 'The sender did not understand that request.');
}

function sendEntry_(entry, props, journalEmail) {
  if (!entry || typeof entry !== 'object') {
    return fail_('bad_request', 'The entry was missing.');
  }
  if (typeof entry.id !== 'string' || !/^[A-Za-z0-9-]{16,64}$/.test(entry.id)) {
    return fail_('bad_request', 'The entry had no valid ID.');
  }
  if (typeof entry.text !== 'string' || !entry.text.trim()) {
    return fail_('empty', 'The entry is empty.');
  }
  // Room for photos and video later. Until then, refuse rather than drop them.
  if (entry.attachments && entry.attachments.length) {
    return fail_('attachments_not_supported', 'This sender can only send text for now.');
  }
  if (Utilities.newBlob(entry.text).getBytes().length > MAX_TEXT_BYTES) {
    return fail_('too_long', 'This entry is too long for one email. Split it into two.');
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return fail_('busy', 'The sender is busy. Please try again in a moment.');
  }
  try {
    var key = ENTRY_PREFIX + entry.id;
    var earlier = props.getProperty(key);
    if (earlier) {
      if (JSON.parse(earlier).status === 'sent') {
        return { ok: true, status: 'already_sent', id: entry.id, message: 'This entry was already sent.' };
      }
      return unsure_();
    }

    var problem = mailProblem_();
    if (problem) return problem;

    // Written down before sending. If Google stops halfway, a retry finds this
    // note and asks, rather than risking a second email.
    props.setProperty(key, JSON.stringify({ status: 'sending', at: Date.now() }));
    try {
      MailApp.sendEmail(buildEmail_(entry, journalEmail));
    } catch (err) {
      return unsure_();
    }

    // The email has gone. Tidying-up trouble must not turn that into a failure.
    try {
      props.setProperty(key, JSON.stringify({ status: 'sent', at: Date.now() }));
      forgetOldIds_(props);
    } catch (err) {}
    return { ok: true, status: 'sent', id: entry.id, message: 'Sent.' };
  } finally {
    lock.releaseLock();
  }
}

function buildEmail_(entry, journalEmail) {
  var when = new Date(entry.createdAt);
  if (typeof entry.createdAt !== 'string' || isNaN(when.getTime())) when = new Date();
  // The phone says how far its clock is from UTC, so the time always matches the
  // phone even if Google's list of time zones is out of date.
  var offset = entry.utcOffsetMinutes;
  var zone = Session.getScriptTimeZone();
  if (typeof offset === 'number' && Math.abs(offset) <= 14 * 60) {
    when = new Date(when.getTime() + offset * 60000);
    zone = 'UTC';
  }
  var title = typeof entry.title === 'string' ? entry.title.replace(/\s+/g, ' ').trim() : '';
  title = Array.from(title).slice(0, MAX_TITLE_CHARS).join('');

  var subject = 'Journal: ' + Utilities.formatDate(when, zone, 'd MMM yyyy, h:mm a');
  if (title) subject += ': ' + title;

  return {
    to: journalEmail,
    name: 'Journal',
    subject: subject,
    body: entry.text,
    // Same words, but keeps line breaks exactly as typed.
    htmlBody: '<div style="white-space:pre-wrap;font-size:16px;line-height:1.5">' +
      escapeHtml_(entry.text) + '</div>'
  };
}

/** Returns a failure if Google won't let us email right now, otherwise null. */
function mailProblem_() {
  var left;
  try {
    left = MailApp.getRemainingDailyQuota();
  } catch (err) {
    return fail_('not_authorised', 'Google has not given the sender permission to email. Deploy it again and allow access.');
  }
  if (left < 1) {
    return fail_('daily_limit', 'Google\'s daily email limit is used up. Try again tomorrow.');
  }
  return null;
}

function forgetOldIds_(props) {
  var all = props.getProperties();
  var seen = Object.keys(all)
    .filter(function (key) { return key.indexOf(ENTRY_PREFIX) === 0; })
    .map(function (key) { return { key: key, at: JSON.parse(all[key]).at || 0 }; })
    .sort(function (a, b) { return b.at - a.at; });
  var cutoff = Date.now() - KEEP_IDS_DAYS * 24 * 60 * 60 * 1000;
  seen.forEach(function (item, i) {
    if (i >= KEEP_IDS_MAX || item.at < cutoff) props.deleteProperty(item.key);
  });
}

/** Compares without revealing, by timing, how much of a guess was right. */
function sameText_(a, b) {
  var diff = a.length ^ b.length;
  for (var i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml_(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function unsure_() {
  return fail_('unsure', 'Google stopped partway, so this entry may or may not have been sent. Check your journal inbox.');
}

function fail_(code, message) {
  return { ok: false, code: code, message: message };
}
