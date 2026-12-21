# Privacy and data

Rebound is built to know as little as it can while still doing its job. Everything stays in your own database; nothing is sent anywhere else.

## What is stored

For each sign-up, the `signups` table holds:

| Column | What it is | Kept for |
|---|---|---|
| `account_id` | Your own id for the account, as you sent it. | The retention period |
| `device_hash` | A salted fingerprint (HMAC-SHA256 with `REBOUND_SECRET`) of the browser id. Empty for an account your server sent, until its first visit. | The retention period |
| `email_hash` | A salted fingerprint of the mailbox, after removing `+tags` and Gmail dots. Empty if you sent no email. | The retention period |
| `email_masked` | The first letter and the domain, such as `m•••@gmail.com`, for people to read. `hidden` if you sent no email. | The retention period |
| `email_throwaway` | Whether the address was on a throwaway-mail service. | The retention period |
| `network_hash` | A salted fingerprint of the network neighbourhood (`81.2.69` from `81.2.69.160`). | **30 days** |
| `setup_hash` | A salted fingerprint of the browser family, system, time zone, language and screen size. | **30 days** |
| `matched_signup`, `kept_apart` | Which earlier sign-up it was linked to by network, and whether it was set apart. | The retention period |
| `group_id` | The group it belongs to, if any. | The retention period |
| `paid_at`, `paid_monthly` | When your server reported a payment, and the amount you sent. | The retention period |
| `imported_at` | When you brought in the account as an existing user. Empty for new sign-ups. | The retention period |
| `created_at`, `last_seen_at` | When it signed up, and when your product last reported it. | The retention period |

For each group, the `groups` table holds a label, a status, your note and the feature counts.

For your own team, the `users` table holds each teammate's name, role and a scrypt hash of their password. The `products` table holds each product's name, its public key and a SHA-256 fingerprint of its server key.

For the plan builder and price tests, `created_plans`, `experiments` and `experiment_groups` hold your plans, your tests and which group is in which test. None of them names a person. See [Plans and price tests](plans-and-price-tests.md#what-is-stored).

The retention period is 13 months since the account was last seen, unless you set `REBOUND_RETENTION_MONTHS`.

## What is not stored

- **The email address itself.** Only the fingerprint and the masked form. The fingerprint can tell two sign-ups share a mailbox, but nobody can turn it back into the address without also knowing `REBOUND_SECRET` and guessing the address.
- **The browser id itself.** Only its fingerprint.
- **The IP address.** Rebound cuts it down to its neighbourhood, fingerprints that and drops the rest; the fingerprint is wiped after 30 days. Your reverse proxy may log IP addresses: check its settings if that matters to you.
- **The browser settings themselves**, names or page content.

## What the AI is sent

Only when you press **Explain**, and only if you set `REBOUND_AI_KEY`: the group's shape (counts, dates, how its accounts are linked, which features they use), your prices and your product description. Never emails, masked or not, account ids, browser ids or fingerprints. See [Explanations and offers](ai-and-offers.md#what-the-ai-is-sent). Your AI provider's own terms apply to what it receives.

What the AI writes is labelled on the admin screen, also in a form other software can read, and plans it named are marked in Stripe's metadata. Text you copy into an email loses that mark, so tell people yourself where the law asks for it. Fixed rules, not AI, decide which accounts are grouped.

**Polish with AI** on the Plans page sends feature names, how many groups use each one and how often, your price and the candidate plans. Nothing about any one person. See [Plans and price tests](plans-and-price-tests.md#polish-with-ai).

## Offers

`offer_events` counts views and accepts per group, browser fingerprint and day, for the retention period. A deletion request removes them for that browser unless another account in the same product still uses it. An offer's answer to the browser holds only its copy and checkout link.

## What the person signing up can see

Public endpoints answer the same way whether or not an account was linked, so someone signing up can't use Rebound's replies to learn what you know about them.

## Answering a deletion request

When someone asks you to delete their data, delete their account by its id. Everything Rebound keeps about it goes, and its group is rebuilt without it (accounts that were only connected through it are separated).

**On the admin screen:** use "Delete someone's data" at the bottom of the page.

**From your server**, for example as part of your own account-deletion flow:

```sh
curl -X POST https://rebound.yourcompany.com/api/public/forget \
  -H "Authorization: Bearer $REBOUND_SERVER_KEY" \
  -H "Content-Type: application/json" \
  -d '{"account_id": "user_123"}'
# {"ok":true,"removed":1}
```

Then stop reporting that account to Rebound, or the next sign-in records it again.

If you only have their email address, you can't search for it directly, because it isn't stored. Look up their account id in your own product's database first.

## Keeping data for a limited time

Rebound cleans up by itself once a day, and once when it starts:

- sign-ups not seen for `REBOUND_RETENTION_MONTHS` months (13 by default) are deleted, and their groups rebuilt,
- network and browser-setup fingerprints older than 30 days are wiped.

If you run several copies of Rebound, they share the work safely. To run the clean-up from your own scheduler as well, call `POST /api/purge` with the server key.

## Who is responsible

You are: Rebound runs on your servers, and its makers never receive the data. In GDPR terms you are the controller. You need a reason in law, a clear privacy notice, the visitor's permission before anything is stored in their browser (in the EU, almost always), and an answer for people who object or want their data deleted.

**Documents ready for you to fill in:** the admin screen's Settings page has a download with a draft risk assessment, the reasoning for using the data, the entry for your record of processing and a full paragraph for your privacy notice, filled in with your company, product and retention period. It is a draft for your adviser, not legal advice.

## Your privacy notice

A short version for your privacy notice (check it with your own adviser; the download above has a longer one):

> To prevent abuse of our free plan, we keep a one-way fingerprint of your email address, of a random identifier stored in your browser and, for 30 days, of your network and browser settings, and compare them with other sign-ups. We don't keep your email address or IP address for this purpose, and we don't share this data with anyone.

The browser id is kept in local storage for this one purpose. The install instructions [wait for the visitor's permission](integrate.md#waiting-for-permission) before storing it; leave that off only if your adviser says you don't need it.
