# API

Every call Rebound answers, with its key, body and replies. The snippet uses the public endpoints for you; you only need this page to call Rebound yourself.

## Keys

| Key | Where it goes | Who may see it |
|---|---|---|
| Public key (`rb_pub_...`) | In the JSON body, as `key` | Anyone. It sits in your web page. |
| Server key (`rb_sec_...`) | `Authorization: Bearer <key>` header | Only your servers. |
| Admin password | Browser sign-in for `/admin`, user name `admin` | Only the people who run Rebound. |

## Endpoints

| Method and path | Key | Called from |
|---|---|---|
| [`POST /api/public/signup`](#post-apipublicsignup) | public | browser or server |
| [`POST /api/public/usage`](#post-apipublicusage) | public | browser |
| [`POST /api/public/paid`](#post-apipublicpaid) | server | your server only |
| [`GET /api/groups`](#get-apigroups) | server | your server only |
| [`GET /api/public/offer`](#offers) | none | browser |
| [`POST /api/public/offer-accepted`](#offers) | none | browser |
| `GET /` | none | the public landing page |
| `GET /rebound.js` | none | browser: the snippet |
| `GET /site.js`, `/boards.svg`, `/favicon.svg` | none | landing page and admin branding |
| `GET /health` | none | your monitoring |
| `GET /admin` | admin password | people |

Endpoints under `/api/public` accept calls from any website (CORS `*`) and refuse bodies over 8 KB.

### `POST /api/public/signup`

Records a new account and links it to earlier ones that share its browser or mailbox.

```json
{ "key": "rb_pub_...", "account_id": "user_123", "device": "6f1c...", "email": "ada@example.com" }
```

| Field | Rules |
|---|---|
| `key` | Your public key. |
| `account_id` | Your id for the account, 1 to 200 characters. |
| `device` | The browser id from `Rebound.deviceId()`, 1 to 128 characters. |
| `email` | Optional, up to 320 characters. |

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
      "label": "group-48b53e",
      "status": "open",
      "note": "",
      "featureUsage": { "api": 8, "share-links": 6, "exports": 3 },
      "accounts": 5,
      "paidAccounts": 0,
      "emails": ["m•••@gmail.com"],
      "firstSeen": "2026-12-20T21:56:10.112Z",
      "lastSeen": "2026-12-20T21:57:02.540Z"
    }
  ]
}
```

`emails` holds masked addresses, one per distinct masked form.

### Offers

`GET /api/public/offer` always answers `{"offer": null}` and `POST /api/public/offer-accepted` always answers `{"ok": true}`. Offers shown inside your product are part of Rebound Cloud; these keep the same snippet working on both.

### `GET /health`

`200 {"ok": true}` when the database answers, `503` when it doesn't. The Docker image uses it as its health check.

## Errors

Errors come back as JSON: `{"error": "..."}`.

| Status | Meaning |
|---|---|
| `400` | The body is missing a field or a field breaks its rules. |
| `401` | The server key is missing or wrong. |
| `404` | On public endpoints: the public key is wrong. On `/paid`: no sign-up with that `account_id`. |
| `413` | The body is over 8 KB. |
| `503` | The database didn't answer. Details go to the server log, not the reply. |
