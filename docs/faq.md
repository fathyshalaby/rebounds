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

If they reuse a mailbox (including `+tags` and Gmail dots), yes. If they use a new browser and a new mailbox, Rebound can still link them when they sign up from the same network with the same browser setup within 60 days, or when both addresses come from throwaway-mail services. A VPN changes the network, so someone who switches VPN, browser and mailbox all at once can get through. See [How grouping works](how-grouping-works.md).

### Can I group by IP address?

Not on its own, on purpose: shared offices and phone networks make an address a noisy clue. Rebound uses the network neighbourhood only together with the browser setup, ignores busy networks and colleagues from the same company, and never stores the address itself. The fingerprint of the neighbourhood is wiped after 30 days.

### Two different people were grouped. What now?

Usually that's a shared computer, like a family laptop. Open **Why these accounts are grouped** on the group and press **Not the same person** next to the account that doesn't belong: Rebound takes it out and never links it again. If they really do share, set the group's status to **Real shared use** instead, so your team knows it's been looked at.

### Can I run it for more than one product?

Yes: add up to 20 more on the **Products** page, each with its own keys. Accounts are only ever grouped within one product. See [Teams and products](teams-and-products.md).

### Can my team sign in with their own passwords?

Yes. Add them on the **Team** page as members or admins. See [Teams and products](teams-and-products.md).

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
