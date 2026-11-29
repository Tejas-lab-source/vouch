# Runbook: lawful requests and takedown orders

Owner: the founders (admins). Lawyer: [to be named]. Never disclose anything before the
lawyer has seen the order.

## 1. An order or notice arrives (email, post or the grievance form)

1. Check it is genuine: call the issuing office on a number you find yourself, not the one in
   the message.
2. Send it to the lawyer. Note the deadline it gives. A takedown order has 3 hours
   (`TAKEDOWN_ORDER_HOURS`); act on the content first if the lawyer agrees.
3. Find the account. Use the public id from a profile link, or the admin console's user
   lookup.

## 2. Record it (admin console → Record a lawful request)

- Fill in:
  - the authority
  - their reference (FIR, order or notice number)
  - the legal basis (section and act)
  - only the scope the order covers
- Recording places a **legal hold** at once. The account's data is preserved even if it is
  deleted.
- With fewer than 2 active admins (`LAWFUL_EXPORT_APPROVERS`), the console refuses. Then
  handle the request **manually with the lawyer**:
  - write down every step
  - do not export anything from the database yourself
  - add a second admin as soon as possible

## 3. A second admin decides (Lawful requests panel)

- Approve only if the order is genuine, the lawyer has agreed and the scope matches the
  order. Otherwise reject: this releases the hold.
- The admin who recorded the request cannot approve it.

## 4. Disclose

- On the console page, enter the request id and **Download the approved package**. It is a
  watermarked JSON file, available for 24 hours.
- Send it only to the named authority, through the channel the lawyer approves. Never by
  WhatsApp or personal email.
- Every download is in the audit log. The disclosure record cannot be changed or deleted.

## 5. Close

- When the authority confirms receipt and the lawyer agrees, **Close and release the hold**
  in the panel. If the student had deleted the account, its erasure starts then.

## Takedown of content (no data disclosed)

- Hide the profile, or ban the user from the report or the user lookup. Intimate images
  reported through the form are already disabled at once.
- Resolve the grievance with a short note. It is emailed to the complainant.
