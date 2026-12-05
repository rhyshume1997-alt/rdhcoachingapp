# 09 · Kahunas migration strategy

**Status: not started. Requires separate approval (phase 7).** No real client data has been imported.

## What Kahunas allows (Dec 2026 research)
- **No coach-level bulk export or public REST API was found** in the help centre. The documented CSV flow is *import* into Kahunas.
- Kahunas' trust page says a coach can request a client's data export, but **it is sent to the client**.
- Archived clients' data is deleted 12 months after archiving.
- A Zapier integration exists, with triggers such as check-in form submitted.
- Third-party guides describe a per-client zip containing:
  - profile
  - check-ins
  - workout and nutrition logs
  - measurements
  - photos

  It is said to exclude chat. **This is unverified. Ask Kahunas support what a coach export contains before planning around it.**

## Plan

1. **Ask Kahunas support** (written) for: a coach export of all clients, the formats, whether photos are included, and whether the API or Zapier can read historical data.
2. **Decide per data type:**

| Data | Approach |
|---|---|
| Client profile (name, email, start date) | Re-enter or CSV from your own records. Small. |
| Current programme | Rebuild in the new builder (also a good test of the builder) |
| Current macro targets | Re-enter (one version per client) |
| Bodyweight history | CSV import if exportable. Otherwise ask the client to export via their own data request and forward it. |
| Lift history | Import top sets only for PR baselines (CSV template). No PRs are claimed without a baseline. |
| Progress photos | Only with fresh **explicit photo consent** in the new app. Client uploads their own, or bulk import from their export zip. |
| Check-in answers | Archive the PDF/zip for reference. Don't import free text. |
| Messages | Not migrated. Keep the Kahunas export for the record. |

3. **Pilot:** 3 volunteers, then a 2-week parallel run, then fix issues.
4. **Batch:** the rest in groups of ~10 per week, each with an invite, a consent, a short "welcome to the new app" walkthrough, and a first workout together.
5. **Cut-over:** cancel Kahunas after every client has logged in the new app for 2 weeks. Keep the export archive encrypted. Delete it according to the retention policy.

## Safeguards
- Imports run as reviewed scripts against a **staging** database first. A diff report is shown to Rhys before production.
- Every imported row is tagged `source = 'kahunas-import'` with the import batch id, so a batch can be rolled back.
- Units are normalised (lb→kg with the original value kept). Dates use Europe/London.
