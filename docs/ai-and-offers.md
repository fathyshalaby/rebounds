# Explanations and offers

Two tools for turning a group into paying customers:

- **Explanations.** An AI model reads the shape of a group and suggests why it hasn't paid, which plan would fit, and a message you could send.
- **Offers inside your product.** You show the group a plan that fits, right where they work, through `Rebound.offer()`.

Both live on each group's page: press **Explain and make an offer** on the groups list.

## Turning explanations on

Explanations use your own AI account, through any service that speaks the OpenAI chat-completions API. Add to `.env` and restart:

```sh
REBOUND_AI_KEY=sk-...
# Optional, for another provider or a model you run yourself:
REBOUND_AI_URL=https://api.openai.com/v1
REBOUND_AI_MODEL=gpt-4o-mini
```

| Provider | `REBOUND_AI_URL` | Example `REBOUND_AI_MODEL` |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` (the default) | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` |
| Ollama on the same server | `http://localhost:11434/v1` | `llama3.1` (set any non-empty key) |

The model must support structured answers (`response_format` with a JSON schema). Without a key, everything else works and each group page says how to turn explanations on.

Then fill in **Settings**: your standard prices, what a free user costs you each month, the currency, your product's name and a one-sentence description, and the name drafts are signed with.

## What the AI is sent

Only the shape of the group, your prices and your product description:

```text
Product: Invoicr by Acme
What it does: Invoicing for freelancers, free for up to 3 clients.
Group: 4 free accounts first seen 2026-09-01, last seen 2026-12-01.
Link confidence: 0.95
Lifetime usage credits consumed: 42
Activity window: 91 days between the first sign-up and the latest visit
How the accounts are linked: same browser on 4 of 4 accounts; same mailbox on 2 of 4 accounts
Summary: 4 free accounts over 91 days, 0 of them paying. Most used features: exports (30), api (12).
Plan that would fit: unknown
Current pricing: 24 EUR per month or 230 EUR per year. A free user costs the company 0.9 EUR per month.
```

Never emails (not even masked ones), account ids, browser ids or fingerprints. Free text you type in Settings passes through a filter that removes anything shaped like an email address or a key before it is sent. The instructions are in [`src/prompts.ts`](../src/prompts.ts), with their version stored next to each explanation.

## What comes back

| Part | What it is |
|---|---|
| Why they haven't paid | Two to four sentences, and a cause: price-sensitive, no plan fits how they work, uses one feature, unlikely to pay, or real shared use. |
| Recommended | One of: annual discount, usage-based tier, student/solo pricing, team plan, feature unlock, throttle, or do nothing. |
| A message you could send | 60 to 110 words in your name. |
| How sure | One sentence on what would change the answer. |

**The draft never gives the person away.** If it mentions accounts, sign-ups, browsers, devices, limits, resets, "noticed", "tracked" or "again", Rebound asks the model once more. If the second answer still does, it keeps it and warns you to check the draft before sending.

A "throttle" recommendation is advice only: Rebound doesn't limit or block anyone.

"Do nothing" is a real answer: a family on one laptop, or a group nobody in will pay. Then no offer can be switched on for that group.

## Offers inside your product

Each group can have one offer: a headline, a short message, a price, how often it's paid, a button label and a checkout link. After an explanation, the form is filled in with a suggestion that fits the recommendation, priced from your settings. Change anything, then tick **Show this offer now**.

In your product, call `Rebound.offer()` where an upgrade prompt fits, for example on the page where a free limit is reached:

```js
const offer = await Rebound.offer();
if (offer) {
  showUpgradeBanner({
    title: offer.headline,
    text: offer.body,
    price: `${offer.price} / ${offer.period}`,
    button: offer.cta,
    onClick: () => {
      Rebound.accepted();
      window.location.href = offer.checkout_url;
    },
  });
}
```

`offer` holds exactly `headline`, `body`, `price`, `period` (`monthly`, `annual` or `one-off`), `cta` and `checkout_url`. Nothing about the group, so the person reading it learns nothing. Everyone without an offer, known to Rebound or not, gets `null`.

### When an offer is shown

Only when all of these hold, checked in the code and again by the database:

- the offer is switched on and has an `https://` checkout link;
- the browser belongs to the group, in the same product;
- the group isn't marked **Real shared use** or **Converted**;
- nobody in the group, and nobody on that browser, pays;
- the latest explanation doesn't recommend "do nothing" or "throttle".

And while a [price test](plans-and-price-tests.md) keeps the group for comparison, it is shown no offer (this one is checked in the code only).

Marking a group Real shared use or Converted, a payment report, or a new "do nothing" explanation switches its offer off.

### Counting

The group page shows how many browsers saw the offer and how many accepted, each counted once a day.

## Who can do what

Everyone on the team can explain a group. Owners and admins change offers and settings. See [Teams and products](teams-and-products.md).
