# How grouping works

Rebound's job is to grab the second chance: spot when a "new" free account is really someone you've seen before. This page explains exactly how it decides.

## The clues

| Clue | Where it comes from | How strong |
|---|---|---|
| **Same browser** | The snippet keeps one random id in the browser's local storage. | Strong |
| **Same mailbox** | The email address, after removing case, `+tags` and Gmail dots (`M.aya+trial2@gmail.com` is `maya@gmail.com`). | Strong |
| **Same network and browser setup** | The network neighbourhood the sign-up came from (the first three parts of an IPv4 address, or the first three groups of an IPv6 address) together with the browser family, system, time zone, language and screen size. | Weaker: only used with care, see below |
| **Throwaway email** | The address is on a known throwaway-mail service, from the public [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) list. | Adds a little |

Two sign-ups are linked when they share a browser or a mailbox, or when the new one arrives from the same network neighbourhood with the same browser setup within 60 days of the earlier one. Two throwaway addresses from the same network are linked even if the setup differs.

None of these is stored as it is: see [Privacy and data](privacy.md).

### When the network clue is ignored

Many honest people share a network and a common browser setup, so Rebound is careful with it:

- **Busy networks.** A network neighbourhood seen on 10 or more sign-ups in 30 days is an office, a university or a phone network. It no longer links anyone.
- **Colleagues.** Two work addresses on the same company domain (`anna@northpixel.com` and `ben@northpixel.com`) are colleagues, never linked by network. Free-mail and throwaway addresses don't count as work addresses.
- **Old sign-ups.** The network only links sign-ups less than 60 days apart, and network fingerprints are wiped after 30 days.

To read the network, Rebound needs the visitor's real address. Behind a reverse proxy, set `REBOUND_TRUST_PROXY=true` (see [Configuration](configuration.md)); otherwise Rebound only sees the proxy's address, which is private, so the network clue simply stays off.

## Groups

Linked sign-ups form a **group**: the accounts Rebound believes belong to one person or team. Groups grow as links appear:

```mermaid
flowchart LR
  A["u_1 · laptop · maya@gmail.com"] -- same mailbox --> B["u_2 · phone · m.aya+2@gmail.com"]
  B -- same browser --> C["u_3 · phone · mlopez@work.example"]
```

Here `u_1` and `u_3` share nothing directly, but both connect through `u_2`, so all three are one group.

When a new sign-up connects two groups that were separate, they become one group:

- all accounts and feature counts move into the group of the earliest matching sign-up,
- the status that is furthest along wins, in this order: To do, Real shared use, Contacted, Converted. A group you already contacted stays contacted.

Sign-ups are linked one at a time, so two arriving at the same moment can't create two groups for one person.

### How sure Rebound is

Each group shows how sure Rebound is that one person or team is behind it:

| Clues in the group | Sure |
|---|---|
| Same browser and same mailbox | 95% |
| Same browser | 90% |
| Same mailbox | 80% |
| Only network and setup | 60% |
| Any throwaway address | 5 points more, up to 97% |

The admin screen lists every account in a group with the clues that put it there.

## Splitting groups

### Two people on one computer

When `Rebound.signup` is called again for an account that already exists (for example on every login), Rebound notes that it's in use. If an older account is still used more than a week after a newer one joined its group, and the two don't share a mailbox, they're two people sharing a computer or network, like a family laptop. The newer account stops being linked by browser or network, and the group is rebuilt. A shared mailbox still links them.

### Not the same person

On the admin screen, open "Why these accounts are grouped" and choose **Not the same person** next to an account. It leaves the group and is never grouped again, not even by its mailbox.

### Rebuilding

Whenever an account leaves a group (kept apart, deleted or expired), the group is rebuilt from what's left:

- accounts that are still connected stay together; the largest part keeps the group, its status and its note,
- other connected parts of two or more accounts become new groups,
- accounts left on their own leave, and a group with fewer than two accounts goes.

## What does *not* link accounts

- **The same company domain.** `studio@northbeam.example` and `hello@northbeam.example` are different mailboxes. In the demo they're grouped because they came from one laptop, not because of the domain.
- **Signing up again with the same account id.** That's the same account, not a new one.
- **A busy network on its own**, as above.

## Things to know

- **Browsers can be cleared.** Private windows, a cleared browser or another device give a new browser id. The mailbox and network clues catch many of those cases.
- **VPNs.** Someone who changes browser, mailbox and network every time can't be linked. No clue can, without collecting far more than Rebound wants to.
- **Fingerprints depend on `REBOUND_SECRET`.** If you change it, new sign-ups can no longer be matched with earlier ones. Set it once.
- **Paid accounts stay in their group.** When an account in a group pays, the group becomes **Converted**, and the admin screen shows how many of its accounts pay.

## Feature use

`Rebound.track("name")` adds one to that feature's count on the group the browser belongs to (the group of the browser's most recent sign-up). Browsers that are in no group are ignored, which keeps the counts about repeat sign-ups. A group keeps at most 50 feature names; when two groups merge and together pass 50, the most-used names are kept.
