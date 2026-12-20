# How grouping works

Rebound's job is to grab the second chance: spot when a "new" free account is really someone you've seen before. This page explains exactly how it decides.

## The two clues

Every sign-up carries two clues:

1. **The browser.** The snippet keeps one random id in the browser's local storage. A second account made in the same browser carries the same id.
2. **The mailbox.** If you send the email address, Rebound works out which mailbox it really lands in:
   - it ignores upper and lower case,
   - it drops anything after a `+` (`maya+trial2@...` is `maya@...`),
   - for Gmail, it ignores dots and treats `googlemail.com` as `gmail.com` (`m.a.y.a@gmail.com` is `maya@gmail.com`).

Two sign-ups are linked when they share **either** clue.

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

## What does *not* link accounts

- **The same email domain.** `studio@northbeam.example` and `hello@northbeam.example` are different mailboxes. In the demo they're grouped because they came from one laptop, not because of the domain.
- **Signing up again with the same account id.** That's the same account, not a new one. Rebound only notes when it was last seen.
- **IP addresses or networks.** The core never sees or stores them. (Rebound Cloud uses more clues, such as network and browser setup, with stricter privacy controls.)

## Things to know

- **Browsers can be cleared.** Private windows, a cleared browser or another device give a new browser id. The mailbox clue catches many of those cases.
- **Shared computers.** A family or a shared office machine links people who are genuinely different. That's what the **Real shared use** status is for: mark the group and move on.
- **Fingerprints depend on `REBOUND_SECRET`.** If you change it, new sign-ups can no longer be matched with earlier ones. Set it once.
- **Paid accounts stay in their group.** When an account in a group pays, the group becomes **Converted**, and the admin screen shows how many of its accounts pay.

## Feature use

`Rebound.track("name")` adds one to that feature's count on the group the browser belongs to (the group of the browser's most recent sign-up). Browsers that are in no group are ignored, which keeps the counts about repeat sign-ups. A group keeps at most 50 feature names; when two groups merge and together pass 50, the most-used names are kept.
