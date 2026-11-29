# A finished visit carries its diagnosis, recorded as a Condition by its own step

SATUSEHAT rejects a `finished` Encounter that has no `Encounter.diagnosis` (rule 10457, seen in contract check run `20261128120120`, #83). `Encounter.diagnosis` references a Condition, so the hub needs a Condition to close any visit. The source system now sends the visit's principal diagnosis on `visit.finished` (`diagnosis: { code, display }`, ICD-10). A new step, **record diagnosis**, runs before update visit. It creates the Condition with search-then-create (ADR 0005) under the business identifier `condition/{org}|{visitId}`. Update visit then sends the finished Encounter with one `diagnosis` that references that Condition.

## Considered Options

- **Reference a Condition the source system already submitted**: rejected. Nothing in scope writes Conditions to SATUSEHAT, so the hub would depend on a system it can't see, and a missing Condition would block every visit.
- **Create the Condition inside update visit**: rejected. One step would then cause two records. Effect-once is claimed per step (ADR 0004), and a step's attempt log, pins and remote identifier describe exactly one record.
- **Leave out the diagnosis, or send a placeholder one**: rejected. Without one, every update visit is rejected (10457). A made-up diagnosis would put false clinical data on a national record.

## Consequences

- A case has five steps: create visit, submit prescription, submit dispense, record diagnosis, update visit. `visit.finished` releases the last two. Record diagnosis becomes `ready` when it is the current step; update visit always waits for it.
- `visit.finished` without a valid `diagnosis` is `422 VALIDATION_FAILED` at ingest. The hub checks only the code's ICD-10 format; whether the code exists is left to SATUSEHAT.
- One diagnosis per visit, sent as `rank: 1` with the role `DD` (discharge diagnosis). Secondary diagnoses are not supported.
- Migration 0014 renumbers update visit from step 4 to step 5 and gives every existing case a record diagnosis step. For a case that update visit already closed, the step is marked `completed` with no remote record: it was closed before diagnoses existed, and holds none. For a case whose `visit.finished` was recorded without a diagnosis but which is not closed yet, record diagnosis is rejected by step-time validation (`PAYLOAD_INVALID`), so an operator abandons the case.
- The mock SATUSEHAT rejects a `finished` Encounter without a `diagnosis` that references a Condition it holds (ADR 0006), and the contract check creates a Condition before its `encounter-update` probe.

## Amendment: a stale Encounter id after record diagnosis (#91)

The Condition is created on the Encounter id create visit stored. Update visit may then find that id stale (#10): its search finds one other Encounter, or its `PUT` answers `404`/`410` and a re-search finds one. The Condition is still on the old Encounter, and SATUSEHAT may refuse a `diagnosis` that references a Condition on another Encounter. The mock refuses it (`REFERENCE_NOT_FOUND`); whether the sandbox does is unknown. Update visit then searches the visit's Condition by `condition/{org}`. If the Condition record diagnosis stored is on the Encounter found, as after a platform-side move that took both, the id is refreshed and the step retried as before. Otherwise the step dead-letters as `CONDITION_ON_STALE_ENCOUNTER`, sends nothing, and keeps create visit's `remote`. The reason is `replayable`: a replay completes once the Condition is on the new Encounter at SATUSEHAT. Until then an operator abandons the case.

Considered and rejected:

- **Re-point or re-create the Condition**: re-creating adopts the old Condition, since search-then-create finds it by `condition/{org}`. Re-pointing it needs a Condition update that reopens a completed step, and effect-once is claimed per step (ADR 0004). The sandbox might not even require it.
- **Stop the mock requiring the Condition's `encounter` to match**: nothing documents that SATUSEHAT allows a mismatch, and the mock validates independently of the hub (ADR 0006). A contract-check probe at the sandbox could settle it, and would then reopen this decision.
