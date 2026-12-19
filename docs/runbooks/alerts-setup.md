# Runbook: alert contact point (email and Telegram)

The alert rules in `infra/grafana/` send every production alert to one Grafana **contact point**,
named by `GRAFANA_CONTACT_POINT`. If that contact point is missing or still has Grafana's
placeholder address, alerts fire and reach no one. Since Phase 27, `node infra/grafana/sync.js`
checks this first and stops with a clear message (nothing is uploaded) when:

- the name is a placeholder (`${CONTACT_POINT}`, `<…>`, `changeme`, `example`, empty);
- no contact point with that exact name exists (the message lists the ones that do);
- an email contact point has no addresses, or only a placeholder like `<example@email.com>`;
- a Telegram contact point has no bot token or no chat id.

Create the contact point first, then sync. Nothing here involves pasting a secret into git,
chat or a GitHub secret: tokens go into Grafana only.

## Option A: email (simplest)

1. Grafana Cloud → **Alerting → Contact points → + Add contact point**.
2. Name: for example `Owner`. Integration: **Email**.
3. Addresses: the owner's address and a second person's, separated by `;`.
4. **Test** → confirm the test email arrives (check spam; add Grafana's sender to contacts).
5. Save.

Do not use `grafana-default-email` as is: it ships with `<example@email.com>`.

## Option B: Telegram (fast on a phone)

1. In Telegram, talk to **@BotFather** → `/newbot` → pick a name. Keep the **bot token** it gives
   you somewhere private (a password manager), not in the repository.
2. Create a group (for example "Vouch alerts"), add the bot and the people on call. Send any
   message in the group.
3. Get the **chat id**: open `https://api.telegram.org/bot<token>/getUpdates` in your browser and
   read `chat.id` (group ids start with `-`). Delete the browser history entry afterwards.
4. Grafana → **Alerting → Contact points → + Add contact point**. Name: for example `Owner`.
   Integration: **Telegram**. Paste the bot token and the chat id. **Test**, then save.

You can add both integrations (email and Telegram) to the same contact point; the sync accepts
it as long as at least one can deliver.

## Then sync and test

In your own shell (values from Grafana; the token is a service account token with Editor):

```bash
GRAFANA_URL=https://<stack>.grafana.net GRAFANA_TOKEN=<token> GRAFANA_PROMETHEUS_UID=<uid> GRAFANA_CONTACT_POINT=Owner node infra/grafana/sync.js
```

The first line of output names the contact point and its integrations. Then send a test alert
and remove it once it arrives (about 2 minutes):

```bash
node infra/grafana/sync.js --test-alert
```

```bash
node infra/grafana/sync.js --clear-test-alert
```

(Both need the same four variables.) Record the date in `launch-checklist.md` §3.

## When it fails

| Message                                         | Fix                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| `GRAFANA_CONTACT_POINT "…" is a placeholder`    | Set the variable to the real contact point name.                      |
| `contact point "…" does not exist (found: …)`   | Names are exact and case-sensitive; pick one from the list or add it. |
| `… still has a placeholder address`             | Edit the email contact point; put real addresses in.                  |
| `… has no bot token` / `… has no chat id`       | Edit the Telegram integration (Option B, steps 1–3).                  |
| `Grafana GET /api/v1/provisioning/…: 401 / 403` | The token is wrong or lacks Editor; create a new service account key. |
