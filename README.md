# Integration Hub

A hub that takes pharmacy events from a hospital's source system and delivers them to SATUSEHAT (HL7 FHIR R4), so that each step of a visit has its effect at SATUSEHAT once (effect-once) and in order. Domain terms are in [GLOSSARY.md](GLOSSARY.md); decisions are in [docs/adr](docs/adr).

**Where to read next:** the [architecture](#architecture), [why it is not microservices or a broker](#decisions), [what happens when each part fails](#what-happens-when-x-fails), and the [deliberate limitations](#deliberate-limitations). The evidence is in [`bigrun.commitments.json`](bigrun.commitments.json) (fixed before any result), [`results/`](results) (every official run, pass or fail) and [`docs/live-checks.md`](docs/live-checks.md) (runs against the real sandbox). The API contract is [docs/api.md](docs/api.md).

## Architecture

```mermaid
flowchart LR
  src["Source simulator<br/>(stands in for the hospital system)"]
  ops["Operator dashboard<br/>(Next.js)"]

  subgraph hubsvc["Hub service (main.ts)"]
    ing["Ingestion"]
    orch["Case Orchestration"]
    adminapi["Operator API<br/>replay · abandon · mappings"]
  end

  subgraph pg["Postgres: the only source of truth"]
    keys[("idempotency_key")]
    cases[("case · source_event<br/>rejection · replay · abandonment")]
    outbox[("step = the outbox<br/>attempt (append-only)")]
    maps[("drug_mapping · location_mapping<br/>kfa_product")]
    recon[("reconciliation_*")]
  end

  subgraph workers["Worker processes, 2 by default (worker-main.ts)"]
    claim["Outbox and Worker<br/>claim · lease · retry"]
    steps["Steps<br/>search-then-create"]
    lookup["Mapping and Lookup<br/>IHS numbers · KFA"]
    valid["Validation<br/>(step-time)"]
    adapter["SATUSEHAT Adapter<br/>limiter · breakers · token"]
    reconw["Reconciliation"]
  end

  redis[("Redis<br/>never load-bearing")]
  mock["Mock SATUSEHAT<br/>FHIR · KFA v2 · token<br/>own validator, submission log"]

  subgraph obs["Observability"]
    prom["Prometheus"] --> graf["Grafana"]
    jaeger["Jaeger"]
  end

  src -- "POST /v1/events<br/>Idempotency-Key" --> ing
  ing --> orch
  ing -- "one transaction" --> keys & cases & outbox
  ops -- "admin API key<br/>(server-side)" --> adminapi
  adminapi --> cases & outbox & maps
  claim -- "FOR UPDATE SKIP LOCKED<br/>+ lease" --> outbox
  claim --> steps --> lookup & valid
  steps --> adapter
  lookup --> maps
  adapter -- "HTTPS" --> mock
  reconw --> recon
  reconw --> adapter
  adapter -. "shared rate limit,<br/>token backoff" .-> redis
  lookup -. "ihs_practitioner cache" .-> redis
  prom -. "scrape /metrics" .-> hubsvc & workers
  hubsvc & workers -. "OTLP traces" .-> jaeger
  ops -. "metrics" .-> prom
```

The hub is **one codebase with two kinds of process**. The hub service answers the source system and the operator. The workers deliver steps to SATUSEHAT. They share no memory and never call each other: everything between them goes through Postgres. Accepting an event writes the idempotency key, the case, the source event and any step it makes eligible **in one transaction**. That row in `step` is the outbox entry. A worker claims it with `FOR UPDATE SKIP LOCKED` under a lease. The mock SATUSEHAT and the source simulator are separate programs only because they stand in for external systems (ADR 0001). Redis holds only things the hub can lose: the shared rate-limit bucket, the token-endpoint backoff and the practitioner IHS-number cache (ADR 0003).

### A case and its steps

A case is one visit with five steps in a fixed order: create visit (`visit.started`), submit prescription (`prescription.written`), submit dispense (`drug.dispensed`), then record diagnosis and update visit (both released by `visit.finished`, ADR 0009). Source events may arrive in any order. They are stored at once, but a step is released only when the step before it has completed (ADR 0004).

```mermaid
stateDiagram-v2
  direction LR
  [*] --> awaiting_event: case opened
  awaiting_event --> ready: its event arrives,<br/>and it is the current step
  awaiting_event --> blocked: its event arrives early
  blocked --> ready: the step before completes
  ready --> in_flight: a worker claims it (lease)
  retry_wait --> in_flight: availableAt reached
  in_flight --> in_flight: lease ran out,<br/>another worker takes over
  in_flight --> completed: record found or created,<br/>remote id and pins stored
  in_flight --> retry_wait: transient failure<br/>(or worker shutdown)
  in_flight --> dead_lettered: permanent failure,<br/>or 15th attempt failed
  dead_lettered --> ready: operator replays
  awaiting_event --> abandoned: operator abandons
  blocked --> abandoned: operator abandons
  dead_lettered --> abandoned: operator abandons
  completed --> [*]
  abandoned --> [*]
```

The case's status is derived from its **current step**, its earliest step not yet completed: `awaiting_event` makes the case `waiting`, `ready`/`in_flight`/`retry_wait` make it `active`, `dead_lettered` makes it `dead_lettered`, and no current step means `completed`. `abandoned` is the one status set directly, by an operator. Only a `waiting` or `dead_lettered` case can be abandoned, and nothing ends a case except completion or abandonment (ADR 0007). A `waiting` case that has waited longer than `STALLED_AFTER_MS` is flagged `stalled`, and that flag changes nothing about it.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> waiting
  [*] --> active
  waiting --> active: the needed event arrives
  active --> waiting: a step completes,<br/>the next awaits its event
  active --> dead_lettered: a step fails permanently
  dead_lettered --> active: replay
  active --> completed: update visit completes
  waiting --> abandoned: operator, with a note
  dead_lettered --> abandoned: operator, with a note
  completed --> [*]
  abandoned --> [*]
```

## Decisions

**Locked stack.** NestJS + Fastify for the hub, Kysely for data access (no ORM, so transactions and locks stay visible), Vitest for tests, Next.js for the three-screen dashboard, Jaeger as the trace backend.

**Architecture decision records** ([docs/adr](docs/adr)):

- [0001](docs/adr/0001-modular-monolith.md) Modular monolith with a separate worker process, not microservices
- [0002](docs/adr/0002-postgres-outbox-no-broker.md) Postgres transactional outbox as the queue; no message broker
- [0003](docs/adr/0003-postgres-is-idempotency-source-of-truth.md) Postgres is the source of truth for idempotency; Redis is only a fast path
- [0004](docs/adr/0004-effect-once-one-step-in-flight-per-case.md) Claim effect-once, serialised per case: one step in flight per case
- [0005](docs/adr/0005-search-then-create.md) Search SATUSEHAT by local identifier before every create
- [0006](docs/adr/0006-mock-validates-independently.md) The mock SATUSEHAT enforces validation rules with its own implementation
- [0007](docs/adr/0007-cases-end-by-completion-or-operator-abandonment.md) Cases end only by completion or by an operator abandoning them
- [0009](docs/adr/0009-diagnosis-as-a-condition-step.md) A finished visit carries its diagnosis, recorded as a Condition by its own step

**Why not microservices.** The guarantees this project exists to show (idempotent ingest, order per case, effect-once) are easiest to prove when the state they depend on sits in one Postgres database behind one transaction boundary. Splitting the hub would add network hops, distributed transactions and deployment surface without solving a problem the project has. The hub is one codebase with explicit module boundaries, deployed as a hub service and a worker process. The mock SATUSEHAT and the source simulator are separate programs only because they stand in for external systems. An import-boundary check (`pnpm boundaries`, in CI) keeps the mock, the simulator, the harnesses and the dashboard from importing any hub code. See ADR 0001.

**Why not a broker.** With Kafka, RabbitMQ or SQS, accepting an event would mean writing the case to Postgres and publishing to the broker: two systems, no shared transaction, and a crash between them either loses the step or sends it for a case that was rolled back. The outbox puts the step in the same transaction as the state change that makes it eligible, so the two can't disagree. Workers claim it with `FOR UPDATE SKIP LOCKED` and a lease, so a crashed worker's step becomes claimable again. A Redis queue was rejected too, because Redis is allowed to lose data here. The committed big run (10,000 events) is far within what one Postgres handles. See ADR 0002.

**Why Redis can't be the idempotency check.** The obvious duplicate check is "is this key in Redis? If not, accept the event and then store the key". It passes every sequential test. Under concurrent resends it fails: several requests check before any of them has written, so they all see "not seen yet". The hub keeps that naive store (`IDEMPOTENCY_STORE=naive-redis`, clearly labelled and never the default) next to the real one so the failure can be seen. `pnpm demo:naive-race` fires 20 identical requests (same `Idempotency-Key`, same body) at once against each store:

- **naive Redis**: the answers differ. One request is accepted (`202`), and the rest get `409` instead of the original answer, because each checked, then raced to write.
- **Postgres**: all 20 answers are identical. The accepting transaction inserts the key row *first*. Concurrent duplicates wait on its primary key, then read and return the first request's stored `202`.

Postgres is the source of truth: a uniqueness constraint over (source system, idempotency key), in the same transaction as the case it accepts. Redis may sit in front of a check like this as a fast path, but it may lose any key at any time without changing an answer. See ADR 0003.

**Closed component list.** Postgres, Redis, Prometheus, Grafana, OpenTelemetry + Jaeger, the mock SATUSEHAT, the source simulator, the hub service + worker, and the Next.js dashboard. Nothing else is added: no Kafka or RabbitMQ, Kubernetes, service mesh, event sourcing, CQRS, ELK/Loki, multi-role auth or user model.

**Effect-once, not exactly-once.** The hub claims that each step causes exactly one record at SATUSEHAT however many times it is delivered or attempted, and that steps of a case take effect in order. It does not claim exactly-once delivery, which no network path can promise. The claim is to be checked by the mock SATUSEHAT, which counts submissions independently of the hub (ADR 0004, 0006).

## Not supported

This is the design the hub is built to; the ingest and dead-letter codes below land with the tickets that implement each step.

| What | Why |
|---|---|
| Compounded drugs | A compounded item has several ingredients, each with its own KFA code and quantity. A case carries exactly one drug item with one KFA product. |
| Tapering regimens | A tapering dose needs a sequence of dosage instructions. The hub sends one dosage instruction per prescription item. |
| Prescription document references | The source event contract carries no document, and none of the pharmacy steps needs one. |
| Weight/height observations | They are separate Observation records outside the pharmacy steps (create visit, submit prescription, submit dispense, record diagnosis, update visit). |
| The national prescription number | Prescriptions are identified only by the hospital's own identifiers under the `prescription/{org}` and `prescription-item/{org}` systems. |
| The outpatient-pharmacy visit flow | Only the hospital-side flow is modelled, so `Encounter.serviceType` 64 (Pharmacy) is never sent. |
| Multi-item prescriptions | One step in flight per case is what keeps visit records from being duplicated. One case per item would share the visit steps across cases and break that, so a prescription without exactly one item is rejected at ingest with `UNSUPPORTED_MULTI_ITEM` (ADR 0004). |
| Therapeutic substitution | Only substitution within the same KFA 91 set (a different product with the same active ingredients) is supported. A dispense with different active ingredients dead-letters the case with `UNSUPPORTED_THERAPEUTIC_SUBSTITUTION`. |
| Secondary diagnoses | `visit.finished` carries one diagnosis, recorded as one Condition and sent as the Encounter's discharge diagnosis, rank 1 (ADR 0009). |
| Patient creation | Registering a patient at SATUSEHAT is not a pharmacy act. A patient not found by NIK or the documented fallbacks dead-letters the case with `PATIENT_NOT_FOUND`, and one the lookup can't tell apart from another with `PATIENT_AMBIGUOUS`. |

## Deliberate limitations

These were chosen with their cost in view, not overlooked.

| Limitation | Why it is accepted |
|---|---|
| **Abandoning a case leaves partial records at SATUSEHAT.** An Encounter and a MedicationRequest from completed steps stay there, with no dispense and the visit never `finished`. | A compensating step (e.g. marking the Encounter `cancelled`) would be one more write that must be effect-once, and a new way to fail inside the action meant to end failures. The case lists what it left (`abandonment.remoteRecordsLeft`), reconciliation keeps checking those records, and cleaning them up is a hospital operations task (ADR 0007). |
| **Cases closed before migration 0014 have no `Encounter.diagnosis`.** SATUSEHAT now requires one on a `finished` Encounter (rule 10457). | Since ADR 0009, `visit.finished` carries the ICD-10 diagnosis, and a record diagnosis step creates the Condition the Encounter references. Contract check run `20261129041526` confirmed the sandbox creates, searches and references it. Visits closed before then are left as they are: source events are immutable, and the hub never received a diagnosis for them. A visit finished without a diagnosis but not yet closed dead-letters `PAYLOAD_INVALID` and is abandoned. |
| **Some mock responses come from the documentation, not the sandbox.** | Every mock response template records where its shape came from (`packages/mock-satusehat/src/templates/provenance.ts`). The Contract check re-tags each one it confirms `sandbox-observed`; all 14 success and ordinary error shapes it sends are. The 5xx, 429 and token-throttle bodies are still `satusehat-docs` or `assumed`, because the check deliberately never provokes them against a shared sandbox. The hub reads only their status and `Retry-After`, so a wrong body shape can't change what it does. A wrong status could. |
| **The mock is stricter than the sandbox.** | The mock enforces the rules with its own code (ADR 0006), and where the documents leave a rule open it takes the strict reading: a whole-name match, an unknown search parameter rejected, a `diagnosis` Condition that must be on the same Encounter (ADR 0009, amendment). The sandbox is more permissive than production, so passing the sandbox proves little. Passing the stricter mock is the bar, and a rejection by the mock in a normal run is a finding. The cost is that the hub may refuse things production would accept, which the [Live check](docs/live-checks.md) is there to catch. |

## Known risks

| Risk | Why it is taken |
|---|---|
| Only Tablet and Kapsul products can be prescribed or dispensed | SATUSEHAT counts drug quantities in a drug form (`v3-orderableDrugForm`), not the KFA dose form (rules 10348, 10349, 10050), and publishes no mapping between the two. The hub maps only the pairs its examples show, `BS066` Tablet → `TAB` and `BS019` Kapsul → `CAP` (`docs/research/satusehat-medication-quantity-and-type.md`). A product of any other dose form is built with no quantity unit, and step-time validation dead-letters it `PAYLOAD_INVALID`; a new pair is a code change, then a replay. |

## What happens when X fails

Each entry says what the hub does on its own, what an operator sees, and what they do. The defaults are those of the mock profile. Every number here is in `apps/hub/src/config.ts`. The dead-letter codes and their class (`replayable`: fix the cause, then replay; `source_data`: abandon is suggested) are in [docs/api.md](docs/api.md#dead-letter-reasons).

Three mechanisms cover most of it:

- **Retries.** A transient failure (timeout, network error, `5xx`, `408`, `429`, or a `401` that one token refresh didn't cure) ends the attempt and puts the step in `retry_wait`. The next attempt waits a random delay of up to `min(60s, 1s·2ⁿ⁻¹)`, or the `Retry-After` if that is later (capped at 300s). A failed read is also retried twice inside the attempt (after 100 ms and 400 ms). Writes are never resent within an attempt, except once after a `401` that a token refresh cures. If the 15th attempt since the last replay also fails, the case is dead-lettered `RETRIES_EXHAUSTED` (replayable). With the backoff's random waits, that is at most about 10 minutes of continuous failure, often less.
- **Search-then-create.** Every attempt first searches SATUSEHAT by the step's business identifier, adopts a record it finds, and creates only if there is none (ADR 0005). So a write that landed but whose answer was lost is found and adopted on the next attempt, not created again (effect-once). This relies on SATUSEHAT indexing a new record before the next attempt's search.
- **Circuit breakers.** Each worker process has one breaker for each platform API (FHIR, KFA v2, token). It opens when 20 or more calls in the last 10s include at least half `5xx`s, timeouts or resets. While any breaker is open, the worker claims nothing. After 30s (`SATUSEHAT_BREAKER_OPEN_MS`) one probe call is let through, and a success closes the breaker.

**SATUSEHAT down** (5xx, timeouts, resets).
*Hub:* reads are retried inside the attempt, then each attempt ends transient and the step backs off. Once a worker has seen enough failures, its FHIR breaker opens and it stops claiming, so cases stop spending attempts. This is not airtight. Attempts already running when the breaker opens fail with it, and when it goes half-open several claims can race the one probe. Both count as attempts. At low traffic (fewer than 20 calls in 10s per worker) the breaker never opens at all, and steps simply retry until `RETRIES_EXHAUSTED`. Either way, search-then-create keeps every step to one record.
*You see:* `circuit_breaker_state{upstream}`, `upstream_request_duration_seconds{status_class="5xx"|"timeout"|"network"}` and `step_attempts_total{outcome="transient"}` (Grafana *Upstreams & cache*). The dashboard shows `!` on Integration status. The worker's `/readyz` lists its breakers but stays `200`: an open breaker means SATUSEHAT is unhealthy, not the worker.
*You do:* nothing while it is down. Afterwards, replay the `RETRIES_EXHAUSTED` group ("Replay all N" on the Dead-letter screen).

**429 storm.**
*Hub:* the FHIR and KFA v2 rate limits are kept in one Redis bucket shared by every worker. A `429` with `Retry-After` pushes that shared bucket back by the `Retry-After`, up to 30s, so every worker slows down together. The step itself waits for the later of its backoff and the `Retry-After` (up to 300s). A `429` is not a health failure, so it never opens a breaker. It does count as an attempt, so a storm lasting longer than the retry schedule ends in `RETRIES_EXHAUSTED`.
*You see:* `upstream_request_duration_seconds{status_class="429"}` and `rate_limiter_wait_seconds`, plus a worker log line "SATUSEHAT answered 429".
*You do:* replay what exhausted. If SATUSEHAT's real limit is lower than the hub's, there is no setting for that: the limits come with `SATUSEHAT_PROFILE` (100/50 rps for the mock, 5/2 for `live-sandbox`), so changing them is a code change.

**Token endpoint throttled.**
*Hub:* each worker process holds one token and renews it after 80% of its life, with one renewal in flight at a time. SATUSEHAT documents one token request per minute after a failed one. So after any failed token request, every worker leaves the endpoint alone for 60s, shared through Redis. A failed early renewal keeps using the token that is still valid. Once the token has expired, attempts fail fast as transient (`TokenUnavailable`). They still count toward the 15, so a long throttle ends in `RETRIES_EXHAUSTED`. Wrong client credentials look the same: they end in `RETRIES_EXHAUSTED`, not `PLATFORM_FORBIDDEN`. The auth breaker in practice never opens, because the 60s backoff keeps token calls far below its 20-call threshold.
*You see:* `upstream_request_duration_seconds{upstream="auth"}`, the span `auth.token`, and "the token endpoint is backing off" in the worker's log.
*You do:* check the credentials (`.env.live` for the sandbox), then replay.

**A worker crashes mid-attempt.**
*Hub:* the step stays `in_flight` until its lease runs out (`WORKER_LEASE_MS`, 90s). The next claim logs the dead attempt as `lease_expired` and takes the step over at once. If the crashed attempt had already sent its write, search-then-create finds the record and adopts it. If the old worker comes back and tries to store an outcome, it no longer holds the lease, so the outcome is discarded. A lease that runs out on the 15th attempt dead-letters `RETRIES_EXHAUSTED`. A graceful stop (`SIGTERM`) doesn't wait for a lease. The worker lets attempts finish for up to 70s (shorter than the lease), then releases each unfinished one as `worker_shutdown`, and another worker claims it at once.
*You see:* `step_attempts_total{outcome="lease_expired"}`, and `lease_expired` in the step's attempt log.
*You do:* restart the worker. The other worker keeps going meanwhile.

**The hub service restarts.**
*Hub:* nothing is buffered in memory. An ingest commits whole or not at all, in one transaction. On `SIGTERM`, `/readyz` turns `503 draining`, new requests get `503 SERVICE_DRAINING` with `Retry-After: 5`, and requests in flight get 10s. A source system that resends with the same `Idempotency-Key` gets the original `202` (with `Idempotent-Replayed: true`) if its request committed, or a fresh accept if it didn't. The hub keeps keys for at least 24h (`IDEMPOTENCY_RETENTION_HOURS`). A resend after that gets `409 EVENT_ALREADY_RECORDED`. Workers are not affected, since they share only Postgres with the service.
*You see:* `503`s on ingest for the restart's duration, and `ingest_duplicates_total` rising as source systems resend.
*You do:* nothing. The source system must resend with the same key, which is its part of the contract ([docs/api.md](docs/api.md#idempotency)).

**Redis down.**
*Hub:* correctness doesn't depend on Redis (ADR 0003). Ingest's idempotency check is in Postgres. Each worker falls back to a rate-limit bucket of its own, at its share (`rps ÷ WORKER_PROCESSES`), and the 429 hold-off and token backoff become per process. The practitioner IHS-number cache counts as a miss, so lookups go to SATUSEHAT. When Redis returns, the shared bucket is used again. One gap: the hub service needs Redis **at start-up** and exits 1 without it, though once running it carries on.
*You see:* `/readyz` reports `redis: down` with `gating: false` and stays `200`. A worker's `/readyz` shows `limiter.mode: local_fallback`, along with `rate_limiter_wait_seconds{mode="local_fallback"}` and `cache_requests_total{result="error"}`.
*You do:* bring Redis back. Nothing needs replaying.

**Postgres down.**
*Hub:* Postgres is the one thing the hub can't work without. Ingest answers `500 INTERNAL_ERROR`, so the source system resends later with the same key, and nothing half-written survives. `/readyz` on the service and workers turns `503 not_ready`, and `/metrics` on the hub service fails too, because its case gauges are read from the database. Workers keep polling and logging "claiming a step failed". An attempt in progress can't store its outcome, so its step is taken over as `lease_expired` once Postgres is back. Dropped connections are logged and replaced. They don't crash a process. At start-up a process waits 30s for Postgres, then exits 1. The pool sets no query timeout, so a Postgres that hangs rather than refusing connections can hold requests open.
*You see:* `503 not_ready` on `/readyz`, gaps in the `cases` and `outbox_*` gauges, and `500`s in `ingest_request_duration_seconds`.
*You do:* bring Postgres back. Steps resume on their own, and leases that expired are reclaimed.

**A mapping is missing.**
*Hub:* step-time validation finds no mapping for the visit's `locationCode` or the item's `drugCode` before anything is sent, and dead-letters the case `MAPPING_MISSING` (replayable). A drug code mapped to a KFA code KFA v2 doesn't know shows up the same way.
*You see:* the case's `missingMapping` (`{ kind, localCode }`) and the `MAPPING_MISSING` group on the Dead-letter screen.
*You do:* "Save & replay" on the case, or `PUT /v1/admin/mappings/{drugs|locations}/{localCode}` and then replay. A replay restarts the attempt count, fetches KFA details again and searches past the IHS-number cache. Change the seed file too, because the seeds are reloaded at every worker boot.

**Bad source data.**
*Hub:* what can be checked on arrival is refused synchronously. That covers `422 VALIDATION_FAILED`, `UNSUPPORTED_MULTI_ITEM`, `PRESCRIPTION_MISMATCH` and `FINISHED_BEFORE_STARTED`, `422 IDEMPOTENCY_KEY_REUSED` for a key reused with another body, and `409 EVENT_ALREADY_RECORDED` for an event already recorded. A refused event changes nothing, and its code is kept in the visit's rejection log. What needs SATUSEHAT or KFA to judge dead-letters the case when its step runs. `UNSUPPORTED_THERAPEUTIC_SUBSTITUTION`, `SUBSTITUTION_MISMATCH` and `PATIENT_`/`PRACTITIONER_AMBIGUOUS` are `source_data`. `PATIENT_`/`PRACTITIONER_NOT_FOUND` are `replayable`: they complete on replay once the person exists at SATUSEHAT. SATUSEHAT rejecting a payload is `PAYLOAD_INVALID`, a hub bug.
*You see:* the Dead-letter screen grouped by class and reason, and the case's `rejections`.
*You do:* source events are immutable, so abandon a `source_data` case with a note. Later events for an abandoned case are refused `409 CASE_ABANDONED`, so a corrected visit needs a new visit number. Replay a `NOT_FOUND` case once the person exists.

**A case stalls.**
*Hub:* nothing. A case waiting for a source event that never comes waits for ever. Once it has waited longer than `STALLED_AFTER_MS` (24h) it is flagged `stalled`, and that flag changes nothing (ADR 0007). Only `waiting` cases stall. An `active` case retrying is not flagged: it ends in `RETRIES_EXHAUSTED` instead.
*You see:* `cases_stalled` (Grafana *Hub overview*), the Stalled queue and count on the dashboard, and `GET /v1/cases?stalled=true`. The case's `waitingFor` names the missing event, and its `rejections` often explain why it is missing (e.g. a prescription refused as `UNSUPPORTED_MULTI_ITEM`).
*You do:* ask the source system to resend the missing event. A corrected event is accepted, because the refused one never consumed its key. If it will never come, abandon the case with a note.

## Commitments

Every number an evidence run is judged by is committed in [`bigrun.commitments.json`](bigrun.commitments.json) before any result exists:

- **Big run**: 10,000 events (2,000 visits × 4 events + 2,000 duplicates) with 30% transient faults on reads and writes, judged by zero lost events, zero duplicate submissions, order per case, and zero dead-lettered or abandoned cases.
- **Load test**: ingest capacity at 200 events/s for 5 min after a 30s warm-up, with no faults, judged by p95, p99 and the non-2xx rate.
- **Cache run**: the before-and-after that decides whether each IHS-number cache stays in the code (`pnpm cacherun`, below).
- **World dataset**: 1,000 patients drawn uniformly across visits, and 30 practitioners.

The rules:

- **Every official run is published, pass or fail.**
- A change to the commitments file needs a reason in its commit message. Its full history is public: [history of `bigrun.commitments.json`](https://github.com/fudi-mahfudin/integration-hub/commits/main/bigrun.commitments.json).
- The big-run harness refuses an official run on a dirty tree or if the file changed since its own commit, and its report records the git SHA, the file's hash and that commit's date. The load test follows the same rules.

## Big run results

<!-- bigrun:start -->
Latest official run: **PASS**, [`2026-12-01-5839edc`](results/bigrun/2026-12-01-5839edc/report.md), started 2026-12-01 03:57 UTC at `5839edc`.

| | |
|---|---|
| Events sent | 10,000 |
| Cases completed | 2,000 |
| Total duration | 21.5 min |
| Accepted events/s | 57.2 |
| Ingest p95 (client) | 12 ms |
| End-to-end per case p95 | 1184.0 s |
| Realized fault rate, reads / writes | 30.1% / 30.5% |

Environment: Apple M1 Pro, 10 cores, 32 GiB RAM, Darwin 27.2.0 (arm64), Docker 29.7.2, Node v24.22.3.

Every official run: [results/bigrun/INDEX.md](results/bigrun/INDEX.md). The commitments and their history: [history of `bigrun.commitments.json`](https://github.com/fudi-mahfudin/integration-hub/commits/main/bigrun.commitments.json).
<!-- bigrun:end -->

### Running the big run

`pnpm bigrun` brings the compose stack up as committed (1 hub service and 2 workers with pinned limits, scheduled reconciliation off, 5% trace sampling), refuses to run if the stack differs or delivers anywhere but the mock, and drives the committed run. In order, it writes the manifest, sets the faults with one `PUT /__mock/faults`, sends the batch open loop at 50 events/s, and polls the case list every 5s. Then it judges every invariant from the hub's side and the mock's and writes a report. It exits 0 on PASS, 1 on FAIL and 2 if it refuses to start. Waiting gives up after 10 min without a completed step, or 60 min after the first send; either way it still writes a full FAIL report listing the stuck cases.

- `pnpm bigrun --official`: the committed run, from a clean tree only. It writes `results/bigrun/<date>-<shortsha>/` (`report.md`, `report.json`, `manifest.json`, `mock-report.json`, and `mock-log.ndjson.gz`, which is not committed) and lists the run in [`results/bigrun/INDEX.md`](results/bigrun/INDEX.md). Commit them, pass or fail.
- `pnpm bigrun:publish`: uploads the latest official run's mock log as a GitHub Release asset (`bigrun-<dir>`) and rewrites the section above.
- `pnpm bigrun --ci`: the same run at 200 visits, with the same ratios, fault weights and deadlines. CI runs it on every pull request.
- `pnpm bigrun --set path=value`: overrides a committed value under `bigRun` (e.g. `--set arrival.eventsPerSecond=25`). The report flags every override, and such a run is never official.

Runs that are not official write to `results/bigrun-unofficial/` (not committed). The harness reaches the stack on `localhost` (`BIGRUN_HUB_URL`, `BIGRUN_MOCK_URL`, `BIGRUN_PROMETHEUS_URL`).

## Load test results

<!-- loadtest:start -->
Latest official load test: **PASS**, [`2026-12-01-0f88e5e`](results/k6/2026-12-01-0f88e5e/report.md), started 2026-12-01 04:24 UTC at `0f88e5e`.

| Measured phase | |
|---|---|
| Arrival rate, committed / sent | 200 / 200 events/s |
| Ingest p95 / p99 (client) | 5 ms / 10 ms |
| Non-2xx rate | 0.000% |

Environment: Apple M1 Pro, 10 cores, 32 GiB RAM, Darwin 27.2.0 (arm64), Docker 29.7.2, Node v24.22.3.

Every official load test: [results/k6/INDEX.md](results/k6/INDEX.md).
<!-- loadtest:end -->

### Running the load test

`pnpm loadtest` measures how fast the hub accepts source events, separately from the big run. It brings the stack up exactly as the big run does, and refuses to run if the stack differs or the mock has faults set. The source simulator then plans an event file from the world dataset: the big run's seed and event mix, a fifth of the requests duplicates (same `Idempotency-Key`, byte-identical body), one request per arrival. k6 (`grafana/k6:2.4.0`, the compose service `k6`, profile `loadtest`) replays the file in order with `constant-arrival-rate`: 200 events/s for a 30s warm-up, then 200 events/s for the 5 min measured phase. The committed thresholds apply only to the measured phase: ingest p95 < 200 ms, p99 < 500 ms and non-2xx < 0.1%, measured on the client side. The run also fails if the measured phase sent fewer requests than its 60,000 arrivals (dropped, or failed before sending), because then it didn't hold the committed rate. It also fails if k6 itself ended abnormally. The harness exits 0 on PASS, 1 on FAIL and 2 if it refuses to start.

- `pnpm loadtest --official`: the committed load test, from a clean tree only. It writes `results/k6/<date>-<shortsha>/` (`report.md`, `report.json`, `k6-config.json`, `k6-summary.json`, and `events.ndjson`, which is not committed), lists the run in [`results/k6/INDEX.md`](results/k6/INDEX.md), and rewrites the section above. Commit them, pass or fail.
- `pnpm loadtest --set path=value`: overrides a committed value under `loadTest` (e.g. `--set durationSeconds=20`). The report flags every override, and such a run is never official. It writes to `results/k6-unofficial/` (not committed).

The workers keep delivering the load test's cases after k6 ends. Run `pnpm stack:down` before a big run so the two don't share the stack.

## Cache run results

<!-- cacherun:start -->
Latest official Cache run: [2026-11-28-d0550b0](results/cache/2026-11-28-d0550b0/report.md), 2026-11-28 02:03 UTC, at `d0550b0`.

- `ihs_practitioner`: upstream reads per case 37.3% fewer, e2e p95 19.7% better (spread 14.4 s): clears bars 1 and 2: stays if the official big run passes with it on (bar 3).
- `ihs_patient`: upstream reads per case 9.6% fewer, e2e p95 4.2% better (spread 12.7 s): misses the bar: removed from the code, this result kept.

Every official Cache run: [results/cache/INDEX.md](results/cache/INDEX.md).
<!-- cacherun:end -->

### Running the Cache run

`pnpm cacherun` decides from measured numbers whether each IHS-number cache stays in the code (#20). It runs the three committed arms, no cache, `ihs_practitioner` only, and both caches, three times each, alternating: 9 runs. Each run deletes the Postgres and Redis containers with their data, so it starts with no cases and a cold cache. It then brings the stack up as the big run does, with the arm's `IHS_CACHES` on the workers, and sets the mock to answer every read 150 ms and every write 300 ms late, with no faults. These latencies are assumed constants, not sandbox measurements. Then it drives the big run's batch to completion. It measures upstream reads (the GETs the mock received) per completed case, each cache's hit ratio (from the workers' `cache_requests_total`), end-to-end case time p50/p95, attempt duration and drain duration. A cache stays only if, against the arm without it, the median reads per completed case drop by ≥ 20%, the median of the runs' e2e p95 improves by ≥ 10% and by more than the max–min spread of either arm's runs, and an official big run passes with it on. A cache that misses is removed from the code, and its result stays published. `ihs_patient` was removed that way: the hub now refuses `IHS_CACHES=ihs_patient`, and `pnpm cacherun` refuses (exit 2) before its first run, since its third arm needs it. The committed Cache run reruns only at `d0550b0`, where it was measured. With the committed latencies a run takes about 40 minutes, so the whole Cache run takes about 6 hours. It exits 0 once it has written its report, whatever the caches' outcomes, 1 if a run could not be measured (the runs measured so far stay in `runs.json`), and 2 if it refuses to start.

- `pnpm cacherun --official`: the committed Cache run, from a clean tree only. It writes `results/cache/<date>-<shortsha>/` (`report.md`, `report.json`, `runs.json`), lists the run in `results/cache/INDEX.md`, and rewrites the section above. Commit them, pass or fail.
- `pnpm cacherun --ci`: each run at the CI visits (200). `pnpm cacherun --set path=value` overrides a committed value under `cacheRun` (e.g. `--set runsPerArm=1`). Neither is ever official; they write to `results/cache-unofficial/` (not committed).

It deletes the local Postgres and Redis data, like `pnpm stack:down`.

## Contract check

The Contract check (`pnpm contract:check`, #48) sends the same fixed requests to the real SATUSEHAT sandbox and to an in-process mock SATUSEHAT, and diffs their answers by shape, never by value. It is how a change in the real platform is noticed. Run it by hand before closing each milestone and after a SATUSEHAT portal version bump. It refuses to run when `CI` is set.

1. **Set up once.** Have the sandbox credential `/wizard` walk you through the portal (Sandbox > Kode Akses API). It writes the git-ignored `.env.live` (see `.env.live.example`), creates our sandbox Location with one POST, and records its id, the official dummy NIKs, the dummy pharmacist's IHS number (it no longer resolves by NIK on the sandbox, see `docs/research/sandbox-dummy-pharmacist.md`) and a KFA 93 product in the git-ignored `live-seed.json` (see `live-seed.example.json`). Credentials come from the environment only.
2. **Run** `pnpm contract:check`. In order, it sends: a token request; KFA v2 product, virtual product and template product lookups; Patient and prescriber searches by NIK and a pharmacist search by IHS number; a Location search; an Encounter create and its search; a Condition create and its search; the Encounter's PUT; a MedicationRequest create and its search; a MedicationDispense create (identifiers unique to the run, `CONTRACT-<runId>`); a deliberately invalid payload (400); a bogus token (401); and a random id (404). A request that needs an answer one side didn't give is skipped. It never provokes 429, 5xx or the token throttle.
3. **Read the report.** A request **fails** when the status, the media type, `Retry-After`, a value type, `resourceType`, an OperationOutcome issue severity/code, or a key the hub reads differs. It **warns** on a key or a `Location`/`ETag` header only the sandbox sends that the hub doesn't read. Ordering and keys only the mock has are **info**. Exit code: 0 pass, 1 fail, 3 inconclusive (a side gave no answer), 2 refused.
4. **Commit the tag change.** Each template whose every request passed is re-tagged `sandbox-observed` with the check date in `packages/mock-satusehat/src/templates/sandbox-observed.ts`; a template that failed loses its tag. Commit that file. Raw answers go to the git-ignored `.recordings/contract/<runId>/` and are never committed or shared; only `report.md`, which holds no values, may be shared.

## Live check

The Live check (`pnpm live:check --portal-version=<v>`, #49) runs four fixed fictional cases through the built hub service and a worker against the real SATUSEHAT sandbox, on an empty hub database of its own (`hub_live`), and reads every record back. Run it by hand right after the Contract check, before closing each milestone and after a portal version bump. It refuses to run when `CI` is set. Its setup (the `liveCheck` block of `live-seed.json`), cases, checks and outcomes, and the committed run log, are in [docs/live-checks.md](docs/live-checks.md). Raw traffic goes to the git-ignored `.recordings/live/<runId>/`.

## Quick start

You need Node 24 (see `.nvmrc`), pnpm 11, and Docker.

```sh
corepack enable     # use the pnpm version pinned in package.json
pnpm stack:up       # build and start everything in compose, then run a small simulated batch to completion
```

`pnpm stack:up` builds the images. It starts Postgres, Redis, Prometheus, Grafana and Jaeger, runs the one-shot `migrate`, and starts the mock SATUSEHAT, the hub service and two workers, waiting until each is healthy. Then it runs the source simulator once. The simulator plans 20 fictional visits from the world dataset (seed 44). It sends their 80 source events, plus duplicates, events out of order, substitutions and fallback patient lookups, to the hub as the development source system. It waits until every case has completed and exits 0, or exits 1 and prints every failed check. Run it again for another batch: each run's visits get new ids. `SIM_SEED` and `SIM_VISITS` change the batch (`SIM_VISITS=200 pnpm stack:up`; the other settings are in [packages/simulator/README.md](packages/simulator/README.md)).

While it runs and afterwards, look at:

- the cases: `curl -H 'Authorization: Bearer dev-source-key' 'http://localhost:3000/v1/cases?source=simulator'`
- what reached SATUSEHAT: `curl http://localhost:3001/__mock/report` (empty sections: no duplicate submission, nothing out of order) and `http://localhost:3001/__mock/log`
- Grafana on http://localhost:3300, Jaeger on http://localhost:16686, Prometheus on http://localhost:9090

`pnpm stack:down` stops everything and deletes its data.

## Run it from a clean clone

To develop, run the parts on the host instead:

```sh
corepack enable     # use the pnpm version pinned in package.json
pnpm install        # install workspace dependencies
pnpm deps:up        # start Postgres and Redis (compose), wait until healthy
pnpm migrate        # one-shot: apply database migrations
pnpm test           # run the full suite against the real Postgres and Redis
```

To run the hub service itself:

```sh
pnpm build
pnpm --filter @integration-hub/hub start # serves http://localhost:3000
```

Then send a source event as the development source system (its API key, `dev-source-key`, is public and for local runs only; production sets `HUB_SOURCES`):

```sh
curl -i http://localhost:3000/v1/events \
  -H 'Authorization: Bearer dev-source-key' \
  -H "Idempotency-Key: $(uuidgen)" \
  -H 'Content-Type: application/json' \
  -d '{"type":"visit.started","visitId":"V-1","occurredAt":"2026-03-02T08:00:00+07:00","data":{"patient":{"nik":"9271060312000001","mrn":"MRN-1"},"practitioner":{"nik":"7209061211900001"},"encounterClass":"AMB","locationCode":"POLI-UMUM","startedAt":"2026-03-02T08:00:00+07:00"}}'
```

The API is described in [docs/api.md](docs/api.md).

To deliver accepted visits to SATUSEHAT, also run the mock SATUSEHAT and the worker process (each in its own terminal, after `pnpm build`). The worker's defaults point at the mock on port 3001 with its public development credentials:

```sh
node packages/mock-satusehat/dist/main.js         # mock SATUSEHAT on http://localhost:3001
pnpm --filter @integration-hub/hub start:worker   # claims steps from the Postgres outbox
```

Each worker serves its metrics on `http://localhost:3002/metrics` (`WORKER_PORT`; a second worker on the same host needs another, e.g. `WORKER_PORT=3003`), and the hub service on `http://localhost:3000/metrics`. Both also serve `/livez` and `/readyz` (see [docs/api.md](docs/api.md#get-livez-and-get-readyz)). To see the metrics in Grafana:

```sh
pnpm obs:up   # start Prometheus (http://localhost:9090) and Grafana (http://localhost:3300), wait until healthy
```

Both start scripts preload `dist/instrumentation.js` (`node --import`), which instruments pg, ioredis and the HTTP server and client for traces (ADR 0008).

Prometheus scrapes the hub service on port 3000 and workers on 3002 and 3003 every 5s, through `host.docker.internal`. Grafana opens on the **Hub overview** dashboard (is ingest healthy, and where are the cases?); **Worker & outbox** (is work flowing?) and **Upstreams & cache** (is SATUSEHAT the problem?) are beside it in the *Integration Hub* folder. The dashboards are provisioned read-only from `observability/grafana/dashboards/*.json`: change the JSON, not the UI. There are no alert rules.

`pnpm obs:up` also starts Jaeger (http://localhost:16686), where the hub service and the workers export traces over OTLP (`TRACE_EXPORT_URL`, default `http://localhost:4318/v1/traces`). A visit spans up to four traces, one per source event: each starts at its `POST /v1/events` and its `ingest.accept`, and the attempts of that event's step follow as children, with their SATUSEHAT, KFA, IHS-number and token calls, pg queries and Redis commands under them. Search by the tag `case.id=<case id>` to see all of a case's traces. Every span is redacted before export, like a log line. Sampling is parent-based, at `TRACE_SAMPLE_RATIO` of the traces that start in the hub (default 1; the big run uses 0.05). Jaeger keeps traces in memory, so a restart loses them. Without Jaeger running, the spans are dropped.

The worker loads the mapping seeds at boot: `apps/hub/seed/location-mappings.json` (the simulator's location codes mapped to the world dataset's locations) and `apps/hub/seed/drug-mappings.json` (its local drug codes mapped to the world's KFA codes, plus three entries noted as deliberately wrong for the KFA failure paths). Loading them again changes nothing. KFA details are fetched from KFA v2 the first time a code is used and stored.

Operators act with the admin API key (`HUB_ADMIN_API_KEY`; the development key `dev-admin-key` is public, and production must set its own): they keep mappings through `PUT`/`DELETE /v1/admin/mappings/...`, which writes the same tables as the seeds, and replay or abandon cases (see [docs/api.md](docs/api.md)). The seeds are loaded at every worker boot, so a seeded code an operator changed through the API is set back to its seed entry when a worker restarts: change the seed file too. A waiting case is flagged `stalled` after `STALLED_AFTER_MS` (default 24h); that changes nothing about it. Reconciliation compares the cases at rest with their records at SATUSEHAT and reports every divergence without changing a case. The workers run it every `RECONCILIATION_INTERVAL_MS` (default 15 min; `0` turns that off), and an operator can request a run through `POST /v1/admin/reconciliation/runs`.

The worker keeps under a rate limit per platform API (100 rps for FHIR and 50 for KFA v2 against the mock; 5 and 2 with `SATUSEHAT_PROFILE=live-sandbox`), shared by all worker processes through Redis. Without Redis, each worker keeps to its share of it, by `WORKER_PROCESSES` (default 2). While a platform API's circuit breaker is open, the worker claims nothing. Each worker process carries out `WORKER_CONCURRENCY` attempts at once (default 4), each on a different case: one step per case is still in flight (ADR 0004).

The worker caches the practitioners' IHS numbers it finds by an exact NIK lookup in Redis for 24h (`ihs_practitioner`; `IHS_CACHES=none` turns it off), under an HMAC of the NIK with `IHS_CACHE_PEPPER` (the development pepper is public; production must set its own). Patients are searched for at SATUSEHAT every time: their cache missed the Cache run bar and was removed. Fallback lookups and "not found" are never cached. A Redis error, or an answer slower than 50 ms, counts as a miss. A replayed step searches past the cache and overwrites the entry, and SATUSEHAT permanently rejecting a step's write deletes every entry that attempt used. Each attempt log entry says whether each IHS number came from the cache or from SATUSEHAT (`lookupSources`). Redis keeps nothing on disk.

**The dashboard** (`apps/dashboard`, Next.js) is the operator's screen for the hub, after `pnpm build`, with the hub service running:

```sh
pnpm dashboard   # serves http://localhost:3100
```

Its sidebar has three screens, ordered by urgency: Dead-letter (with the dead-lettered count), Cases (with the stalled count) and Integration status (`!` when a worker's circuit breaker is not closed, `?` when Prometheus doesn't answer). Cases lists cases by queue (All, Needs action, Stalled, Waiting, Active, Completed, Abandoned), step, source and visit number. Beside the list, one case's whole story is shown on one timeline, with Replay, Abandon… and, for `MAPPING_MISSING`, the mapping fix with "Save & replay". Dead-letter groups the dead-lettered cases by reason class (replayable, or source data: abandon is suggested), then by reason code with count and oldest age, with Replay and Abandon… per case, "Replay all N" on replayable groups and replay of a selection; a bulk replay asks for a second click within 5s, then the dashboard's server replays the cases one after another. Integration status shows numbers read from Prometheus, now (the last minute), over 1h and over 24h: ingest, steps, platform APIs with each worker's breaker and limiter mode, cases by status, and the latest reconciliation run, with a link to Grafana. The dashboard's server holds the admin API key (`HUB_ADMIN_API_KEY`, default `dev-admin-key`) and calls the hub at `HUB_URL` (default `http://localhost:3000`); the browser never sees the key. It reads metrics from `PROMETHEUS_URL` (default `http://localhost:9090`), links each case to its traces at `JAEGER_UI_URL` (default `http://localhost:16686`) and links to Grafana at `GRAFANA_URL` (default `http://localhost:3300`). `pnpm --filter @integration-hub/dashboard dev` runs it with hot reload.

To see why Redis alone can't detect duplicate ingests (ADR 0003), run `pnpm demo:naive-race` (after `pnpm deps:up` and `pnpm migrate`). It fires 20 identical requests at once against the deliberately broken `IDEMPOTENCY_STORE=naive-redis` and then against the Postgres store, and prints how the answers differ.

To run the mock SATUSEHAT on its own (it needs no Postgres or Redis), see [packages/mock-satusehat/README.md](packages/mock-satusehat/README.md).

`pnpm deps:down` stops the containers and deletes their data.

Defaults match `compose.yaml`, so no `.env` is needed. If ports 5432 or 6379 are taken, start compose with `POSTGRES_PORT`/`REDIS_PORT` (and `PROMETHEUS_PORT`/`GRAFANA_PORT`/`JAEGER_UI_PORT`/`JAEGER_OTLP_PORT` for 9090, 3300, 16686 and 4318) and point the hub and tests at them with `DATABASE_URL`/`REDIS_URL` (see `.env.example`).

The hub never migrates itself: always run `pnpm migrate` before starting it. At start-up the hub service and each worker wait up to 30s for Postgres, then exit 1 if the schema is at another migration than the one they were built for. The test suite runs the same migrations in its global setup, on its own `hub_test` database on the server `DATABASE_URL` names, which it creates if it is missing. So a hub or worker you run by hand on `hub` never claims the suite's steps.

**Stopping.** `SIGTERM` or `SIGINT` (Ctrl-C) drains a process instead of killing it, and `/readyz` turns `503 draining`. The hub service answers requests on connections still open with `503 SERVICE_DRAINING` and gives requests in flight 10s; `SHUTDOWN_DELAY_MS` (default 0) keeps it serving that long first, for a load balancer. A worker claims nothing more and lets its attempts in progress end, for up to `WORKER_DRAIN_DEADLINE_MS` (default 70s). At that deadline, or at a second signal, it aborts them and logs each as `worker_shutdown`, and another worker takes their steps at once. A reconciliation run it was executing is stopped once it holds no step lease, marked `interrupted`, and not resumed. Both exit 0.

**In containers.** `pnpm app:up` builds the hub image (`apps/hub/Dockerfile`) and the mock's (`packages/mock-satusehat/Dockerfile`). It starts the mock SATUSEHAT on port 3001 (`MOCK_PORT`), the hub service on port 3000 and two workers on 3002 and 3003 in compose, after the one-shot `migrate` service has completed. The workers deliver to that mock, so stop a mock running on the host first. `pnpm stack:up` does the same and also runs the source simulator (see [Quick start](#quick-start)). Compose gives the hub service 15s and the workers 80s to drain before it kills them (`stop_grace_period`).

## Repository layout

| Path | What |
|---|---|
| `apps/hub` | The hub: one NestJS + Fastify codebase, deployed as the hub service (`main.ts`) and the worker process (`worker-main.ts`) (ADR 0001) |
| `apps/dashboard` | The operator's Next.js dashboard: it talks to the hub only through its HTTP API, with the admin API key held server-side |
| `apps/hub/seed` | The operator's location and drug mapping seeds, loaded idempotently at boot |
| `packages/mock-satusehat` | The mock SATUSEHAT: a stateful fake platform with its own validator (ADR 0006) and the `/__mock/*` inspection and control API; never deployed publicly |
| `packages/simulator` | The source simulator: plans seeded batches of fictional visits from the world dataset and sends them to the hub as a source system |
| `packages/bigrun` | The big-run harness (`pnpm bigrun`): drives the committed big run through the simulator, judges it from the hub's and the mock's side, and writes and publishes its report |
| `packages/bigrun/k6` | The load test's k6 script; `pnpm loadtest` (same package) builds its options from the commitments and judges its summary |
| `packages/bigrun/src/cacherun` | The Cache run (`pnpm cacherun`, same package): runs the arms, measures them, and judges each IHS-number cache against the bar |
| `packages/contract-check` | The Contract check (`pnpm contract:check`): the fixed requests, the shape diff, and the re-tagging of passed templates; local-only |
| `packages/live-check` | The Live check (`pnpm live:check`): the four live cases through the built hub against the sandbox, a recording proxy, and the read-back checks; local-only |
| `results/bigrun` | Every official big run's report, and `INDEX.md` |
| `results/k6` | Every official load test's report, and `INDEX.md` |
| `results/cache` | Every official Cache run's report, and `INDEX.md` |
| `docs/api.md` | The hub's API contract |
| `docs/live-checks.md` | The Live check's procedure and its committed, value-free run log |
| `compose.yaml` | Local infrastructure, and (profile `app`) the mock SATUSEHAT, the hub service, two workers and the one-shot `migrate`, (profile `simulator`) the one-shot source simulator, and (profile `loadtest`) k6, the load test's one-shot load generator; only components from the closed list |
| `observability` | Prometheus scrape config and the Grafana data source and dashboards, provisioned from committed JSON (Jaeger needs no config) |
| `.github/workflows/ci.yml` | CI: typecheck, the import-boundary check (`pnpm boundaries`), and the same `pnpm test` against Postgres and Redis service containers; and the big run at 200 visits (`pnpm bigrun --ci`) against the compose stack |

