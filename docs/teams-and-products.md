# Teams and products

One install of Rebound can serve your whole team and up to 21 products: the main product, whose keys are in your settings, and 20 more.

## Your team

The owner signs in to `/admin` as `admin` with `REBOUND_ADMIN_PASSWORD`. Everyone else gets their own name and password on the **Team** page.

| Role | Can |
|---|---|
| **Owner** (`admin`) | Everything, including handing out and changing roles. |
| **Admin** | Everything members can, plus the Team and Products pages and deleting someone's data. Admins add and remove members, but not other admins. |
| **Member** | Work through groups: set statuses, write notes and press **Not the same person**. |

### Adding someone

1. Open **Team** and enter a name: 2 to 40 lower-case letters, digits, dots, dashes or underscores. `admin` is taken by the owner.
2. Pick a role and press **Add**.
3. Rebound makes a password and shows it **once**. Send the name and password to them privately.

If someone loses their password, press **New password** next to their name: the old one stops working at once. To take someone off the team, press **Remove**.

### How passwords are kept

Teammates' passwords are stored only as scrypt hashes with a random salt. The owner's password lives in your settings, not the database. A wrong name takes as long to refuse as a wrong password, so the screen doesn't reveal who's on the team.

The admin screen uses your browser's built-in sign-in. To sign out, close the browser, or sign in again as someone else from a private window.

## Products

Run several products from one install when they share a team but should never share groups. Each product has its own public key, server key, sign-ups and groups.

```mermaid
flowchart LR
  A["Main product<br/>keys from settings"] --> RA["Sign-ups and groups<br/>of the main product"]
  B["Second product<br/>its own keys"] --> RB["Sign-ups and groups<br/>of the second product"]
```

What stays inside one product:

- **Grouping.** Two accounts are only ever grouped when they signed up to the same product. The same person on two of your products is not a repeat sign-up.
- **Account ids.** Two products may use the same `account_id`; they are different accounts.
- **Feature use, payments and deletion requests.** Each server key reaches only its own product's accounts. A payment reported with one product's key never touches another product's account.
- **`GET /api/groups`** lists only the key's own product.

The admin screen shows every product by default, with a filter at the top.

### Adding a product

1. Open **Products**, enter a name and press **Add**.
2. Rebound shows the product's **public key** and **server key**. Copy the server key now: Rebound keeps only a fingerprint of it and can't show it again.
3. Use the public key in that product's snippet (`data-key`) and the server key on that product's server, exactly as in [Add it to your product](integrate.md).

### New keys

**New keys** replaces both of a product's keys. The old ones stop working at once, so update the product's snippet and server straight after. The main product's keys are changed in your settings instead; see [Configuration](configuration.md#changing-a-key).

### Deleting a product

Type the product's name and press **Delete**. Its sign-ups and groups are deleted with it, at once and for good.

### How many

Up to 20 products besides the main one. The limit keeps one install to one company's products; for more, run a second install.

### What counts towards retention

Retention (`REBOUND_RETENTION_MONTHS`) and the 30-day wipe of network clues apply to every product alike. `POST /api/purge` works with any product's server key and cleans up all of them.
