# Add Rebound to your product

A few calls cover everything: the visitor's permission, a sign-up, a feature being used, and a payment.

In the examples, `https://rebound.yourcompany.com` is wherever you run Rebound.

## 1. Report sign-ups

Load the snippet on your sign-up page, with your **public** key:

```html
<script src="https://rebound.yourcompany.com/rebound.js" data-key="rb_pub_..." data-consent="wait"></script>
```

### Waiting for permission

Rebound keeps a random id in the visitor's browser. In the EU that almost always needs their permission first, so `data-consent="wait"` keeps the snippet silent until you pass their answer on from your cookie banner:

```js
Rebound.consent(true); // or false
```

Until you pass `true`, nothing is stored or sent: `Rebound.signup(...)` resolves to `null` straight away and is sent if they agree on that page, `offer()` resolves to `null` and `deviceId()` returns `null`. `false` drops those sign-ups and forgets the browser. Pass the answer on every page: the snippet doesn't remember it.

If your visitors don't have to be asked, leave `data-consent="wait"` off and skip this call.

### The call itself

After someone creates an account, and each time they sign in, tell Rebound:

```js
Rebound.signup(user.id, user.email);
```

- `user.id` is your own id for the account: any string up to 200 characters. Use the same id later when you report payments.
- `user.email` is optional, but grouping works much better with it. Rebound never stores it in full (see [Privacy and data](privacy.md)).

Calling it again for the same id never creates a second record. Do call it at every sign-in, because that is how Rebound:

- learns the browser of people you [brought in from your own system](#accounts-from-your-own-system),
- tells two people who share a computer from one person with two accounts,
- knows an account is still in use, so it isn't deleted after the retention period.

### Single-page apps and frameworks

The snippet sets `window.Rebound` when it loads. If your sign-up form can finish before the script has loaded, wait for it:

```js
function reboundReady(fn) {
  if (window.Rebound) return fn(window.Rebound);
  document.querySelector('script[data-key]')?.addEventListener("load", () => fn(window.Rebound));
}

reboundReady((rb) => rb.signup(user.id, user.email));
```

The snippet must be loaded with a normal `<script src>` tag: it reads its own address to know where Rebound lives, so bundling or inlining it won't work.

### Reporting sign-ups from your server instead

If you'd rather not call Rebound from the browser, send the browser's id to your server with the sign-up form, and post from there:

```js
// In the browser, add this to the sign-up form data:
const device = Rebound.deviceId(); // null until the visitor has agreed
```

```sh
curl -X POST https://rebound.yourcompany.com/api/public/signup \
  -H "Content-Type: application/json" \
  -d '{"key": "rb_pub_...", "account_id": "user_123", "device": "<the device id>", "email": "ada@example.com"}'
```

Without permission there is no browser id, and `/signup` refuses a call without one. Send those accounts to [`/import`](#accounts-from-your-own-system) with `"existing": false` instead: only the email is compared then.

## 2. Track features (optional)

Where people use something you care about, report it with a short name you choose:

```js
Rebound.track("exports");
Rebound.track("api");
```

- Names are lowercase letters, digits, `_`, `.` and `-`, up to 48 characters, starting with a letter or digit. Upper case is lowered for you.
- The snippet sends each name at most once per page load, so calling it on every click is fine.
- Use is only counted for browsers that are already in a group, because that's where it's useful: it tells you what a repeat sign-up actually needs. Each group keeps up to 50 feature names.

## 3. Report payments from your server

When an account starts paying, tell Rebound from your **server**, with the private server key. Never put the server key in a web page.

```sh
curl -X POST https://rebound.yourcompany.com/api/public/paid \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"account_id": "user_123", "amount": 19}'
```

`amount` is optional: the monthly amount they pay, in whatever currency you use. If the account is in a group, the group is marked **Converted**.

A good place for this is the code that handles your payment provider's "subscription started" event.

In Node:

```js
await fetch("https://rebound.yourcompany.com/api/public/paid", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${process.env.REBOUND_SERVER_KEY}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ account_id: user.id, amount: 19 }),
});
```

## Accounts from your own system

Rebound never connects to your database. To bring in people who already use your product, send their account ids and emails from your server, up to 500 per call, or upload a CSV file at the bottom of the admin screen (up to 20,000 lines).

```sh
curl -X POST https://rebound.yourcompany.com/api/public/import \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"existing": true, "accounts": [{"account_id": "user_123", "email": "ada@example.com"}]}'
# {"ok":true,"added":1,"known":0,"linked":0}
```

- Send people on your free plan only; those who already pay would distort your figures.
- Any field besides `account_id` and `email` is refused. The email is stored as a fingerprint and a masked form, like any other.
- Sending an account twice is harmless.
- Accounts are grouped by mailbox straight away. The browser is added the next time your product calls `Rebound.signup(user.id, user.email)` for them, so call it at every sign-in. Two existing users who turn out to share a computer are kept apart; a new account on an existing user's computer is grouped with theirs.

With `"existing": false` you report new sign-ups this way instead of from the browser. Send the account again at each sign-in: it counts as a sign of use, so accounts still in use aren't deleted after the retention period. Without the snippet, nothing is stored in anyone's browser, but Rebound then only recognises variations of one email address, and can't show offers in your product.

## People who object

When someone asks you to delete their data or objects to this, [delete their account from Rebound](privacy.md#answering-a-deletion-request) and stop calling it for them: leave them out of `signup` calls and of any list you send. Otherwise the next sign-in records them again.

## Rebound never breaks your page

Every snippet call catches its own errors and resolves to `null` if Rebound is slow, down or blocked. Sign-ups keep working either way. The snippet stores one random id in the browser's local storage under `rebound_device`. With a sign-up it also sends the time zone, language and screen size; it collects nothing else.

## Offer calls

`Rebound.offer()` resolves to the offer you switched on for this browser's group, or `null`. Call `Rebound.accepted()` when they click it. See [Explanations and offers](ai-and-offers.md#offers-inside-your-product).

## Content Security Policy

If your site sends a `Content-Security-Policy` header, allow your Rebound address in `script-src` and `connect-src`:

```
script-src 'self' https://rebound.yourcompany.com;
connect-src 'self' https://rebound.yourcompany.com;
```

## Check it works

With `data-consent="wait"`, agree in your cookie banner first: nothing is sent until `Rebound.consent(true)`.

1. Sign up on your product twice from the same browser, with two different accounts.
2. Open `/admin` on your Rebound server. You should see one group with 2 accounts.

If nothing shows up, open the browser's network tab and look at the request to `/api/public/signup`. The [API page](api.md#errors) lists what each error means.
