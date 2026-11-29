import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Record diagnosis (#83, ADR 0009). A case gains a fifth step: record
 * diagnosis takes seq 4, and update visit moves from 4 to 5, with its
 * attempts and replays. The attempt log is append-only, so its trigger is
 * switched off for this one renumbering, inside the migration's transaction.
 *
 * Each existing case gets record diagnosis in the state its update visit was
 * in, except that the step the case was at becomes record diagnosis: an
 * update visit that was `ready`, `in_flight`, `retry_wait` or
 * `dead_lettered` is now `blocked` behind a `ready` record diagnosis, and a
 * dead-lettered case is active again. A record diagnosis copied as
 * `completed` has no remote record: its case was closed before diagnoses were
 * recorded. One whose `visit.finished` carries no diagnosis is rejected by
 * step-time validation, and an operator abandons its case.
 */
export const recordDiagnosisMigration: Migration = {
  async up(db: Kysely<unknown>) {
    await sql`alter table attempt drop constraint attempt_step_fkey`.execute(db);
    await sql`alter table step drop constraint step_seq_check`.execute(db);

    await sql`alter table attempt disable trigger attempt_append_only`.execute(db);
    await sql`update attempt set seq = 5 where seq = 4`.execute(db);
    await sql`alter table attempt enable trigger attempt_append_only`.execute(db);
    await sql`update replay set seq = 5 where seq = 4`.execute(db);
    await sql`update step set seq = 5 where seq = 4`.execute(db);

    await sql`alter table step add constraint step_seq_check check (seq between 1 and 5)`.execute(db);
    await sql`alter table attempt add constraint attempt_step_fkey foreign key (case_id, seq) references step (case_id, seq)`.execute(db);

    await sql`
      insert into step (case_id, seq, name, event_type, state, updated_at)
      select case_id, 4, 'record_diagnosis', 'visit.finished',
             case when state in ('awaiting_event', 'blocked', 'completed', 'abandoned') then state else 'ready' end,
             now()
        from step
       where seq = 5
    `.execute(db);
    await sql`
      update step
         set state = 'blocked', lease_token = null, lease_expires_at = null, claimed_at = null,
             available_at = null, dead_letter_reason = null, updated_at = now()
       where seq = 5 and state in ('ready', 'in_flight', 'retry_wait', 'dead_lettered')
    `.execute(db);
    await sql`
      update "case" c
         set status = 'active', dead_lettered_since = null, updated_at = now()
       where c.status = 'dead_lettered'
         and exists (select 1 from step s where s.case_id = c.id and s.seq = 4 and s.state = 'ready')
    `.execute(db);
  },
};
