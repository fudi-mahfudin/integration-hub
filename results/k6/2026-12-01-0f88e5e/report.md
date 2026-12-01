# Load test 2026-12-01-0f88e5e: PASS

An **official** load test: the committed one, unchanged, from a clean tree.

k6 v2.4.0 (commit/dd9395906d, go1.27.3, linux/arm64): `constant-arrival-rate` at 200 events/s: a 30s warm-up, then the measured phase of 300s, against the hub service with the mock SATUSEHAT and no faults. Run `MX470M9M`, started 2026-12-01T04:24:38.074Z, ended 2026-12-01T04:30:10.088Z.

## Provenance

- Git SHA: [`0f88e5e44df52a016f2ca261d4933ca00ca7c0c8`](https://github.com/fudi-mahfudin/integration-hub/commit/0f88e5e44df52a016f2ca261d4933ca00ca7c0c8)
- `bigrun.commitments.json` SHA-256: `d7678295913f71a49ce2ac1b149a08715fb6d55151540779cf3c01e457bb13c8`
- Its last commit: [`5e3f20e`](https://github.com/fudi-mahfudin/integration-hub/commit/5e3f20e5536fb15e0c6e3b6826ca725c03875039), 2026-11-29T11:11:20+07:00

## Checks

| Check | Expected | Actual | |
|---|---|---|---|
| Ingest p95, measured phase | < 200 ms | 4.7 ms | PASS |
| Ingest p99, measured phase | < 500 ms | 9.5 ms | PASS |
| Non-2xx rate, measured phase | < 0.1% | 0.000% (0 of 60,001) | PASS |
| Requests sent, measured phase | ≥ 60,000 (200/s for 300s) | 60,001 | PASS |
| k6 ended normally | exit code 0, or 99 for a crossed threshold | 0 | PASS |

## Measurements

Information only, beside the checks above.

| Measurement | Value |
|---|---|
| Requests, measured phase | 60,001 (200.0/s) |
| Ingest latency min / median / avg / p90 / p95 / p99 / max, client | 0.8 / 2.8 / 3.0 / 4.0 / 4.7 / 9.5 / 88.4 ms |
| Non-2xx, measured phase | 0 (0.000%) |
| Replayed answers (`Idempotent-Replayed: true`), both phases | 13,198 |
| Dropped arrivals, both phases | 0 |
| VUs allocated at most, both phases / pre-allocated / allowed, each phase | 400 / 200 / 1000 |
| k6 run time | 330.0 s |

## Event file

Planned by the source simulator from the world dataset with seed 20261125 and the big run's event mix: 13,201 visits, 66,005 requests, 13,201 of them duplicates (20.0%; 20.2% of the measured phase's share of the file). SHA-256 `dfc74afbd7a1f62fd7761c383bb519279d066973d80e69d5062db7a32fe26fb9`. `events.ndjson` stays beside this report and is not committed.

## Environment

- Apple M1 Pro, 10 cores, 32 GiB RAM, Darwin 27.2.0 (arm64), Docker 29.7.2, Node v24.22.3
- Docker has 10 CPUs and 7.7 GiB; compose 5.5.0; 2 worker processes, each running WORKER_CONCURRENCY=4 attempts at once; k6 runs in Docker beside the stack, without limits
- Container limits: hub 1 CPU / 512 MiB, jaeger 1 CPU / 1024 MiB, mock 1 CPU / 512 MiB, postgres 2 CPU / 1024 MiB, prometheus 0.5 CPU / 512 MiB, redis 0.5 CPU / 256 MiB, worker-1 1 CPU / 512 MiB, worker-2 1 CPU / 512 MiB

## Files

- `k6-config.json`: the options and target k6 ran with
- `k6-summary.json`: k6's whole end-of-test summary
