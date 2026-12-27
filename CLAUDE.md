# Journal: project rules

A private journal web app for the owner's iPhone. They type an entry, tap Send,
and it arrives as an email in their journal inbox.

**The owner does not code. Use plain words. For new features, show a short plan
and wait for their OK before building.**

## Privacy (this repo is public)
- Never save the owner's email, passcode, sender link or journal entries in this
  repo: not in code, tests, docs, screenshots or commit messages. Use made-up
  values such as `inbox@example.com`.
- No trackers, analytics, outside fonts or outside scripts. The security policy
  in `index.html` blocks them; keep it strict.
- Never log entries, passcodes or addresses.

## The app (`index.html`, `style.css`, `app.js`)
- Plain HTML, CSS and JavaScript for GitHub Pages. No build step, no libraries.
- Opens to a text box with an optional title and a Send button.
- Save the draft as they type. Clear it only once the sender confirms that the
  email was sent (or the owner says it arrived).
- Settings has two boxes, sender link and passcode, saved only on the phone, and
  a Test button. Test never sends an email.
- Home Screen icon, calm look, light and dark mode.

## The sender (`Code.gs`)
- Google Apps Script web app. Execute as: Me. Access: Anyone.
- Reads `PASSCODE` and `JOURNAL_EMAIL` from Script Properties only.
- Rejects a wrong passcode.
- Sends only to `JOURNAL_EMAIL`, never to an address in the request.
- The subject has the date, time and title.
- Each entry has an ID, and a retry must never send it twice. The ID is noted
  before sending. If the outcome is unknown, reply `unsure` and let the owner
  decide. In the app, the same words reuse an ID and changed words get a new one.
- Accepts JSON sent as `text/plain` (avoids CORS problems) and returns clear
  JSON success or error messages.

## Scope
- Version 1 is text only. Photos, video and offline sending come later, when the
  owner asks. Room is left for them: `version` and `attachments` in the request,
  and `attempt` in the app's storage, which can become a waiting list.

## Checking changes
- Run `node --test tests/*.test.js` (needs Node and Playwright). It runs the real
  `Code.gs` against a stand-in for Google, the app in a phone-sized browser, and
  a check that no private details are in the repo.
- After changing `Code.gs`, remind the owner to paste it into Google and publish a
  new version. Pushing to GitHub does not update it.
