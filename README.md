# Money

A personal money tracker for iPhone. It runs as a web app you add to your home screen, works offline, and keeps every number on the phone. There’s no login, no bank connection and no server that stores your data.

## What it does

- **Sources.** Jupiter (with Google Pay, Amazon Pay UPI or card as the method), the Amazon Pay balance, cash, and a friend’s credit card. Spending on the friend’s card counts as money you owe her, split by who swiped it. It follows her cycle (the bill closes on the 21st and is due on the 8th) and has a “Paid her back” settle-up.
- **Shared Amazon Pay wallet.** You both top it up (usually from the friend’s card) and spend from it for buses, autos and meals together. **+ → Top up** records money going in. A card top-up adds to what you both owe her, half each; a top-up from your own Jupiter means your partner owes you half. Spends paid with **Amazon bal.** default to shared and come out of the wallet. Only a spend for one of you changes who owes whom. Home shows the wallet balance.
- **Jupiter Pots.** Type what’s in your pots (Settings → Jupiter Pots); moves to and from pots in later statements keep it current. Pot moves are savings, never spend.
- **Starting balances.** Type in what people owe as of a date (Settings → Starting balances). Bank lines from that day or earlier still count as spending but don’t change those balances again, so importing old statements never double-counts a repayment.
- **Partner split.** Each spend records who paid and whose it is: me, partner or shared. Shared spends are split 50/50, and a running balance shows who owes whom.
- **Housemate.** He works out the monthly house bill and you pay it later, often a month late. House groceries you pay for come off what you owe. A starting balance handles anything carried over.
- **People.** Money you lend or borrow outside those flows, with a balance per person.
- **Budgets and alerts.** Set a monthly limit per category. You get a warning when you reach the alert level (80% by default) and another when you go over: a banner on Home and a toast when you save.
- **Bank check.** Import the Jupiter statement (.xlsx or .csv). The app matches it against what you added by amount and direction, within 3 days. It flags entries that aren’t in the bank, entries added twice, and identical bank lines on the same day. New bank lines get a category from rules you can edit. Lines without a rule are grouped by payee, so one choice sorts them all and can save a rule for next time.
- **Salary.** Finds the steady monthly credit from your employer without needing its name, and shows income against spend for each salary month. The month runs from the second-last working day to the next one, or you can switch to calendar months in Settings.
- **Subscriptions.** Finds monthly repeats with steady amounts that are still running. Payments to people are left out. Keep or dismiss each one; the monthly total of the ones you keep is shown.
- **Goals.** For example a home deposit or a scooter: set a target and log what you put aside.
- **Quick add.** Tap +, type the amount, tap a category, tap Save.

## Install on iPhone

1. Open the app’s link in **Safari**.
2. Tap **Share**, then **Add to Home Screen**. Leave **Open as Web App** on and tap **Add**.
3. From then on, always open **Money** from the home screen. Safari and the home-screen app keep separate copies of the data.

After the first open, the app works with no connection.

## Back up your data

Your data lives only on the phone. If you delete the app, or iOS clears its storage, the data is gone. So back up regularly:

- **Settings → Back up** saves a `money-backup-YYYY-MM-DD.json` file through the share sheet. Save it to Files, iCloud Drive, or wherever you like.
- **Settings → Restore** reads a backup file and replaces everything on the phone.
- Home shows a reminder if you haven’t backed up for a while.

Backup files contain your finances. Don’t post them anywhere public.

## Import the Jupiter statement

In Jupiter, open **Statements**, pick a date range and download it as **Excel**. In Money, go to **Bank → Choose statement** and pick the file. It’s read on the phone and never uploaded. Choose how far back to add (this month, 3 months, 6 months or everything), then tap **Check & add**. Re-importing the same lines never adds them twice.

## iOS Shortcuts recipe (optional)

An iPhone shortcut can’t open a home-screen web app at a specific address, so this recipe uses the clipboard:

1. Open **Shortcuts → Automation → + → Message**.
2. Set **Message contains** to `debited` and **Sender** to your bank’s SMS sender. Choose **Run Immediately**.
3. Add the actions **Copy to Clipboard** (input: *Shortcut Input → Message*) and **Show Notification** (“Bank SMS copied: open Money”).
4. When the notification appears, open Money and tap **Paste SMS** on Home (or the clipboard button in the add sheet). The amount and merchant are filled in; pick a category and save.

For your own shortcuts you can also open `…/index.html?add&amount=250&merchant=Cafe`. It prefills the add sheet when opened in a browser.

## About notifications

Budget alerts show inside the app: a banner on Home and a toast when you save. iOS can deliver web push to home-screen apps, but only through a push server holding subscription keys. That would mean running a server tied to your spending, which this app deliberately doesn’t have. So there are no lock-screen alerts.

## Privacy

- No accounts, analytics, trackers or third-party requests. Fonts and icons are bundled with the app.
- Data is stored in the phone’s IndexedDB. Statements are parsed on the device.
- The hosted copy is only the app’s code. `.gitignore` keeps statements (`*.xlsx`, `*.csv`, `*.pdf`) and backups out of the repository.

## Develop

No build step and no dependencies.

```bash
npm run serve
```

Then open http://127.0.0.1:5174. On localhost the service worker is off unless you add `?sw` to the address, so changes show up on reload. Bump `VERSION` in `sw.js` when you release, so installed copies pick up the new files.

```bash
npm test
```

The tests use made-up data in `tests/fixtures/`.

## Design and build notes

This app was built following Google’s Modern Web Guidance (Chrome team). Guides applied:

- **dialog**: sheets use the native `<dialog>` opened with `showModal()`, with no `role="dialog"`, focus trap or Esc handler added on top.
- **platform-controls-dismiss-dialog**: `closedby="any"` lets a tap outside close a sheet, with a pointer-based fallback where it isn’t supported.
- **persistent-toast-notifications**: toasts use `popover="manual"` so they don’t light-dismiss, and are announced in a live region.
- **motion**: sheet entry and exit use `@starting-style`, `transition-behavior: allow-discrete` and `overlay`, with a reduced-motion version.
- **dark-mode**: colour tokens use `light-dark()` with `color-scheme: light dark`. Raised layers get lighter surfaces instead of shadows.
- **form-factor-adaptation**: `viewport-fit=cover`, with safe-area insets on the tab bar and sheets, and `dvh` units.
- **privacy**: no third-party requests, and data stays on the device.

Type is Geist with Instrument Serif for display headings (both SIL Open Font License), self-hosted.
