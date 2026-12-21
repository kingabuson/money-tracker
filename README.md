# Pocket

A personal money tracker for iPhone. It runs as a web app you add to your home screen, works offline, and keeps every number on the phone. There’s no login, no bank connection and no server that stores your data.

## What it does

- **Sources.** Jupiter (with Google Pay, Amazon Pay UPI or card as the method), the Amazon Pay balance, cash, and a friend’s credit card. Spending on the friend’s card counts as money you owe her, split by who swiped it. It follows her cycle (the bill closes on the 21st and is due on the 8th) and has a “Paid her back” settle-up.
- **Shared Amazon Pay wallet.** You both top it up (usually from the friend’s card) and spend from it for buses, autos and meals together. **+ → Top up** records money going in. A card top-up adds to what you both owe her, half each; a top-up from your own Jupiter means your partner owes you half. Spends paid with **Amazon bal.** default to shared and come out of the wallet. No wallet spend changes who owes whom: the card top-ups are already split as card debt. Home shows the wallet balance.
- **Jupiter Pots.** Type what’s in your pots (Settings → Jupiter Pots); moves to and from pots in later statements keep it current. Pot moves are savings, never spend.
- **Starting balances.** Type in what people owe as of a date (Settings → Starting balances). Bank lines and bank messages from that day or earlier still count as spending but don’t change those balances again, so importing old statements never double-counts a repayment.
- **Partner split.** Each spend records who paid and whose it is: me, partner or shared. Shared spends are split 50/50, and a running balance shows who owes whom.
- **Housemate.** He works out the monthly house bill and you pay it later, often a month late. House groceries you pay for come off what you owe. A starting balance handles anything carried over.
- **People.** Money you lend or borrow outside those flows, with a balance per person.
- **Everyday wallet payments sort themselves.** Amazon Pay receipts don’t name who was paid, so on weekdays Pocket goes by amount and time: ₹120 is the bus, ₹50–70 just before the morning bus or after the evening one is an auto, and ₹40–70 in between is tea. These are marked as guesses until you change or keep them. The amounts are in `ROUTINE` in `js/logic.js`.
- **Gift cards and cashback** added to the Amazon Pay balance are free money in the joint wallet: nobody owes anything for them. Pocket can’t tell which part of the balance paid for something, so it doesn’t try.
- **Balance check.** When a bank SMS states the balance left (or you type in Jupiter’s balance), Pocket compares it with its own figure. If they differ, Home says how much came in or went out that Pocket has no payment for, with **Add it** to record it. Jupiter shows the bank’s figure straight away, and the added payment doesn’t move it twice. Importing a statement that covers that day clears the note.
- **Paid back for a spend.** Money in filed under a spending category (say Food, when a friend pays back the lunch you covered) is a refund: it comes off that category instead of counting as income. A rule on the friend’s UPI handle files these by itself.
- **Rent.** Budgets start with “Rent this month”: Not paid until a payment to the housemate (or a spend filed as Rent) lands in the budget month, then Paid with the amount and date. The housemate’s bill itself doesn’t count as paying. While unpaid it says what the housemate’s balance will change about it. Tap it to open the housemate.
- **Balance breakdown.** Tap the housemate or a person on Home to see what makes up their balance: the parts of the starting balance, then what was added since, grouped (house spends by category, bills, payments; lent, paid back, borrowed). The parts of a starting balance are set from the Mac (`houseOpeningParts` in settings, `openingParts` on a person), each as `{ label, amount }` in paise, positive when they owe you. Anything the parts don’t cover shows as one more line.
- **Budgets and alerts.** Set a monthly limit per category. You get a warning when you reach the alert level (80% by default) and another when you go over: a banner on Home and a toast when you save.
- **Bank check.** Import the Jupiter statement (.xlsx or .csv). The app matches it against what you added by amount and direction, within 3 days. It flags entries that aren’t in the bank, entries added twice, and identical bank lines on the same day. New bank lines get a category from rules you can edit. Lines without a rule are grouped by payee, so one choice sorts them all and can save a rule for next time.
- **Salary.** Finds the steady monthly credit from your employer without needing its name, and shows income against spend for each salary month. Only the salary counts as income: money people send you (paying back, splitting a bill) doesn’t. Home’s month card shows what’s left of the salary: the salary, plus money people sent back, less everything that left Jupiter that month (spending including Kuri, loan and debt payments, money lent, things paid for others, Amazon Pay top-ups). Money put in Pots still counts as yours. Insights opens with a ring of where the salary went, each part listing who or what took most of it. “Money you have” on Home is Jupiter plus the Amazon Pay balance; Pots are shown but not counted. The month runs from the second-last working day to the next one, or you can switch to calendar months in Settings.
- **Subscriptions.** Finds monthly repeats with steady amounts that are still running. Payments to people are left out. Keep or dismiss each one; the monthly total of the ones you keep is shown.
- **Goals.** For example a home deposit or a scooter: set a target and log what you put aside.
- **Quick add.** Tap +, type the amount, tap a category, tap Save.

