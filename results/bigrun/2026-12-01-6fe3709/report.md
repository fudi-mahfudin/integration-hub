# Big run 2026-12-01-6fe3709: FAIL

An **official** run: the committed big run, unchanged, from a clean tree.

Run `MX42YRC0`, 2,000 visits and 10,000 events, fault seed 20261125. Started 2026-12-01T02:31:12.971Z, ended 2026-12-01T03:31:13.037Z: deadline.

## Provenance

- Git SHA: [`6fe37098ffc1d49939b224d26545d86f59a1eda1`](https://github.com/fudi-mahfudin/integration-hub/commit/6fe37098ffc1d49939b224d26545d86f59a1eda1)
- `bigrun.commitments.json` SHA-256: `d7678295913f71a49ce2ac1b149a08715fb6d55151540779cf3c01e457bb13c8`
- Its last commit: [`5e3f20e`](https://github.com/fudi-mahfudin/integration-hub/commit/5e3f20e5536fb15e0c6e3b6826ca725c03875039), 2026-11-29T11:11:20+07:00

## Invariants

| Check | Expected | Actual | |
|---|---|---|---|
| every send answered as expected | 10000 | 9811 | **FAIL** |
| every simulator check held | 0 | 944 | **FAIL** |
| the batch drained | completed | deadline | **FAIL** |
| steps claimable, in flight or in retry_wait | 0 | 941 | **FAIL** |
| completed cases | 2000 | 1059 | **FAIL** |
| waiting cases | 0 | 0 | PASS |
| dead-lettered cases | 0 | 0 | PASS |
| abandoned cases | 0 | 0 | PASS |
| completed steps | 10000 | 8682 | **FAIL** |
| visits with their five effects in order at the mock | 2000 | 1152 | **FAIL** |
| mock report: duplicate submissions | 0 | 0 | PASS |
| mock report: out-of-order effects | 0 | 0 | PASS |
| mock report: overlapping requests | 0 | 0 | PASS |

## Unfinished cases (941)

| Visit | Case | Status | Step | Waiting for | Dead-letter reason | Attempts |
|---|---|---|---|---|---|---|
| V-MX42YRC0-00001 | cf9d417e-6c73-497c-b463-11c5f70b6750 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00017 | e87db6af-e1c1-47e9-868b-e4271cecd211 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00018 | 8384d8ed-2d8d-43c7-8fb9-297288859e12 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00028 | e47d861f-8ee6-4c70-8b14-c322feea7614 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00031 | acdbc73d-9378-423c-99f2-c14668945855 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00043 | 24b0c45d-d60b-495d-8460-9899e920333a | active | update_visit | - | - | 2 |
| V-MX42YRC0-00047 | 723e50df-4c44-4897-8791-0afd38e4f423 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00048 | 4d27f4f5-b4ab-4302-92b0-dd5b47349065 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00049 | e152a801-0ac6-4fe0-8872-b62f3343cf3d | active | update_visit | - | - | 0 |
| V-MX42YRC0-00057 | 6ea3e910-01c3-4334-8921-98b65b2a6f3b | active | update_visit | - | - | 3 |
| V-MX42YRC0-00064 | 43fbbbab-0d41-41f5-9cad-152410417709 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00078 | 70354512-33fa-48c5-bc79-bf712163ea1a | active | update_visit | - | - | 0 |
| V-MX42YRC0-00080 | 3726e110-23a6-4ba0-a43c-22c8c130f6c3 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00082 | cc86ab4e-1d7b-4812-8801-3e4aed39f557 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00112 | 7229ae06-9b87-4e4f-af3a-cf98a6b1db11 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00113 | a5c51250-fe45-4e60-aa75-fbecc09b4b1f | active | update_visit | - | - | 0 |
| V-MX42YRC0-00116 | 4cf8c895-888c-4605-b1d8-6432b4b7c96e | active | update_visit | - | - | 1 |
| V-MX42YRC0-00121 | 3177d2f7-6786-4487-ac6e-2ea67ca57306 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00122 | 14d30557-4837-4c57-bbd9-a119f9faa870 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00124 | dee6b01d-bdc5-4e1c-98fa-0795807d2b97 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00126 | 8da3753d-5eb9-47e3-94fd-4a471aab58cf | active | update_visit | - | - | 0 |
| V-MX42YRC0-00133 | 7abff2f2-c89d-48bd-b466-230bd25126d6 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00134 | 1dc5ec3d-09cc-462d-8219-8425cf88c4fe | active | update_visit | - | - | 0 |
| V-MX42YRC0-00135 | 5364984c-3563-4dc4-967c-30d75a5e2fa5 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00138 | 8e09a9de-4b90-4580-bdab-1466244488cb | active | update_visit | - | - | 1 |
| V-MX42YRC0-00141 | afb5ed32-d3fb-423c-ad3f-2b97dec728a1 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00145 | b7b94ec4-9cb9-45e4-b1f3-d65f02a5499e | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00146 | 8b5542d5-1f07-40ca-8d49-b25298ead2eb | active | update_visit | - | - | 2 |
| V-MX42YRC0-00149 | 61735444-54df-4ea2-81d9-d5f1c2c24298 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00150 | 6cb6f607-fde6-4b4a-8f0b-dce382d0e21b | active | update_visit | - | - | 0 |
| V-MX42YRC0-00153 | fe488a02-8da5-4479-935b-9e87bab00636 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00158 | 3596ee77-513d-4b0e-a2be-8566d1688f3c | active | update_visit | - | - | 0 |
| V-MX42YRC0-00160 | 183e6116-72c3-4439-be67-2249bad4ae75 | active | submit_dispense | - | - | 0 |
| V-MX42YRC0-00165 | a310df67-dbb7-49a8-a89a-0ed91fddf9e9 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00166 | 8c639f91-d219-4739-9c4b-6743d6bea2ce | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00171 | 7d31916e-5bc0-477e-bc75-5350d2e4c483 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00177 | 6adc89e9-8007-4f98-af4a-da726410f6bc | active | update_visit | - | - | 1 |
| V-MX42YRC0-00180 | 5f77cf47-9635-42cd-99d5-155ce4217799 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00187 | 5682954e-ff5c-4026-a685-6cfb12a5d547 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00190 | 52835100-75eb-4744-9dc6-8597b4f63d83 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00191 | c185efe0-6582-48b8-b198-b491313a1396 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00192 | a08068dc-2111-4ff1-9a69-c6cbd87df50e | active | submit_dispense | - | - | 3 |
| V-MX42YRC0-00193 | a3640c2b-5264-462a-a97d-a6aad9cc6028 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00194 | 061fd81a-ced0-4769-887a-4b8b43f60807 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00195 | a31c0fd1-20f2-409f-b006-3fbbb065efbf | active | update_visit | - | - | 0 |
| V-MX42YRC0-00197 | 173edb65-0183-4a8b-a803-fbc0f91e4de5 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00198 | 83eb319b-fc32-4dd4-815e-ab9ab1121b74 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00199 | afeecfa9-380c-437c-9603-96078e8e14ac | active | update_visit | - | - | 1 |
| V-MX42YRC0-00200 | 3eb48cba-9445-4246-bf00-6610b25c7797 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00203 | 4bff541c-ddb6-49de-9eb2-5f15e73b338b | active | update_visit | - | - | 0 |
| V-MX42YRC0-00209 | fbe52fa1-2480-40c3-b40e-3efbe4472572 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00210 | 5db28c48-ec28-4fa0-856c-6600a6b48758 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00211 | 5fdd23a7-3ef5-46a2-80f0-c5d3a843a449 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00213 | 73a547de-d3db-4ffa-bf49-d555a7486521 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00216 | 00d6288d-444a-48b6-bbf3-59868c773558 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00224 | 02342f8a-0dff-4ee6-b9f7-96b1b7f57e67 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00226 | 12f9f282-819b-42d2-bea0-76d59069fd5b | active | update_visit | - | - | 1 |
| V-MX42YRC0-00228 | ed9170a9-ee4a-4aa6-994e-faa627188165 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00230 | a88a2adc-eab7-43ae-8bb0-6cef55df844b | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00235 | 4dfe7cf8-ef4c-4c29-92d7-98c6a31209dc | active | update_visit | - | - | 2 |
| V-MX42YRC0-00236 | 02e0651b-042d-4250-8b0f-364cc2bc87f3 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00240 | 89ceb77f-3c7f-4397-942a-17ff43921dcc | active | update_visit | - | - | 1 |
| V-MX42YRC0-00241 | a057ba77-d124-4435-8b63-c7cc7386b074 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00245 | f1f89cdf-4a21-41c5-8bad-7c2b4e0a680f | active | update_visit | - | - | 1 |
| V-MX42YRC0-00249 | fd8b06db-9c04-43f3-b5d3-91608e0338d4 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00255 | 413810dc-5496-4a5f-970d-9970a5ec3288 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00257 | a4817986-a458-4e47-ac96-4389d97a4a32 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00258 | 8a297e44-4a39-4593-a2b9-86256aabb058 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00259 | 6b030575-b549-4b2b-a556-e5428aa5db8e | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00261 | 783e885a-09a5-4de0-a6fc-dec4f8512be5 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00263 | 45c13955-d267-4789-bfbe-b3e11991a038 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00265 | 03c690ff-2952-424c-b549-899ee009362d | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00270 | 984702b4-ba8f-43b6-ab4d-ecbc3a58b7f8 | active | submit_dispense | - | - | 2 |
| V-MX42YRC0-00272 | 98c6e380-1352-48aa-b3d8-4ff44d3ba6b7 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00277 | dfd119de-eda8-4149-b9bf-67a16885cb96 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00281 | bcd3d8ec-e11f-441a-8fc8-6efd1cba8578 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00283 | 1cd638a2-2e04-4d31-a243-43eedbbb61fd | active | update_visit | - | - | 1 |
| V-MX42YRC0-00286 | e512e158-647d-4df4-8830-80309ec1f0cd | active | update_visit | - | - | 0 |
| V-MX42YRC0-00290 | 15aea11a-61e9-4c74-9d46-246854eac45b | active | update_visit | - | - | 0 |
| V-MX42YRC0-00291 | f7ec1dc6-496b-4963-85cd-01776ff96d55 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00292 | 3c682b55-af30-4c0c-b214-ea9f58f627a2 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00293 | de8aa5b2-33ea-4a64-9a08-c138e446bfaa | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00294 | a24d2df4-3c8a-41fa-a27c-e7e7f77b1d74 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00306 | 799a9409-0309-4e9f-a764-806ceed7fc7e | active | update_visit | - | - | 2 |
| V-MX42YRC0-00320 | 40de0221-26bd-40c4-bda6-b44d01ea6aa8 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00321 | 76ab1ad7-f059-4240-86d3-cb34df4a4e0c | active | update_visit | - | - | 0 |
| V-MX42YRC0-00325 | 8137e7ee-1f76-4b6a-a435-db376ee39a36 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00330 | 05b64723-a3e9-472d-9e56-77a6f1be37fc | active | update_visit | - | - | 0 |
| V-MX42YRC0-00332 | d45cb549-ee76-421a-9b2b-67b64284132b | active | update_visit | - | - | 0 |
| V-MX42YRC0-00335 | 8af09783-0a28-45be-8fbf-8018789f1444 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00337 | 2295e977-6ee4-4daf-9e3a-f99811c267d2 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00340 | f04445b1-3f2e-46ea-9538-740baf89f756 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00344 | 90a77db5-2bc2-4881-995a-2a9877073269 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00346 | 6f2958ad-fdb1-47b6-9fec-f05a7d579121 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00348 | 7abd1588-6831-4194-bee6-d70be831a8f4 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00349 | 31293dd9-57a2-43fd-99b9-1174c65a65d8 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00352 | 19fd39e9-7eba-403e-b183-12605ec22f57 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00353 | 109c0a8b-4efa-45a2-a540-bd449cb555aa | active | update_visit | - | - | 0 |
| V-MX42YRC0-00357 | f29215d7-1fc4-4c84-a474-b70f9323ad65 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00358 | 3a535c31-71a8-4b50-b234-76dd589304e0 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00366 | 8a9d5b3b-95d7-4f08-be1e-e6d88bd1e6d7 | active | submit_dispense | - | - | 0 |
| V-MX42YRC0-00367 | 3ad9249d-987a-46db-bae7-a42eedd5e524 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00368 | 535565d9-b52f-4a9e-8f61-7b6ef3768d54 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00373 | a52222a7-9d07-4880-be22-29a88d59e518 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00377 | 1811f5e1-27b2-47be-ba34-57a787153dd0 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00381 | 961341ce-11b7-4b06-9fa2-87b835614962 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00382 | 15117c21-2878-4b8f-8dca-f119a2a6de39 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00383 | 7068ed58-9f97-4782-9ed3-e7d7038a0980 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00388 | f154c7ef-5da0-46eb-9143-19b84692571c | active | update_visit | - | - | 1 |
| V-MX42YRC0-00391 | b5119d89-4994-400f-a8a1-2ae3d8a505e2 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00393 | 0d936310-567b-4ec0-8245-6ae76add84e4 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00397 | 5aea61c4-20cb-4802-b238-ff6bc6ad9f0e | active | update_visit | - | - | 1 |
| V-MX42YRC0-00398 | eb5ae276-c307-43a2-9caf-ee401d38f602 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00400 | ea71b447-eb86-463a-9c02-53c33ff59a02 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00402 | 61b803ad-f267-417d-bec7-da390bfd4513 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00404 | 7680fb50-c5f5-4181-930c-09962f00aecb | active | update_visit | - | - | 1 |
| V-MX42YRC0-00407 | 4c78a7cc-4a19-49a1-af3b-e801daa4e9f8 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00410 | 75e6b4f8-c120-4742-a90d-84e3dd81402f | active | update_visit | - | - | 1 |
| V-MX42YRC0-00414 | 344a8857-5909-4590-8010-088c2bda90d4 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00423 | 8b308fbd-a256-4385-9245-a8df40ee1bd2 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00424 | 1d65d60f-1b45-4edd-9c1e-b41571dc1627 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00427 | c214e4fa-a897-40c2-973a-5960914f0597 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00429 | c40ad5dd-f369-49dd-b49a-6abd6ad9c017 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00431 | 81e0e09d-9ecb-4f6c-8850-0f40987724b8 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00433 | be9c4864-32f9-415e-9416-beea65dda76e | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00435 | 4d7a2de2-d236-4736-9348-cdde5e3d5c27 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00436 | 5f841859-40a2-4438-8355-9cd4d5838efe | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00438 | aaf7b79b-5640-45b0-b4e5-bfb7390a05b8 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00440 | 00f7be43-0dfc-4403-b0cc-d5e948acb8d5 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00446 | f79fda4c-ed20-4bf0-9bb7-62b3a5a04683 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00447 | 9c69e4e5-027c-448c-8b7b-a8ebadfe23cb | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00449 | 7af512d3-b809-4793-a849-1fd1512bfbc3 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00456 | 760e8db1-99c9-40d7-9dc7-5eb07588e2c0 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00460 | 3b41c732-f633-42a2-bdc3-28256ed6780f | active | update_visit | - | - | 0 |
| V-MX42YRC0-00462 | 3effbaf2-95b7-40b5-bf8d-8124873bbd52 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00463 | 29985612-d2cc-4cff-aaef-eeb49c21c97d | active | update_visit | - | - | 0 |
| V-MX42YRC0-00467 | 190a04ab-b2cc-4ffb-b311-3c152feb8512 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00468 | 91ee8e7c-c6b3-4a6d-9656-19bf3acf85b4 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00469 | 8b3829e2-8675-4041-8af6-8ac5209f6976 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00471 | 5d762084-f751-47ab-ad79-8fab6562dbba | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00482 | 616437e6-0d23-4ec2-b741-989fd12257d6 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00485 | e4dfd9da-856e-4362-825f-db6f1501dd9a | active | update_visit | - | - | 0 |
| V-MX42YRC0-00487 | b8480b2b-6b77-4eea-9e56-3c32d171000d | active | update_visit | - | - | 0 |
| V-MX42YRC0-00493 | f7a35831-36d0-42df-9223-f260cf4c1082 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00496 | 9d0a1444-6624-476f-b7de-f705b34da9a0 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00499 | a33bbf0f-9e6a-4ad2-9d99-4578c5abdfaf | active | update_visit | - | - | 1 |
| V-MX42YRC0-00500 | adb58e0e-6a75-4061-8444-d1c41e0d1d82 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00502 | f4a380c7-9890-48cc-bf72-c79a3e1ba1ab | active | update_visit | - | - | 1 |
| V-MX42YRC0-00504 | aed4381b-fead-409b-9a89-ff94a6dacd4d | active | update_visit | - | - | 1 |
| V-MX42YRC0-00505 | 78360eb3-ff31-4584-ad55-50c67e0bc682 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00506 | f42a26fe-125f-4634-a37c-013a03382a91 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00509 | a859074f-2127-4c52-aabc-a2505eb2bcd9 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00511 | f806ba33-393f-4728-9ced-4d1e690b23cf | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00512 | ecd59844-88cd-4acc-802e-e03fd865cb6b | active | update_visit | - | - | 1 |
| V-MX42YRC0-00513 | 85875fdf-11a5-47ab-b0d5-812f91a0b987 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00516 | d9b44dc2-e72a-41d5-b73c-46535a2ddff4 | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00517 | 49b8b312-ac37-4cc6-bb67-acedf99525eb | active | update_visit | - | - | 0 |
| V-MX42YRC0-00519 | 8370f5f0-6391-472f-87df-bbba12946e61 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00520 | ce7aa04a-5ba2-403b-bd68-ed2ad5cccda4 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00522 | b9770bbb-e615-49e0-8e53-dac0328a2ed0 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00524 | 5c387615-f893-448b-a707-3b54f4136f7f | active | record_diagnosis | - | - | 2 |
| V-MX42YRC0-00527 | 3c976314-f790-4ab0-b4f8-40dee6ca1b7f | active | update_visit | - | - | 0 |
| V-MX42YRC0-00531 | 6326b33e-26df-40d8-8566-1a9eafa04855 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00547 | 38a947f6-e840-4abd-baa7-3e0209d06e4d | active | update_visit | - | - | 2 |
| V-MX42YRC0-00548 | 268e8e57-9662-4e93-b575-b854fac4d3ec | active | update_visit | - | - | 1 |
| V-MX42YRC0-00549 | c41b5326-0f96-4adc-97b3-4b72cf2266dd | active | update_visit | - | - | 0 |
| V-MX42YRC0-00551 | d638fbd8-a8af-45da-a88c-92c1237436bd | active | submit_dispense | - | - | 4 |
| V-MX42YRC0-00553 | 2dc952ff-c7aa-4b74-8694-1a082d89fddd | active | submit_dispense | - | - | 0 |
| V-MX42YRC0-00554 | 628fca38-081e-41d9-85cd-8c0207e1732b | active | update_visit | - | - | 0 |
| V-MX42YRC0-00555 | c6e46064-3046-4d41-8bb4-24ff76c0dc0f | active | update_visit | - | - | 1 |
| V-MX42YRC0-00567 | 5abe0b66-4164-47b0-8ad2-63ed9d9dff13 | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00569 | da6b77e5-9c9e-4b6e-a431-83e56925aab9 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00587 | 4a823448-590a-419a-a63e-ae9b61670b0d | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00591 | 54601d89-76e5-4dc2-9722-12de1f52bffc | active | update_visit | - | - | 0 |
| V-MX42YRC0-00594 | cc58d17b-b74a-4e32-bb62-ad0673903763 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00595 | 5d03e0a3-f8d4-4141-9233-06c8fe10485f | active | update_visit | - | - | 1 |
| V-MX42YRC0-00598 | bd6ac0d2-fdd5-4775-ad66-cc9f90caa795 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00599 | 06bc802c-644c-48b6-8642-e794eb663b3a | active | update_visit | - | - | 2 |
| V-MX42YRC0-00601 | a6632acc-6e0c-4ad5-9bc4-7bc255c8937f | active | update_visit | - | - | 0 |
| V-MX42YRC0-00604 | 99514b99-2548-497b-b5ea-0f12d6875ef6 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00608 | 924e5b51-c2fc-4220-9b00-ecaee1e0e18e | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00610 | f71e22e8-49e4-47e8-9f72-89dd36ece471 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00613 | fe790960-f959-4280-bea8-27c06657e905 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00620 | ab3d2e67-2516-420e-9f9d-6a522422b428 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00622 | 0312f253-e5c1-4e09-b643-aeded9e35adc | active | record_diagnosis | - | - | 0 |
| V-MX42YRC0-00625 | fd51e856-3dfc-4285-a23d-6bb2a4fa04a6 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00630 | e128b7bc-b5d9-49e4-91ff-b6591370f574 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00634 | e387a286-8c11-401e-9d70-ae00a2dc4c92 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00637 | d13cf9a2-0cae-479d-a223-407bf36d4856 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00638 | 203dc03a-91be-4db2-a131-4f0153073f37 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00639 | 58f70c93-f2d7-4935-bf15-4dcd8fa68157 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00642 | ceedbf1f-584b-4d15-8dc8-9e662cf0c22a | active | update_visit | - | - | 1 |
| V-MX42YRC0-00646 | dcd97000-00c1-406e-9d63-218a8f3c9686 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00650 | 9130e446-28a2-48aa-bfa6-a90adead4a6f | active | update_visit | - | - | 0 |
| V-MX42YRC0-00651 | 45a064bd-77d9-4806-b999-376a268b1820 | active | update_visit | - | - | 2 |
| V-MX42YRC0-00656 | 94a1b1f2-7c22-42bf-9602-d7dffd052198 | active | record_diagnosis | - | - | 3 |
| V-MX42YRC0-00661 | 0e33b216-4be6-49e1-b275-2dcf58afd934 | active | update_visit | - | - | 0 |
| V-MX42YRC0-00662 | 35de05e4-ba10-4b73-8355-8cc7eeb26b93 | active | update_visit | - | - | 1 |
| V-MX42YRC0-00676 | 24a5e76b-6287-4728-bd61-1bca0a92bfa7 | active | record_diagnosis | - | - | 1 |
| V-MX42YRC0-00679 | 08ff0341-b8b7-4b4d-9475-5a3ac5243fda | active | update_visit | - | - | 0 |

…and 741 more in report.json.

## Visits whose effects at the mock were wrong (848)

- V-MX42YRC0-00017: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00018: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00028: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00031: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00043: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00047: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00049: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00057: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00064: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00078: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00080: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00082: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00112: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00113: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00116: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00121: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00122: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00124: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00126: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00133: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00134: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00135: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00141: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00145: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00150: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00158: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00160: Encounter created → MedicationRequest created
- V-MX42YRC0-00165: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00166: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00171: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00180: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00187: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00190: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00191: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00192: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00193: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00194: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00195: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00197: Encounter created → MedicationRequest created → MedicationDispense created
- V-MX42YRC0-00199: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00200: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00203: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00209: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00210: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00211: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00213: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00216: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00224: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00226: Encounter created → MedicationRequest created → MedicationDispense created → Condition created
- V-MX42YRC0-00228: Encounter created → MedicationRequest created → MedicationDispense created → Condition created

## Simulator checks that failed

- the hard deadline of 3600000ms after the first send passed
- V-MX42YRC0-00001: case cf9d417e-6c73-497c-b463-11c5f70b6750 is active at update_visit, not completed
- V-MX42YRC0-00017: case e87db6af-e1c1-47e9-868b-e4271cecd211 is active at update_visit, not completed
- V-MX42YRC0-00018: case 8384d8ed-2d8d-43c7-8fb9-297288859e12 is active at update_visit, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00028: case e47d861f-8ee6-4c70-8b14-c322feea7614 is active at update_visit, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00031: case acdbc73d-9378-423c-99f2-c14668945855 is active at update_visit, not completed
- V-MX42YRC0-00043: case 24b0c45d-d60b-495d-8460-9899e920333a is active at update_visit, not completed
- V-MX42YRC0-00047: case 723e50df-4c44-4897-8791-0afd38e4f423 is active at update_visit, not completed
- V-MX42YRC0-00048: case 4d27f4f5-b4ab-4302-92b0-dd5b47349065 is active at update_visit, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00049: case e152a801-0ac6-4fe0-8872-b62f3343cf3d is active at update_visit, not completed
- V-MX42YRC0-00057: case 6ea3e910-01c3-4334-8921-98b65b2a6f3b is active at update_visit, not completed
- V-MX42YRC0-00064: case 43fbbbab-0d41-41f5-9cad-152410417709 is active at record_diagnosis, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00078: case 70354512-33fa-48c5-bc79-bf712163ea1a is active at update_visit, not completed
- V-MX42YRC0-00080: case 3726e110-23a6-4ba0-a43c-22c8c130f6c3 is active at update_visit, not completed, so its 2 late duplicates were not sent
- V-MX42YRC0-00082: case cc86ab4e-1d7b-4812-8801-3e4aed39f557 is active at update_visit, not completed
- V-MX42YRC0-00112: case 7229ae06-9b87-4e4f-af3a-cf98a6b1db11 is active at update_visit, not completed
- V-MX42YRC0-00113: case a5c51250-fe45-4e60-aa75-fbecc09b4b1f is active at update_visit, not completed
- V-MX42YRC0-00116: case 4cf8c895-888c-4605-b1d8-6432b4b7c96e is active at update_visit, not completed
- V-MX42YRC0-00121: case 3177d2f7-6786-4487-ac6e-2ea67ca57306 is active at record_diagnosis, not completed
- V-MX42YRC0-00122: case 14d30557-4837-4c57-bbd9-a119f9faa870 is active at record_diagnosis, not completed
- V-MX42YRC0-00124: case dee6b01d-bdc5-4e1c-98fa-0795807d2b97 is active at update_visit, not completed
- V-MX42YRC0-00126: case 8da3753d-5eb9-47e3-94fd-4a471aab58cf is active at update_visit, not completed
- V-MX42YRC0-00133: case 7abff2f2-c89d-48bd-b466-230bd25126d6 is active at update_visit, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00134: case 1dc5ec3d-09cc-462d-8219-8425cf88c4fe is active at update_visit, not completed
- V-MX42YRC0-00135: case 5364984c-3563-4dc4-967c-30d75a5e2fa5 is active at update_visit, not completed
- V-MX42YRC0-00138: case 8e09a9de-4b90-4580-bdab-1466244488cb is active at update_visit, not completed
- V-MX42YRC0-00141: case afb5ed32-d3fb-423c-ad3f-2b97dec728a1 is active at update_visit, not completed
- V-MX42YRC0-00145: case b7b94ec4-9cb9-45e4-b1f3-d65f02a5499e is active at record_diagnosis, not completed
- V-MX42YRC0-00146: case 8b5542d5-1f07-40ca-8d49-b25298ead2eb is active at update_visit, not completed
- V-MX42YRC0-00149: case 61735444-54df-4ea2-81d9-d5f1c2c24298 is active at update_visit, not completed
- V-MX42YRC0-00150: case 6cb6f607-fde6-4b4a-8f0b-dce382d0e21b is active at update_visit, not completed
- V-MX42YRC0-00153: case fe488a02-8da5-4479-935b-9e87bab00636 is active at update_visit, not completed
- V-MX42YRC0-00158: case 3596ee77-513d-4b0e-a2be-8566d1688f3c is active at update_visit, not completed
- V-MX42YRC0-00160: case 183e6116-72c3-4439-be67-2249bad4ae75 is active at submit_dispense, not completed
- V-MX42YRC0-00165: case a310df67-dbb7-49a8-a89a-0ed91fddf9e9 is active at update_visit, not completed
- V-MX42YRC0-00166: case 8c639f91-d219-4739-9c4b-6743d6bea2ce is active at record_diagnosis, not completed
- V-MX42YRC0-00171: case 7d31916e-5bc0-477e-bc75-5350d2e4c483 is active at update_visit, not completed
- V-MX42YRC0-00177: case 6adc89e9-8007-4f98-af4a-da726410f6bc is active at update_visit, not completed
- V-MX42YRC0-00180: case 5f77cf47-9635-42cd-99d5-155ce4217799 is active at record_diagnosis, not completed
- V-MX42YRC0-00187: case 5682954e-ff5c-4026-a685-6cfb12a5d547 is active at update_visit, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00190: case 52835100-75eb-4744-9dc6-8597b4f63d83 is active at record_diagnosis, not completed
- V-MX42YRC0-00191: case c185efe0-6582-48b8-b198-b491313a1396 is active at update_visit, not completed
- V-MX42YRC0-00192: case a08068dc-2111-4ff1-9a69-c6cbd87df50e is active at submit_dispense, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00193: case a3640c2b-5264-462a-a97d-a6aad9cc6028 is active at record_diagnosis, not completed
- V-MX42YRC0-00194: case 061fd81a-ced0-4769-887a-4b8b43f60807 is active at update_visit, not completed
- V-MX42YRC0-00195: case a31c0fd1-20f2-409f-b006-3fbbb065efbf is active at update_visit, not completed
- V-MX42YRC0-00197: case 173edb65-0183-4a8b-a803-fbc0f91e4de5 is active at record_diagnosis, not completed
- V-MX42YRC0-00198: case 83eb319b-fc32-4dd4-815e-ab9ab1121b74 is active at update_visit, not completed, so its 1 late duplicates were not sent
- V-MX42YRC0-00199: case afeecfa9-380c-437c-9603-96078e8e14ac is active at update_visit, not completed
- V-MX42YRC0-00200: case 3eb48cba-9445-4246-bf00-6610b25c7797 is active at update_visit, not completed

## Measurements

Information only: none of these is a pass criterion.

| Measurement | Value |
|---|---|
| Accepted events/s (simulator) | 57.2 |
| Completed steps/s (case API; Prometheus) | 2.41; 2.41 |
| Ingest latency p50 / p95 / p99, client (9811 requests) | 6 / 9 / 15 ms |
| Ingest latency p50 / p95 / p99, server (Prometheus, bucketed) | 3 / 9 / 10 ms |
| End-to-end per case p50 / p95 / p99 / max | 3174.7 / 3517.0 / 3541.0 / 3579.3 s |
| Outbox lag max / p95 | 824.6 / 764.4 s |
| Rate limiter wait p95 | 18 ms |
| Circuit breaker opens | fhir 25 |
| Durations: send / drain / total | 168 / 3432 / 3600 s |

### Realized faults (mock log)

| Group | Calls | Faulted | Rate | By kind |
|---|---|---|---|---|
| reads | 21010 | 6325 | 30.1% | connection_reset 1263, http_503 1270, timeout 1249, http_429 1235, http_500 1308 |
| writes | 10478 | 3115 | 29.7% | timeout_after_apply 757, http_429 412, connection_reset 227, http_500_after_apply 744, http_500 411, http_503 378, timeout 186 |

### Attempts per step (case API)

| Step | Mean | p99 | Max | Histogram (attempts: cases) |
|---|---|---|---|---|
| create_visit | 1.45 | 4 | 6 | 1: 1310, 2: 521, 3: 130, 4: 35, 5: 3, 6: 1 |
| submit_prescription | 1.38 | 3 | 6 | 1: 1368, 2: 521, 3: 92, 4: 17, 5: 1, 6: 1 |
| submit_dispense | 1.37 | 3 | 4 | 1: 1379, 2: 481, 3: 106, 4: 14 |
| record_diagnosis | 1.29 | 3 | 4 | 1: 1338, 2: 416, 3: 51, 4: 3 |
| update_visit | 1.19 | 3 | 3 | 1: 1053, 2: 203, 3: 18 |

### Platform API calls by status class (mock log)

| Platform API | 2xx | 4xx | 5xx | Cut |
|---|---|---|---|---|
| token | 4 | 0 | 0 | 0 |
| fhir | 22022 | 1647 | 4107 | 3677 |
| kfa | 26 | 0 | 4 | 5 |

### Reconciliation after the drain

Run `0622849f-a19d-41cb-8231-f4d6cc7b08db` completed_with_errors: 1064 cases, 0 clean, 0 divergent, 0 skipped, 1064 unchecked.

## Environment

- Apple M1 Pro, 10 cores, 32 GiB RAM, Darwin 27.2.0 (arm64), Docker 29.7.2, Node v24.22.3
- Docker has 10 CPUs and 7.7 GiB; compose 5.5.0; 2 worker processes
- Container limits: hub 1 CPU / 512 MiB, jaeger 1 CPU / 1024 MiB, mock 1 CPU / 512 MiB, postgres 2 CPU / 1024 MiB, prometheus 0.5 CPU / 512 MiB, redis 0.5 CPU / 256 MiB, worker-1 1 CPU / 512 MiB, worker-2 1 CPU / 512 MiB

## Files

- `manifest.json`: every planned visit and send, written before the first send
- `mock-report.json`: `GET /__mock/report` after the drain
- [`mock-log.ndjson.gz`](https://github.com/fudi-mahfudin/integration-hub/releases/download/bigrun-2026-12-01-6fe3709/mock-log.ndjson.gz): the mock's whole submission log, a release asset (`pnpm bigrun:publish` uploads it)
