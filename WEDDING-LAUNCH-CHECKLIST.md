# Weddo wedding launch checklist — 0.25.0

Updated: 2026-10-31. This records the implemented request journey and the remaining launch work. It does not claim complete parity with all Folia videos or production readiness.

## Agreed pricing

- Essential covers the selected room, number of guests, tables, chairs and standard decor.
- With a configured guest setup rate: Essential = fixed hall price + guest setup rate × selected guest count. A rate of 0 means the fixed price includes all guests within capacity.
- Existing listings without a configured guest setup rate keep their guide price and explicitly require admin confirmation of the count based price. No commercial rate was invented for those listings.
- Catering/menu/portion count, singer/music, oriental dancer, photography and decor upgrades are optional extras above Essential. They remain unpriced until reviewed.
- The final quote lists Essential, every requested extra, service fees and taxes. Its total includes every listed amount. Amounts currently use whole EGP, matching the existing application.

## Implemented customer and admin journey

- [x] Existing wedding / conference entry choices; weddings, engagements and henna use the new celebration journey.
- [x] Select venue/room, date/session, guests, Essential budget, package and optional partner email.
- [x] Save a private server draft and create its linked event plan; resume from My celebrations.
- [x] Open the existing seating editor and 3D preview; continue directly to extras.
- [x] Choose optional extras with type/menu and catering quantity. A researched directory supplies preferences, without asserting a partnership or booking availability.
- [x] Review selections and submit to the admin queue. The submitted layout is a frozen snapshot, including table/seat assignments. Unneeded guest contact details stay out of that snapshot.
- [x] Admin sees requested details, submitted 2D layout, illustrative 3D arrangement and submitted floor plan, when provided.
- [x] Admin prices every requested item and enters payment/cancellation terms. Customer receives an in-app notification. Quote email is queued for both recipients when delivery is configured, or explicitly marked as a local preview/disabled.
- [x] Customer accepts the current quote. The customer can report an external transfer reference; the admin verifies receipt externally before confirming the booking.
- [x] Admin advances confirmed events through preparation and completion. History is visible to the customer.
- [x] Optimistic versions reject stale edits/quotes; owner and admin permissions are checked on the server. Confirmed slots reject another confirmation and appear blocked in venue search.

- [x] Customer requests unpaid amendments; admin returns the request to draft. Earlier quote revisions remain read-only, and resubmission retains history.
- [x] Customer requests cancellation; pending review pauses changes and keeps confirmed slots reserved until approval. Admin records an explicit agreed refund and later its verified external reference. No money is transferred by these forms.
- [x] Private customer/admin conversation with ownership, CSRF, role checks, bounded history and duplicate-safe retry.
- [x] Budget partial payment tracking; edit expenses, tasks and timeline items; task status/priority/overdue filtering; schedule location/notes/end time/overlap warnings.
- [x] Guest CSV preview/mapping/confirmation; complete contact/dietary/notes export with formula protection. Contact column displays email and phone together.
- [x] Explicit HTTPS hosting configuration, Secure cookies, demo/preview restrictions, optional allowlisted proxy identity, persistent mail outbox and bounded retry worker. Real services remain unconfigured locally.

## Folia reference comparison

Supplied video contact sheets were reviewed across seating (6), guests (6), budget (5), tasks (6) and timeline (4). This was sampled visual review, not proof of exact behavior parity for every interaction. The editor is not yet an exact Folia equivalent.

| Video group | Current implementation | Known remaining differences |
| --- | --- | --- |
| Seating | Table presets, drag/guest assignment, room objects, private floor image, reference scale, zoom, undo/redo and current-view printing. Odd-sized room objects remain at integer positions at canvas edges. | Per-side chair counts, table rotation/grouping, multiple floor plans, true physical calibration and full multi-page table/guest/dietary PDF reports. The existing distance is a reference annotation, not an engineering scale. |
| Guests | Contact/dietary/notes, groups, RSVP, fixed meal options; CSV preview/manual mapping/confirmation and full export. | Custom meal types/colors, household/couple/family records, wedding-party roles, separate invitation stages and configurable table columns/sorting. |
| Budget | Categories, editable expenses, paid/unpaid/partial amounts and outstanding totals. | Supplier invoice documents and any detailed clip interactions beyond these records have not been reproduced or accepted as equivalent. No online checkout. |
| Tasks | Editable category/assignee/date/status/priority/description, starter list and overdue filter. | Detailed parity with every action in each clip still needs acceptance. |
| Timeline | Editable start/duration/person/location/notes, calculated end time, midnight handling and overlap warnings. | Detailed template, document-sharing and export parity has not been established. |

## Required before public launch

- [ ] Team supplies approved inventory, actual Essential/guest rates, decor scope, supplier contacts and availability. Configure package per-guest rates; public mode excludes sample venues.
- [ ] Team approves payment, cancellation/refund terms, support contact, privacy terms and operator responsibilities. The application records manual decisions and does not invent commercial policies.
- [ ] Owner configures domain, TLS proxy, persistent storage, email sender/API key and a scheduled delivery worker. Verify real recipient delivery and bounces on staging; no live email was sent during development.
- [ ] Configure a payment provider and verify callbacks/reconciliation if online checkout is required. Current payment/refund workflows record externally verified operations only.
- [ ] Schedule protected off-host backups, rehearse restoration, set monitoring/error alerts and prepare support operations.
- [ ] Complete the remaining Folia features above and acceptance review. Native Android/iOS applications remain separate work; responsive web is not a released native app.
- [ ] Complete real mobile-device, accessibility and staging acceptance checks against real catalog and hosting configuration. No review guarantees absence of all vulnerabilities.

## Evidence for 0.25.0

All 13 test files passed, including amendment/quote history, cancellation/refund state transitions, confirmed-slot retention/release, ownership/admin/CSRF rules, request message retries, email token revocation and lease handling, production config, partial payments, task/schedule field persistence and CSV round trips/mapping limits. Syntax checks and runnable build succeeded.

Desktop browser checks used only dummy accounts and a separate database on localhost:4174: customer request message, amendment pending state (quote acceptance hidden), budget edit from 2,500 to 4,000 paid with 6,000 remaining and persistence after reload, CSV preview/column mapping/confirmation and imported email/phone display. The last inspected guest page reported no captured console errors. Browser checks are not a replacement for real device/staging acceptance.

Container image build could not be exercised because the Docker daemon was unavailable. No public deployment, production credentials, live messages or financial transfers were made.

## Directory sources

Names are inquiry preferences, not a ranking of the best suppliers. Sources checked on 2026-10-31:

- [Amr Diab](https://amrdiab.net/), [Tamer Hosny official artist channel](https://www.youtube.com/channel/UC0PClesNONq7W_h1Mvj1z2g), [Mohamed Hamaki](https://hamaki.me/).
- [Dina](https://elcinema.com/en/person/1063300/), [Randa Kamel](https://randakamelmusic.com/), [Safinaz](https://elcinema.com/en/person/2068236/).
- [The Catering Co. Kitchen](https://www.thecateringcokitchen.com/), [Crown Catering](https://crownforcatering.com/), [LOZAN](https://www.lozan.catering/), [Ghada Nawara Catering](https://nawara.world/), [Abela Egypt](https://www.abelaegypt.com/).
