# API

Every call Rebound answers, with its key, body and replies. The snippet uses the public endpoints for you; you only need this page to call Rebound yourself.

## Keys

| Key | Where it goes | Who may see it |
|---|---|---|
| Public key (`rb_pub_...`) | In the JSON body, as `key` | Anyone. It sits in your web page. |
| Server key (`rb_sec_...`) | `Authorization: Bearer <key>` header | Only your servers. |
| Admin password | Browser sign-in for `/admin`: the owner as `admin`, teammates with their own name | Only the people who run Rebound. |

Each product has its own public and server key: the keys in your settings are the main product's, and further products get theirs on the admin screen. A call only ever reads or changes its own product's accounts. See [Teams and products](teams-and-products.md).

## Endpoints

| Method and path | Key | Called from |
|---|---|---|
| [`POST /api/public/signup`](#post-apipublicsignup) | public | browser or server |
| [`POST /api/public/usage`](#post-apipublicusage) | public | browser |
| [`POST /api/public/paid`](#post-apipublicpaid) | server | your server only |
| [`POST /api/public/import`](#post-apipublicimport) | server | your server only |
| [`GET /api/groups`](#get-apigroups) | server | your server only |
| [`POST /api/public/forget`](#post-apipublicforget) | server | your server only |
| [`POST /api/purge`](#post-apipurge) | server | your scheduler |
| [`GET /api/public/offer`](#offers) | none | browser |
| [`POST /api/public/offer-accepted`](#offers) | none | browser |
| `GET /rebound.js` | none | browser: the snippet |
| `GET /health` | none | your monitoring |
| `GET /admin` | your name and password | people |

Endpoints under `/api/public` accept calls from any website (CORS `*`) and refuse bodies over 8 KB (1 MB for `/import`).

### `POST /api/public/signup`

Records a new account and links it to earlier ones that share its browser or mailbox, or its network and browser setup. See [How grouping works](how-grouping-works.md).

```json
{
  "key": "rb_pub_...",
  "account_id": "user_123",
  "device": "6f1c...",
  "email": "ada@example.com",
  "setup": { "tz": "Europe/Berlin", "lang": "de-DE", "screen": "1512x982" }
}
```

| Field | Rules |
|---|---|
| `key` | Your public key. |
| `account_id` | Your id for the account, 1 to 200 characters. |
| `device` | The browser id from `Rebound.deviceId()`, 1 to 128 characters. |
| `email` | Optional, up to 320 characters. |
| `setup` | Optional; the snippet fills it in. `tz` (time zone, up to 64 characters), `lang` (up to 35) and `screen` (`WIDTHxHEIGHT`). Combined with the browser family and system from the `User-Agent` header and fingerprinted; the values themselves aren't stored. |

Rebound also reads the caller's network from the connection (or from `X-Forwarded-For` when `REBOUND_TRUST_PROXY` is on). Call it from the browser, or forward those headers, for network links to work.

Reply: `200 {"ok": true}`. The reply never says whether the account was linked, because the person signing up can read it.

### `POST /api/public/usage`

Counts one use of a feature for the group this browser belongs to. Ignored (still `200`) if the browser is in no group or the group already has 50 other feature names.

```json
{ "key": "rb_pub_...", "device": "6f1c...", "feature": "exports" }
```

`feature` is lowered, then must match `^[a-z0-9][a-z0-9_.-]{0,47}$`.

Reply: `200 {"ok": true}`.

### `POST /api/public/paid`

Records that an account pays. If it's in a group, the group is marked `converted`.

```sh
curl -X POST https://rebound.yourcompany.com/api/public/paid \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"account_id": "user_123", "amount": 19}'
```

| Field | Rules |
|---|---|
| `account_id` | The id you sent at sign-up. |
| `amount` | Optional number from 0 to 1,000,000: what they pay each month. |

Replies:

- `200 {"ok": true, "in_group": true}` when the account is in a group, `false` when it isn't.
- `404` when no sign-up has this `account_id`.

Calling it again keeps the first payment date and updates the amount if you send one.

### `POST /api/public/import`

Accounts from your own system, without a browser. See [Accounts from your own system](integrate.md#accounts-from-your-own-system).

| Field | Rules |
|---|---|
| `existing` | `true` for people who already use your product, `false` for new sign-ups. |
| `accounts` | 1 to 500 objects with `account_id` (1 to 200 characters) and, optionally, `email` (up to 320). Any other field is refused with `400`. |

Reply: `200 {"ok": true, "added": 480, "known": 20, "linked": 35}`. `known` were here already; `linked` belong with another account. Sending an account again fills in a missing email; with `"existing": false` it also counts as a sign of use.

### `GET /api/groups`

Lists groups as JSON, largest first, up to 500. Use it to pull groups into your CRM or a spreadsheet.

```sh
curl https://rebound.yourcompany.com/api/groups?status=open \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY"
```

`status` is optional: `open`, `contacted`, `legitimate` or `converted`. (The admin screen calls these To do, Contacted, Real shared use and Converted.)

```json
{
  "groups": [
    {
      "id": "0b6f9a3e-...",
      "productId": null,
      "label": "group-48b53e",
      "status": "open",
      "note": "",
      "featureUsage": { "api": 8, "share-links": 6, "exports": 3 },
      "accounts": 5,
      "paidAccounts": 0,
      "emails": ["m•••@gmail.com"],
      "firstSeen": "2026-12-20T21:56:10.112Z",
      "lastSeen": "2026-12-20T21:57:02.540Z",
      "confidence": 0.95,
      "members": [
        {
          "signupId": "5d2c...",
          "accountId": "user_123",
          "emailMasked": "m•••@gmail.com",
          "reasons": ["same browser"],
          "paid": false,
          "signedUpAt": "2026-12-20T21:56:10.112Z"
        }
      ]
    }
  ]
}
```

`productId` is `null` for the main product. `emails` holds masked addresses, one per distinct masked form. `confidence` (0 to 1) says how sure Rebound is that one person or team is behind the group. Each member lists `reasons` it's linked: `same browser`, `same mailbox`, `same network and setup` or `throwaway email`.

### `POST /api/public/forget`

Deletes everything Rebound keeps about an account, for a deletion request, and rebuilds its group without it.

```sh
curl -X POST https://rebound.yourcompany.com/api/public/forget \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"account_id": "user_123"}'
```

Reply: `200 {"ok": true, "removed": 1}`. `removed` is `0` when Rebound had nothing for that account, which is still a success.

### `POST /api/purge`

Takes any product's server key. Runs the clean-up now, for every product: deletes sign-ups not seen for `REBOUND_RETENTION_MONTHS` months and wipes network and setup fingerprints older than 30 days. Rebound already runs it daily; call it from your own scheduler if your host stops idle processes.

Reply: `200 {"ok": true, "removed": 3}`, the number of sign-ups deleted.

### Offers

`GET /api/public/offer?key=rb_pub_...&device=6f1c...` answers the live offer for this browser's group, and records a view (once per browser per day):

```json
{
  "offer": {
    "headline": "A smaller plan, made for one",
    "body": "More room than the free plan, without paying for seats you don't need.",
    "price": 10,
    "period": "monthly",
    "cta": "Start the solo plan",
    "checkout_url": "https://pay.example.com/solo"
  }
}
```

Everyone else, including unknown keys and browsers, gets `200 {"offer": null}`. The answer never holds anything about the group. When an offer is shown: [Explanations and offers](ai-and-offers.md#when-an-offer-is-shown).

`POST /api/public/offer-accepted` with `{"key": "rb_pub_...", "device": "6f1c..."}` records an accept for the browser's live offer, and always answers `{"ok": true}`.

### `GET /health`

`200 {"ok": true}` when the database answers, `503` when it doesn't. The Docker image uses it as its health check.

## Errors

Errors come back as JSON: `{"error": "..."}`.

| Status | Meaning |
|---|---|
| `400` | The body is missing a field or a field breaks its rules. |
| `401` | The server key is missing or wrong. |
| `404` | On public endpoints: the public key is wrong. On `/paid`: no sign-up with that `account_id`. |
| `413` | The body is over 8 KB (1 MB for `/import`). |
| `503` | The database didn't answer. Details go to the server log, not the reply. |
