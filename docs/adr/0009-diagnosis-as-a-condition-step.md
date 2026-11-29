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
