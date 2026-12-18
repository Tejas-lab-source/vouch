# Runbook: monthly restore drill

The real procedure is `restore.md`. This drill rehearses it every month **into a scratch
database**, never touching production, so we know the backups work and how long a restore takes.
Targets: backup age under 26 hours, restore finished (and verified) within 4 hours.

Who: the owner or an on-call engineer. Time needed: about 30–60 minutes. Cost: one scratch
Render Postgres for about an hour (delete it at the end).

## Before you start

- [ ] It is not during an incident or a deploy.
- [ ] You can open the API's Render shell (production or staging, whichever you drill).
- [ ] Note the start time (UTC) for the log.

## Steps

1. **Check the newest backup's age.** In Grafana, `vouch_backup_age_seconds` (alert at 26 h), or
   the `vouch-backup` cron job's last log line. Write down the age.
2. **Create the scratch database.** Render → New → Postgres, same region, the smallest plan,
   name `vouch-drill-YYYYMMDD`. Copy its **internal** connection URL (keep it in your shell only).
3. **Restore the nightly dump into it**, from the API's Render shell:

   ```bash
   node scripts/backup.js fetch latest /tmp/drill.pgdump
   ```

   ```bash
   RESTORE_DATABASE_URL=<scratch database URL> node scripts/backup.js restore /tmp/drill.pgdump
   ```

   ```bash
   rm /tmp/drill.pgdump
   ```

   `restore` refuses the live `DATABASE_URL`, creates the module roles, restores and runs
   `migrate up`. Note when it finished: **restore time** = start of step 3 to here.

   Optionally also rehearse Render's own point-in-time recovery (Render → the database →
   Recovery) into a second scratch database, then `DATABASE_URL=<that URL> node migrations/run.js up`.

4. **Verify** against the scratch database (`psql "<scratch URL>"`):
   - [ ] the migrations table has the newest migration in the repository;
   - [ ] row counts are plausible compared with production's dashboard (users, profiles,
         matches, messages); paste the numbers into the log notes, no personal data;
   - [ ] `SELECT count(*) FROM platform.outbox WHERE published_at IS NULL` is small;
   - [ ] the newest `created_at` in `chat.messages` is close to the backup time (backup age).
5. **Delete the scratch database** in Render, and confirm it is gone. A drill database holds
   real personal data: it must not outlive the drill.
6. **Record the result** (below).

## Recording the result

Add one row to the **Restore drill log** at the end of `restore.md` in a small pull request
(title "Restore drill YYYY-MM-DD"):

| Column       | What to write                                                              |
| ------------ | -------------------------------------------------------------------------- |
| Date         | The drill date (UTC), `YYYY-MM-DD`                                         |
| Backup age   | From step 1, e.g. `9 h`                                                    |
| Restore time | Step 3 duration, e.g. `6 min`; add verification time in Notes              |
| Verified by  | Your name or role                                                          |
| Notes        | Environment (staging / production backup), counts checked, anything broken |

If a target was missed (backup older than 26 h, restore over 4 h) or a step failed, open an
incident (`incident.md`, SEV-2) and link it in Notes. Two failed drills in a row block new
campuses until fixed.

Also tick "Restore drill" in `launch-checklist.md` §3 for the first drill on Render.
