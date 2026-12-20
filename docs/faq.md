# FAQ

### Why "Rebound"?

In basketball, a rebound is the second chance after a missed shot. A free sign-up that never pays looks like a miss; Rebound helps you grab the second chance by spotting the people who keep coming back and offering them something that fits. Our mascot is called Boards because rebounding is also called "crashing the boards".

### Does it block people from signing up?

No. Rebound only watches and groups. What to do with a group is your call: offer a plan, write to them, or mark it as real shared use and leave it.

### Will it slow down or break my sign-up page?

No. The snippet is small, sends its calls without waiting for them, and swallows its own errors. If Rebound is down, your page works as before.

### Do I have to send email addresses?

No, but grouping works much better with them, because many people make new accounts from a fresh browser. Addresses are never stored in full; see [Privacy and data](privacy.md).

### Someone uses a VPN or a new browser. Will Rebound still catch them?

If they reuse a mailbox (including `+tags` and Gmail dots), yes. If they use a new browser and a new mailbox, the core can't tell. Rebound Cloud uses more clues, such as network and browser setup.

### Can I group by IP address?

The core doesn't, on purpose: it never sees or stores IP addresses, and shared offices and phone networks make them a noisy clue on their own.

### Two different people were grouped. What now?

Usually that's a shared computer, like a family laptop. Set the group's status to **Real shared use** so your team knows it's been looked at.

### Can I run it for more than one product?

Each install has one set of keys and one database. Run one install per product, or use Rebound Cloud, which holds several products in one workspace.

### How is this different from Rebound Cloud?

The core finds and groups repeat sign-ups and lets you track what you did about them. Rebound Cloud adds AI explanations of why each group hasn't paid, offers shown inside your product, a plan builder, price tests, teams and more. The same snippet works on both. See the comparison in the [README](../README.md#core-or-cloud).

### Is it production ready?

It's small, tested against a real database and has no moving parts beyond Node.js and PostgreSQL. Read [Self-hosting](self-hosting.md) for HTTPS, rate limits and backups before you go live.

### How do I delete someone's data?

See [Answering a deletion request](privacy.md#answering-a-deletion-request).

### Something's wrong. Where do I look?

1. `curl https://your-rebound/health` should answer `{"ok":true}`.
2. The server log names each failure, such as `[signup]`.
3. The browser's network tab shows the reply to `/api/public/signup`; the [API errors](api.md#errors) table explains it.

Still stuck? [Open an issue](https://github.com/fathyshalaby/rebounds/issues/new/choose).
