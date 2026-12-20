# Privacy and data

Rebound is built to know as little as it can while still doing its job. Everything stays in your own database; nothing is sent anywhere else.

## What is stored

For each sign-up, the `signups` table holds:

| Column | What it is |
|---|---|
| `account_id` | Your own id for the account, as you sent it. |
| `device_hash` | A salted fingerprint (HMAC-SHA256 with `REBOUND_SECRET`) of the browser id. |
| `email_hash` | A salted fingerprint of the mailbox, after removing `+tags` and Gmail dots. Empty if you sent no email. |
| `email_masked` | The first letter and the domain, such as `m•••@gmail.com`, for people to read. `hidden` if you sent no email. |
| `group_id` | The group it belongs to, if any. |
| `paid_at`, `paid_monthly` | When your server reported a payment, and the amount you sent. |
| `created_at`, `last_seen_at` | When it signed up, and when it last signed up again. |

For each group, the `groups` table holds a label, a status, your note and the feature counts.

## What is not stored

- **The email address itself.** Only the fingerprint and the masked form. The fingerprint can tell two sign-ups share a mailbox, but nobody can turn it back into the address without also knowing `REBOUND_SECRET` and guessing the address.
- **The browser id itself.** Only its fingerprint.
- **IP addresses, names, user agents or page content.** The snippet doesn't send them and the server doesn't keep them. Your reverse proxy may log IP addresses: check its settings if that matters to you.

## What the person signing up can see

Public endpoints answer the same way whether or not an account was linked, so someone signing up can't use Rebound's replies to learn what you know about them.

## Answering a deletion request

When someone asks you to delete their data, remove their sign-up by account id. Run this against your database (with Docker: `docker compose exec db psql -U rebound rebound`):

```sql
BEGIN;
DELETE FROM signups WHERE account_id = 'user_123';
-- A group needs at least two sign-ups. Remove any left with fewer;
-- their remaining sign-up simply leaves the group.
DELETE FROM groups g WHERE (SELECT count(*) FROM signups s WHERE s.group_id = g.id) < 2;
COMMIT;
```

If you only have their email address, you can't search for it directly, because it isn't stored. Look up their account id in your own product's database first.

## Keeping data for a limited time

Rebound keeps sign-ups until you remove them. To keep, say, 13 months, run this on a schedule (a daily cron job is plenty):

```sql
BEGIN;
DELETE FROM signups WHERE last_seen_at < now() - interval '13 months';
DELETE FROM groups g WHERE (SELECT count(*) FROM signups s WHERE s.group_id = g.id) < 2;
COMMIT;
```

## Your privacy notice

Rebound helps you stop repeated free trials. Many teams describe it in their privacy notice along these lines (check it with your own adviser):

> To prevent abuse of our free plan, we keep a one-way fingerprint of your email address and a random identifier stored in your browser, and compare them with other sign-ups. We don't keep your email address for this purpose, and we don't share this data with anyone.

The browser id is kept in local storage for this one purpose. Whether you need consent for that depends on where you and your users are; ask your adviser.
