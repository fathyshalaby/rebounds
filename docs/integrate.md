# Add Rebound to your product

Three calls cover the whole game: one when someone signs up, one when they use a feature, and one from your server when they pay.

In the examples, `https://rebound.yourcompany.com` is wherever you run Rebound.

## 1. Report sign-ups

Load the snippet on your sign-up page, with your **public** key:

```html
<script src="https://rebound.yourcompany.com/rebound.js" data-key="rb_pub_..."></script>
```

After an account has been created, tell Rebound about it:

```js
Rebound.signup(user.id, user.email);
```

- `user.id` is your own id for the account: any string up to 200 characters. Use the same id later when you report payments.
- `user.email` is optional, but grouping works much better with it. Rebound never stores it in full (see [Privacy and data](privacy.md)).

Call it once per new account, after the account exists. Calling it again for the same id does nothing except note that the account was seen again.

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
const device = Rebound.deviceId();
```

```sh
curl -X POST https://rebound.yourcompany.com/api/public/signup \
  -H "Content-Type: application/json" \
  -d '{"key": "rb_pub_...", "account_id": "user_123", "device": "<the device id>", "email": "ada@example.com"}'
```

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

## Rebound never breaks your page

Every snippet call catches its own errors and resolves to `null` if Rebound is slow, down or blocked. Sign-ups keep working either way. The snippet stores one random id in the browser's local storage under `rebound_device`, and collects nothing else.

## Offer calls

The snippet also has `Rebound.offer()` and `Rebound.accepted()`. They are for showing an upgrade offer inside your product, which comes with Rebound Cloud. On the open-source core, `offer()` always resolves to `null`, so you can leave them in place and the same code works on both.

## Content Security Policy

If your site sends a `Content-Security-Policy` header, allow your Rebound address in `script-src` and `connect-src`:

```
script-src 'self' https://rebound.yourcompany.com;
connect-src 'self' https://rebound.yourcompany.com;
```

## Check it works

1. Sign up on your product twice from the same browser, with two different accounts.
2. Open `/admin` on your Rebound server. You should see one group with 2 accounts.

If nothing shows up, open the browser's network tab and look at the request to `/api/public/signup`. The [API page](api.md#errors) lists what each error means.
