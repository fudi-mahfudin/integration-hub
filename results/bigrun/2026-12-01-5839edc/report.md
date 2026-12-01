# Big run 2026-12-01-5839edc: PASS

An **official** run: the committed big run, unchanged, from a clean tree.

Run `MX46172T`, 2,000 visits and 10,000 events, fault seed 20261125. Started 2026-12-01T03:57:05.540Z, ended 2026-12-01T04:18:36.990Z: completed.

## Provenance

- Git SHA: [`5839edc4416c1db6c5d6116c96b2508f771a835b`](https://github.com/fudi-mahfudin/integration-hub/commit/5839edc4416c1db6c5d6116c96b2508f771a835b)
- `bigrun.commitments.json` SHA-256: `d7678295913f71a49ce2ac1b149a08715fb6d55151540779cf3c01e457bb13c8`
- Its last commit: [`5e3f20e`](https://github.com/fudi-mahfudin/integration-hub/commit/5e3f20e5536fb15e0c6e3b6826ca725c03875039), 2026-11-29T11:11:20+07:00

## Invariants

| Check | Expected | Actual | |
|---|---|---|---|
| every send answered as expected | 10000 | 10000 | PASS |
| every simulator check held | 0 | 0 | PASS |
| the batch drained | completed | completed | PASS |
| steps claimable, in flight or in retry_wait | 0 | 0 | PASS |
| completed cases | 2000 | 2000 | PASS |
| waiting cases | 0 | 0 | PASS |
| dead-lettered cases | 0 | 0 | PASS |
| abandoned cases | 0 | 0 | PASS |
| completed steps | 10000 | 10000 | PASS |
| visits with their five effects in order at the mock | 2000 | 2000 | PASS |
| mock report: duplicate submissions | 0 | 0 | PASS |
| mock report: out-of-order effects | 0 | 0 | PASS |
| mock report: overlapping requests | 0 | 0 | PASS |

## Measurements

Information only: none of these is a pass criterion.

| Measurement | Value |
|---|---|
| Accepted events/s (simulator) | 57.2 |
| Completed steps/s (case API; Prometheus) | 7.74; 7.75 |
| Ingest latency p50 / p95 / p99, client (10000 requests) | 7 / 12 / 20 ms |
| Ingest latency p50 / p95 / p99, server (Prometheus, bucketed) | 3 / 9 / 15 ms |
| End-to-end per case p50 / p95 / p99 / max | 1047.7 / 1184.0 / 1226.3 / 1259.9 s |
| Outbox lag max / p95 | 231.0 / 212.1 s |
| Rate limiter wait p95 | 758 ms |
| Circuit breaker opens | fhir 0 |
| Durations: send / drain / total | 168 / 1124 / 1291 s |

### Realized faults (mock log)

| Group | Calls | Faulted | Rate | By kind |
|---|---|---|---|---|
| reads | 23634 | 7114 | 30.1% | connection_reset 1430, http_503 1444, http_429 1449, http_500 1456, timeout 1335 |
| writes | 11944 | 3643 | 30.5% | http_500_after_apply 870, connection_reset 232, http_503 491, timeout_after_apply 829, http_429 511, http_500 463, timeout 247 |

### Attempts per step (case API)

| Step | Mean | p99 | Max | Histogram (attempts: cases) |
|---|---|---|---|---|
| create_visit | 1.45 | 4 | 5 | 1: 1298, 2: 536, 3: 139, 4: 22, 5: 5 |
| submit_prescription | 1.40 | 4 | 9 | 1: 1370, 2: 494, 3: 108, 4: 23, 5: 3, 6: 1, 9: 1 |
| submit_dispense | 1.41 | 4 | 5 | 1: 1343, 2: 528, 3: 99, 4: 26, 5: 4 |
| record_diagnosis | 1.39 | 4 | 6 | 1: 1351, 2: 536, 3: 92, 4: 17, 5: 3, 6: 1 |
| update_visit | 1.39 | 4 | 5 | 1: 1359, 2: 522, 3: 94, 4: 22, 5: 3 |

### Platform API calls by status class (mock log)

| Platform API | 2xx | 4xx | 5xx | Cut |
|---|---|---|---|---|
| token | 2 | 0 | 0 | 0 |
| fhir | 24795 | 1960 | 4720 | 4068 |
| kfa | 26 | 0 | 4 | 5 |

### Reconciliation after the drain

Run `4ad56ef6-18c4-4d80-bb07-231ce5548af9` completed_with_errors: 2000 cases, 210 clean, 0 divergent, 0 skipped, 1790 unchecked.

## Environment

- Apple M1 Pro, 10 cores, 32 GiB RAM, Darwin 27.2.0 (arm64), Docker 29.7.2, Node v24.22.3
- Docker has 10 CPUs and 7.7 GiB; compose 5.5.0; 2 worker processes, each running WORKER_CONCURRENCY=4 attempts at once
- Container limits: hub 1 CPU / 512 MiB, jaeger 1 CPU / 1024 MiB, mock 1 CPU / 512 MiB, postgres 2 CPU / 1024 MiB, prometheus 0.5 CPU / 512 MiB, redis 0.5 CPU / 256 MiB, worker-1 1 CPU / 512 MiB, worker-2 1 CPU / 512 MiB

## Files

- `manifest.json`: every planned visit and send, written before the first send
- `mock-report.json`: `GET /__mock/report` after the drain
- [`mock-log.ndjson.gz`](https://github.com/fudi-mahfudin/integration-hub/releases/download/bigrun-2026-12-01-5839edc/mock-log.ndjson.gz): the mock's whole submission log, a release asset (`pnpm bigrun:publish` uploads it)