## Install on iPhone

1. Open the app’s link in **Safari**.
2. Tap **Share**, then **Add to Home Screen**. Leave **Open as Web App** on and tap **Add**.
3. From then on, always open **Pocket** from the home screen. Safari and the home-screen app keep separate copies of the data.

After the first open, the app works with no connection.

## Back up your data

Your data lives only on the phone. If you delete the app, or iOS clears its storage, the data is gone. So back up regularly:

- **Settings → Back up** saves a `money-backup-YYYY-MM-DD.json` file through the share sheet. Save it to Files, iCloud Drive, or wherever you like.
- **Settings → Restore** reads a backup file and replaces everything on the phone.
- Home shows a reminder if you haven’t backed up for a while.

Backup files contain your finances. Don’t post them anywhere public.

## Import the Jupiter statement

In Jupiter, open **Statements**, pick a date range and download it as **Excel**. In Pocket, go to **Bank → Choose statement** and pick the file. It’s read on the phone and never uploaded. Choose how far back to add (this month, 3 months, 6 months or everything), then tap **Check & add**. Re-importing the same lines never adds them twice.

## Bank messages add themselves (message server)

Every Jupiter debit or credit SMS can turn into an entry without typing. An iPhone automation forwards the SMS to a small private server (a Cloudflare Worker in `worker/`), which holds it until the app collects it. Each time you open Money, it picks up waiting messages, files them with your rules (Swiggy → Food, BMTC → Transport) and deletes them from the server. Anything it can’t place is marked for you to sort, and it remembers your answer.

What the server keeps, and for how long:

- Only messages that report money moving (“debited”, “credited”, “spent”…). It refuses anything that looks like an OTP, verification code or password, and alerts about payments that haven’t happened yet.
- Messages are deleted once the app collects them, and delete themselves after 3 days if it never does.
- Two keys: the **phone key** can only add messages; the **app key** can only read and clear them. Both live in `private/server-keys.txt` on the Mac, never in this repository.
- The server only answers the app’s own address (CORS), and a message sent twice is stored once.
- Messages are readable on the server while they wait, because iPhone Shortcuts can’t encrypt. That’s the trade-off for not having to tap anything.

### Set up the Shortcut (once, on the iPhone)

1. **Shortcuts → Shortcuts tab → +**. Name it **Send to Money**.
2. Add **Get Contents of URL**. URL: your server address followed by `/sms`. Tap **Show More**:
   - Method: **POST**
   - Headers: add `Authorization` with the value `Bearer ` followed by the phone key
   - Request Body: **JSON**, add a Text field named `text` with the value **Shortcut Input**
3. Tap the shortcut’s **ⓘ** and turn on **Receive what’s shared** (Text) so automations can pass the message in.
4. **Automation tab → + → Message**. **Message Contains**: `debited`. Choose **Run Immediately** and turn off **Notify When Run**. Tap **Next**, then **New Blank Automation**, add **Run Shortcut → Send to Money**, and set its input to **Shortcut Input** (the message).
5. Repeat step 4 with `credited`.

