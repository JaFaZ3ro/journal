# Journal

Type an entry on your iPhone, tap Send, and it arrives as an email in your
journal inbox.

This repo is public. **Never put your email, passcode, sender link or entries in
it.** They belong only in Google and on your phone.

## Set it up (about 15 minutes)

Do parts 1 to 3 on a computer if you can.

### 1. Create the sender in Google
1. Sign in to the Google account that should send the emails, then go to
   [script.google.com](https://script.google.com) and choose **New project**.
2. Delete what's in the editor. Open [`Code.gs`](Code.gs) here, copy all of it,
   paste it in, and press the **Save** icon.
3. Click the gear on the left (**Project Settings**). Under **Script
   Properties**, choose **Add script property** and add these two:

   | Property | Value |
   |---|---|
   | `PASSCODE` | A long, random passcode, 20 or more characters |
   | `JOURNAL_EMAIL` | Your journal inbox address |

4. Choose **Save script properties**.

### 2. Publish the sender
1. At the top right, choose **Deploy > New deployment**.
2. Click the gear beside "Select type" and choose **Web app**.
3. Set **Execute as** to **Me** and **Who has access** to **Anyone** (not "Anyone
   with Google account").
4. Choose **Deploy**, then **Authorize access**, and pick your account. Google may
   warn that it hasn't verified this app. That's expected, because it's your own
   script: choose **Advanced**, then **Go to (project name)**, then **Allow**.
5. Copy the **Web app URL**. It ends in `/exec`. This is your sender link. Keep it
   private.

### 3. Turn on GitHub Pages
1. In this repo, go to **Settings > Pages**.
2. Under **Source**, choose **Deploy from a branch**. Pick **main** and
   **/ (root)**, then **Save**.
3. After a minute or two, the page shows your app's web address.

### 4. Put it on your iPhone
1. Open that web address in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Open Journal **from the Home Screen icon** and tap **Settings**. Settings typed
   in Safari don't carry over to the icon.
4. Paste your sender link, type your passcode, and tap **Test**.
5. When it says it works, send yourself a real entry and check your inbox. Look in
   spam the first time.

## If something goes wrong

| Message | What to do |
|---|---|
| The passcode is wrong | Make it match `PASSCODE` in Script Properties. |
| Couldn't reach the sender | Check your internet and the link, and that access is set to **Anyone**. |
| May or may not have been sent | Check your inbox, then tap the button that matches what you find. |
| Daily email limit is used up | Try again tomorrow. Your draft stays on your phone. |

- **To change your passcode or inbox:** edit Script Properties. It takes effect
  right away. If you changed the passcode, update it on your phone too.
- **When `Code.gs` changes:** paste the new version into Google and save. Then
  choose **Deploy > Manage deployments**, click the pencil, set **Version** to
  **New version**, and choose **Deploy**. Your link stays the same.
- **Drafts live only on your phone.** Deleting the app's icon can delete an unsent
  draft and your settings.
