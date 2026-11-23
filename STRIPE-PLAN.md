# Stripe integration plan: Payments, Invoicing and Tax

**Account:** a Canadian Stripe sandbox ("The carcass sandbox"), with CAD as its default currency.
Live payments aren't activated yet.

**How this plan was made:** Stripe's implementation planner (`stripe tools plan`) is installed,
but Stripe answers "Unrecognized request URL" for it on this account, so it couldn't run. The
plan below comes from the Stripe plugin's own best-practices guide (Payments, Tax and Security
references) and Stripe's public Tax Codes list. Rerun the planner once Stripe enables it for the
account, or from a session where the Stripe plugin's hosted tools are signed in.

## What you sell and how each one gets paid

| What | How customers pay | Stripe product |
|---|---|---|
| Downloadable AI agent starter kits and Carcass software licences (one-time, about USD 19) | Buy on kits-9rb.pages.dev | **Payment Links** now (no code on the static site); Checkout Sessions later if you add a backend |
| Carcass credit packs (one-time, USD 5–50) | Inside the Carcass server | **Checkout Sessions** (already built) |
| Custom software design and development projects | Deposit and milestone invoices, net 15/30 | **Invoicing** (hosted invoice page, card or bank payment) |
| Sales tax on all of the above | Added at checkout and on invoices | **Stripe Tax** (`automatic_tax`) |

## Tax setup (in order)

1. **Head office address** in Tax settings. Tax stays `pending`, and calculates nothing, until
   it's set. *Currently missing.*
2. **Registrations:** record each place you're already registered with the tax authority. For a
   Canadian business, that's usually your GST/HST number, plus QST if you're registered in Quebec.
   Adding a registration in Stripe doesn't register you with the government. Check with your
   accountant where you need to register. *Currently none.*
3. **Tax behavior:** decide whether prices are shown before tax (tax added on top) or include tax.
4. **Product tax codes**, from Stripe's list. These are candidates for you to confirm; the legal
   choice is yours and your accountant's.
   - Kits, templates and downloadable licences: `txcd_10202000` Downloadable Software, personal use.
     Business buyers: `txcd_10202001` (non-recreational).
   - Carcass credit packs: `txcd_10105003` / `txcd_10105004` AI as a Service (personal / business).
   - Custom software projects: `txcd_10203001` Downloadable Software, custom, business use, or
     `txcd_20060000` Professional Services if you deliver a service rather than software.
   - Website design work: `txcd_10701200` Website Design.
5. **`automatic_tax: { enabled: true }`** on every Checkout Session, Payment Link and invoice.
6. **Verify:** in the sandbox, run a test tax calculation for a Canadian address and check
   `taxability_reason` isn't `not_collecting`.
7. **Turn on `tax_id_collection`** so business customers can enter their tax ID.
8. **Threshold monitoring** (Dashboard, Tax, Locations, Needs attention) flags when US states or
   other countries may need a registration, based on live sales. Treat it as information to
   review with your accountant.

## Review of the existing credit-pack checkout (`carcass/payments.py`)

**Already right:**
- uses a `StripeClient` instance
- uses Checkout Sessions
- leaves out `payment_method_types`
- verifies webhook signatures
- handles both `checkout.session.completed` and `async_payment_succeeded`
- prevents double crediting
- trusts the server's own price table

**To improve:**
1. Add `automatic_tax: { enabled: true }` and a product tax code (`product_data.tax_code`).
   No tax is collected today.
2. Add `tax_id_collection: { enabled: true }` for business buyers.
3. Handle `checkout.session.async_payment_failed`, so delayed payments that fail are logged.
4. Tag sessions with `integration_identifier` to compare checkout flows in the Dashboard.
5. Use a **restricted API key** (`rk_`) with only the permissions the server needs, instead of a
   secret key.
6. Consider Adaptive Pricing, so Canadian buyers can pay in CAD.

## Build order

1. Tax settings: head office, registrations, tax behavior, preset tax code. Then verify.
2. Products and Prices for the kits and licences, with tax codes. Payment Links with automatic
   tax, linked from the website.
3. A webhook handler for Payment Link purchases, to record orders and deliver downloads.
4. Credit-pack checkout improvements 1–4 above.
5. Invoicing: a customer (with address), deposit and milestone invoices with automatic tax and
   `days_until_due`, and an `invoice.paid` webhook.
6. Go-live checklist: live keys (restricted), live registrations, live webhook endpoint, and
   account activation.
