# Plans and price tests

Groups that keep opening free accounts are telling you something: they value part of your product, but no plan you sell fits them. The **Plans** page turns what they use into plans you can sell, and the **Price tests** page shows whether a new plan actually makes them pay.

Both pages are for the owner and admins. They work on one product at a time: with [further products](teams-and-products.md), pick one at the top.

## Plans

```mermaid
flowchart LR
  U["/api/public/usage<br/>feature use per group"] --> S[What groups use]
  S --> C[Suggested plans]
  E[Explanations<br/>why a group hasn't paid] --> C
  C -->|optional| A[Polish with AI]
  C --> K[Create in Stripe<br/>with your own key]
  A --> K
  K --> L[Created plans<br/>with a checkout link]
```

**What groups use** counts, for each feature, how many open groups use it and how often. It fills from [`/api/public/usage`](integrate.md).

**Suggested plans** works out, for each group, the few features that make up most of its use (the features that add up to 80% of its use, at most four). Each different set is a candidate plan. A candidate is priced by how much of your product it covers, rounded to an everyday price (9, 12, 19, 29 and so on), and ranked by how much it could bring in if every group it fits took it. Three at most are shown.

- A group fits a plan when all of its main features are in it.
- Groups whose explanation says they won't pay at any price are left out.
- A candidate that covers every feature is the plan you already sell, so it is skipped.
- Only open and contacted groups count; groups marked real shared use or converted don't.

Prices start from your standard monthly price under **Settings**.

### Polish with AI

With `REBOUND_AI_KEY` set (see [Explanations and offers](ai-and-offers.md)), **Polish names and prices with AI** asks your AI to rename each plan, suggest a price, write a one-line description and say in plain words who it's for. It can't add or remove features: Rebound keeps the features and the groups each plan fits, and caps the price at three times your standard price.

The AI is sent feature names, how many groups use each one and how often, your price and currency, and the candidate plans. Never emails, account ids, browser ids or anything a person typed.

### Create in Stripe

Set `REBOUND_STRIPE_KEY` to your own Stripe key and restart Rebound. Use a [restricted key](https://docs.stripe.com/keys#create-restricted-api-secret-key) with write access to **Products**, **Prices** and **Payment Links** and nothing else; a secret key works too. A `sk_test_` or `rk_test_` key creates plans in test mode, and the page says which mode you're in.

**Create in Stripe** then makes, with the name, description and price you see in the form:

1. a product with a monthly price in your currency, tagged `created_by: rebound` with its features, and
2. a payment link for it. If the key can't make payment links, the plan is still created and you can add a link in Stripe.

Each form carries a one-time id, sent to Stripe as the idempotency key, so pressing the button twice creates one plan. **Created plans** lists what you made, with the checkout link to paste into an [offer](ai-and-offers.md#offers-inside-your-product).

The key stays on your server. It is never sent to a browser or stored in the database.

## Price tests

```mermaid
flowchart LR
  G[Explained groups,<br/>open, not in a test] --> P[Suggested tests]
  P -->|Start this test| T[Every third group<br/>kept for comparison]
  T --> M["Payments from /api/public/paid<br/>since the start"]
  M --> R[Paid rate: new plan vs comparison]
```

**Suggested tests** come from groups you have explained. Each one targets one recurring reason groups don't pay:

| Test | Groups it covers | New plan |
|---|---|---|
| Starter step below the ceiling | price-sensitive groups | 40% of your monthly price |
| Team plan priced under the sum of seats | groups the explanation says need a team plan | 2.5 times your monthly price |
| Credit pack for bursty demand | groups the explanation says need a usage-based plan | 75% of your monthly price, once |
| Single-feature tier | groups that use one feature | 30% of your monthly price |

**Start this test** puts every covered group in the test. A third, chosen by chance, are kept as the comparison; Rebound shows them no offer until the test ends, even one you had switched on. The rest are meant to see the new plan. The test lists its groups and which side each is on, and each group's page says it too: "Show this group the Starter plan" or "Kept for comparison". Show the new plan with an [offer](ai-and-offers.md#offers-inside-your-product) on the group page, so you stay in charge of what each group sees. The test page tells you how many of those groups have no offer switched on yet.

A group is in one running test at a time. It is left out of new suggestions until its test ends.

### Reading the result

A group counts as paid when one of its accounts is reported through [`/api/public/paid`](api.md) after the test started and, once ended, before it ended. The page shows, for the new plan and the comparison:

- how many groups paid out of how many,
- the paid rate, and the difference between the two,
- what the paying accounts shown the new plan pay each month, from the `amount` you report.

With fewer than 30 groups on either side the page says the result is too little to trust: a difference can easily be luck. A test needs three or more groups to have a comparison at all.

**End the test** freezes the result. **Delete** removes the test and its list of groups; the groups and their payments are not touched.

## What is stored

| Table | What it holds |
|---|---|
| `created_plans` | Name, description, features, price and currency of each plan you created, Stripe's product and price ids, the checkout link, test or live mode, who created it and when. |
| `experiments` | Each test: the plan tried, its price, why, and when it started and ended. |
| `experiment_groups` | Which group is in which test, and whether it was shown the new plan or kept for comparison. |

None of them names a person. Deleting a group, or a person's data, takes it out of its tests; deleting a product deletes its plans and tests.
