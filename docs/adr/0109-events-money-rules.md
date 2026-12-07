# ADR 0109: Money rules (no in-app payments in v1) (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

- Cost is display-only: `free`, `at_venue` ("Pay ₹X at venue") or `upfront` ("₹X upfront to organiser"). `upfront` is accepted only for **trips hosted by a Verified Organiser**; the server refuses it for any other host or category.
- Every paid event shows the fixed warning "Payments are between you and the host. Vouch doesn't process or refund payments." (in the API as `paymentNotice`, so clients cannot forget it).
- Titles, descriptions and rules are scanned for phone numbers, UPI ids, payment links, URLs, handles and e-mail addresses (after normalisation: digits spelled out, spaced digits, `@upi` handles, "gpay", "phonepe"). A hit is a validation error. Contact happens in the app only.
- No payment, escrow, refund, ticketing or wallet code exists or is added; v2 is out of scope.