Then open Pocket → **Settings → Bank messages**, paste the server address and the app key, and save. Send yourself ₹1 to check: open the app and it should appear.

Some iOS versions still ask before running a message automation. If yours does, tap **Run**; it remembers.

### Deploy or update the server

```sh
cd worker
npm install
npx wrangler login                      # opens Cloudflare to approve
npx wrangler kv namespace create INBOX  # put the id it prints into wrangler.toml
npx wrangler secret put PHONE_KEY
npx wrangler secret put APP_KEY
npx wrangler deploy
```

For local testing, put both keys in `worker/.dev.vars` (ignored by git) and run `npm run dev`.



### Amazon Pay payments (email)

Paying from the Amazon Pay balance sends no bank SMS, but Amazon emails a receipt whose subject reads “Your payment of ₹ 478.0 to Blinkit. was successful”. An iPhone automation on that email sends just the subject to the same server:

**Automation tab → + → Email**. **Sender**: Amazon Pay India. **Subject Contains**: `Your payment of`. **Run Immediately**, Notify When Run off. Then **Run Shortcut → Send to Money**, and set its input to **Shortcut Input → Subject** (tap the variable and pick Subject, not the whole email).

The email needs to arrive in Apple's Mail app, and the automation runs only when Mail downloads it. Gmail can't push to Apple Mail, so set **Settings → Apps → Mail → Mail Accounts → Fetch New Data** to Fetch, Every 15 Minutes, or open Mail to fetch at once. Each email becomes a shared spend from the Amazon Pay balance. If you paid with Amazon Pay UPI from Jupiter instead, the bank SMS for the same payment turns it into one Jupiter spend, not two.

Pull down at the top of any screen in Pocket to check the server straight away (Settings → Check now does the same). Pocket also checks when it opens and again eight seconds later, in case the Shortcut was still sending.

To see whether a payment reached the server: `curl -H "Authorization: Bearer $ADMIN_KEY" …/status` lists when messages arrived and were collected, never their text. The log clears itself after 3 days.

## Fixes from the Mac

Corrections made on the Mac (filing an old payment, adding a card bill, changing a rule) reach the phone through the same message server, so there's no need to AirDrop a backup and restore it.

1. Write the change as a small JSON file: `{ "note": "...", "ops": [ ... ] }`. The allowed ops are listed above `applyPatch` in `js/logic.js`. A fix can never change the server address or key.
2. Run `node tools/send-fix.mjs fix.json`. It checks every op against the private copy first, refuses to send anything the phone would skip, queues it on the server and updates `private/starter-backup.json` to match.
3. The next time Pocket opens it applies the fix, says “Updated from your Mac”, and the server deletes it. Fixes not picked up within 30 days delete themselves.

The server key for this (`ADMIN_KEY`) lives only in `private/server-keys.txt` and in Cloudflare's secrets. The phone's app key can't send fixes.

## Paste SMS and quick-add links

**Paste SMS** on Home reads a bank SMS from the clipboard and fills in the amount and merchant. For your own shortcuts you can also open `…/index.html?add&amount=250&merchant=Cafe`, which prefills the add sheet when opened in a browser.

## About notifications

Budget alerts show inside the app: a banner on Home, and a toast when you save a spend or when bank messages come in and push a category over. Lock-screen alerts (web push) would need the message server to know your limits and spending; that isn’t built.

## Privacy

- No analytics, trackers or third-party requests. Fonts and icons are bundled with the app. The only network call is to your own message server, if you set one up.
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
- **pull-to-reveal**: pull-to-refresh is a gesture, so it has a button that does the same thing (Settings → Check now). The guide’s `scroll-initial-target` doesn’t fit a refresh that leaves nothing on screen, so the indicator is a fixed element driven by passive touch listeners.
- **tooltip**: the Insights line chart shows its values in an inline readout that updates on touch, pointer and arrow keys, not a hover-only tooltip, because the figures are needed to act on. Every chart also has a table view.

Type is Geist (SIL Open Font License), self-hosted.
