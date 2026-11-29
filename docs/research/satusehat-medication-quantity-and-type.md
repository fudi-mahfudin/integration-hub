# SATUSEHAT Medication type extension and quantity units

Research for issue #84. It follows on from `satusehat-pharmacy-rules.md` (issue #2), which already lists the pharmacy sources and the mandatory-field union. Every source below was read on **2026-11-29**. All of them are official SATUSEHAT / Kemenkes or HL7 material. The page text is in Indonesian, and short quotes are kept verbatim where the wording matters.

The trigger was the sandbox's 400 response in `.recordings/contract/20261129041526/12-medication-request-create.sandbox.json`:

- `Element not found: MedicationRequest.contained.resourceType:Medication.extension (RuleNumber: 10031)`
- `Invalid coding system: http://terminology.kemkes.go.id/CodeSystem/medication-form (RuleNumber: 10348)` on `dispenseRequest.quantity.system`
- The same error under rule 10349 on `dosageInstruction[0].doseAndRate[0].doseQuantity.system`

The sandbox did **not** complain about `Medication.form`, which carries the same `medication-form` system.

## Sources

| Tag | Source | Version / date |
|---|---|---|
| **[R-MED]** | Medication resource page: https://satusehat.kemkes.go.id/platform/docs/id/fhir/resources/medication/ | No page version. Portal v7.23 |
| **[R-MR]** | MedicationRequest resource page: https://satusehat.kemkes.go.id/platform/docs/id/fhir/resources/medication-request/ | No page version. Portal v7.23 |
| **[R-MD]** | MedicationDispense resource page: https://satusehat.kemkes.go.id/platform/docs/id/fhir/resources/medication-dispense/ | No page version. Portal v7.23 |
| **[FARM]** | Pharmacy guide: https://satusehat.kemkes.go.id/platform/docs/id/interoperability/kefarmasian/ | v1.3, 28 Nov 2024 |
| **[RJ]** | Outpatient guide: https://satusehat.kemkes.go.id/platform/docs/id/interoperability/rme-rawat-jalan/ | v7.0, 10 Jan 2026 |
| **[LT-F]** | Pharmacy terminology appendix: https://satusehat.kemkes.go.id/platform/docs/id/terminology/lampiran-terminologi/farmasi/ | No page version. Portal v7.23 |
| **[ST]** | "Dokumen Lampiran Standar Terminologi SATUSEHAT", the PDF linked from https://satusehat.kemkes.go.id/platform/docs/id/terminology/standar-terminologi/ (Google Drive file `1r_fHBmTYkqbaE3_g20RMcVztWHSsRHgP`) | **v12.0, 31 Oct 2026** (page footer). File title "Okt26 … V12.0" |
| **[KAMUS]** | Kamus Rule Number Validasi, Google Sheet `1vnYFL2Ho1lICEgWmE2HFwkbEgiRvw1uaYBBW8NvwzjI`, exported as CSV | One version per row (cited below) |
| **[PM]** | Postman "SATUSEHAT PUBLIC", collection "04. Pelayanan - Farmasi" (uid `30206597-02e14acc-ff32-40c6-9c21-8a17a4f15e35`). Fetched as JSON from `https://www.postman.com/collections/<uid>`. 63 requests | `updatedAt` 2025-02-12 |
| **[KFA]** | KFA REST API: https://satusehat.kemkes.go.id/platform/docs/id/master-data/kfa/rest-api-kfa/ | Portal v7.23 |
| **[REC]** | Our recorded sandbox KFA response, `.recordings/contract/*/02-kfa-product.sandbox.json` (product 93021992) | 2026-11-28/29 |
| **[HL7]** | `http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm` (https://terminology.hl7.org/CodeSystem-v3-orderableDrugForm.json) | CodeSystem version 4.0.0, status active |

---

## 1. The contained Medication's type extension

**Shape.** This is a top-level `Medication.extension[]` on the contained Medication, a sibling of `code` and `form`. It is not nested anywhere else.

- **URL:** `https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType`
- **valueCodeableConcept.coding:** system `http://terminology.kemkes.go.id/CodeSystem/medication-type`, code `NC`, display `Non-compound`

Where this comes from:

- [R-MED], [FARM] and [RJ] all star the element as mandatory: `*Medication.extension:medicationType`. [R-MED] describes it as storing *"apakah obat … merupakan obat non-racikan, obat racikan dengan instruksi berikan dalam dosis demikian/ d.t.d, atau obat racikan non-d.t.d"* ("whether the drug is non-compounded, compounded d.t.d, or compounded non-d.t.d").
- [ST] §7.7 lists the codes, all under system `http://terminology.kemkes.go.id/CodeSystem/medication-type`:

  | Code | Display | Meaning |
  |---|---|---|
  | `NC` | `Non-compound` | *"Obat non-racikan"* (non-compounded) |
  | `SD` | `Gives of such doses` | d.t.d. compounded |
  | `EP` | Divide into equal parts | non-d.t.d. compounded |

  [LT-F] gives the same three codes.
- [KAMUS] **10031** (v1.0, 14 Mar 2024) checks the path `Medication.extension.valueCodableConcept.coding` against `http://terminology.kemkes.go.id/CodeSystem/medication-type`.
- [PM] has 29 contained Medications, and every one of them carries this extension at the top level. That is 22 × `NC`, 5 × `SD` and 2 × `EP`, all with the `http://` system shown above. Every one also carries `"meta": {"profile": ["https://fhir.kemkes.go.id/r4/StructureDefinition/Medication"]}`.

**Conflict: http or https.** The example JSON on [R-MED] writes the coding system as **`https://`**`terminology.kemkes.go.id/CodeSystem/medication-type`. [ST], [KAMUS] 10031 and all of [PM] use **`http://`**. Use `http://`. This matches the existing `medication-form` and `sys-ids` systems.

**Not required by any rule:** `meta.profile`. It appears in every [PM] example, but no [KAMUS] rule or guide asks for it, and the sandbox did not report it missing. Adding it costs nothing.

## 2. Quantity coding system: v3-orderableDrugForm (TAB / CAP)

The sandbox's suspicion holds. All three quantities take **`http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm`** for solid oral forms.

| Element | Resource page example (verbatim) | [KAMUS] | [ST] |
|---|---|---|---|
| `MedicationRequest.dispenseRequest.quantity` | [R-MR]: `{"value": 120, "unit": "TAB", "system": "http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm", "code": "TAB"}` | **10348** (v1.0): three rows, one each for `snomed.info/sct`, `v3-orderableDrugForm` and `unitsofmeasure.org` | §8.20: see §7.6, otherwise the §8.20 appendix list |
| `MedicationRequest.dosageInstruction[].doseAndRate[].doseQuantity` | [R-MR]: `{"value": 4, "unit": "TAB", "system": "http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm", "code": "TAB"}` | **10349** (v1.0): *"v3-orderableDrugForm dan http://unitsofmeasure.org"* | §8.15: see §7.6 |
| `MedicationDispense.quantity` | [R-MD]: `{"system": "http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm", "code": "TAB", "value": 120}` (no `unit`) | **10050** (v1.0): `MedicationDispense.quantity.code` uses `v3-orderableDrugForm` | §9.4: the orderableDrugForm and SNOMED CT list, otherwise §8.20 |
| `MedicationDispense.dosageInstruction[].doseAndRate[].doseQuantity` | [R-MD]: `{"value": 4, "unit": "TAB", "system": "…v3-orderableDrugForm", "code": "TAB"}` | **10357**: v3-orderableDrugForm (v1.0), plus a SNOMED CT row (v2.0, 10 Dec 2025) | §9.13 |

The official [PM] examples use these shapes verbatim:

- **Tablet:** `"quantity": {"value": 10, "unit": "TAB", "system": "http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm", "code": "TAB"}`. This shape appears in all 4 non-compound prescriptions and 11 dispenses. `doseQuantity` uses the same shape with `"value": 1`.
- **Capsule:** `"quantity": {"value": 10, "unit": "CAP", "system": "http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm", "code": "CAP"}` (compounded examples), and `"doseQuantity": {"value": 1, "unit": "CAP", …, "code": "CAP"}`.
- **Eye drops:** the bottle count is `{"value": 1, "unit": "Bottle - unit of product usage", "system": "http://snomed.info/sct", "code": "419672006"}`, and the dose is `{"value": 2, "unit": "Drops", "system": "…v3-orderableDrugForm", "code": "DROP"}`.
- In [PM], `unit` is always the code itself (`"TAB"`, `"CAP"`). The only exception is `strength.denominator`, where one example uses `"unit": "Tablet"`. [ST] gives the displays as `TAB` "Tablet" and `CAP` "Capsule" (§7.6 p.129–130, §9.4 p.171–172), and [HL7] matches.
- [ST] §7.6 and §9.4 add: *"Untuk kode dari orderableDrugForm yang memiliki awalan "_", tidak boleh digunakan dalam transaksi data"* ("orderableDrugForm codes with a `_` prefix must not be used in transactions").

**Conflicts:**

- **[RJ] v7.0 says UCUM.** For `dispenseRequest.quantity` and `MedicationDispense.quantity` it gives `.system` `http://unitsofmeasure.org` and `.code` "UCUM Code", and it calls `doseQuantity.unit` a "UCUM unit". No example anywhere uses UCUM for a tablet count.
- **[ST] §7.6 ranks UCUM first:** *"Data diisi dari salah satu dari 3 Code system berikut, dengan prioritas yaitu 1. … UCUM 2. … orderableDrugForm 3. … SNOMED CT"* ("filled from one of 3 code systems, in priority order: UCUM, orderableDrugForm, SNOMED CT").
- **[KAMUS] 10348 and 10349 accept UCUM as well.** So UCUM would probably pass validation. However, every worked example in [R-MR], [R-MD], [FARM] and [PM] uses orderableDrugForm `TAB`/`CAP` for countable forms, and `medication-form` is not accepted for any quantity. Use orderableDrugForm.

## 3. KFA dose form to orderableDrugForm: no mapping exists

- **No source maps one to the other.**
  - [ST] lists the `medication-form` codes (§7.3, `BS001`…`BS100`) and the orderableDrugForm/SNOMED codes (§7.6, §8.20, §9.4) as separate tables. In the whole 377-page PDF, `BS066` appears only once, in the §7.3 list.
  - [LT-F], [FARM], [RJ] and [KFA] contain no mapping either.
- **No KFA field carries an orderableDrugForm code.** Our [REC] response for 93021992 has these fields:
  - `dosage_form: {code: "BS019", name: "Kapsul"}`: a `medication-form` code
  - `uom: {name: "Kapsul"}`: a name only, with no code
  - `ucum: {name: "milligram", cs_code: "mg"}`: the unit of the **active-ingredient strength**, not a count unit
  - `packaging_ids[].uom_id: "Kapsul"` and `dosage_usage[].qty_uom: "Kapsul"`, with `qty_ucum: null` and `use_ucum: false`
  - `farmalkes_type: {code: "herbal", …}`: a product class, not a unit
  - [KFA]'s documented examples show the same fields (`uom.name: "Tablet"`, `dosage_form.code: "BS077" "Tablet Salut Selaput"`, `ucum.cs_code`). For non-drugs they show `dosage_form.code: false`.
- **The official examples pair the codes like this** (an observation, not a rule): all 22 [PM] Medications with form `BS066` "Tablet" use `TAB` quantities, and the `BS019` "Kapsul" Medications use `CAP`.
- **The hub therefore needs its own table** from KFA `dosage_form.code` to orderableDrugForm. Seed it from the [PM] pairs: `BS066` Tablet → `TAB`, `BS019` Kapsul → `CAP`. Other forms (for example `BS023` Kaplet Salut Selaput, `BS077` Tablet Salut Selaput) have no official pairing. The nearest [HL7] codes are judgement calls. A choice such as `TAB` for coated tablets is a hub decision, not a SATUSEHAT rule.
- **Unmapped forms:** either refuse the payload, or fall back to SNOMED CT or UCUM, both of which [KAMUS] 10348 accepts. The docs give no fallback.

## 4. Medication.form keeps the medication-form system

Yes, `Medication.form` stays on `medication-form`:

- [R-MED]'s example is `{"system": "http://terminology.kemkes.go.id/CodeSystem/medication-form", "code": "BS023", "display": "Kaplet Salut Selaput"}`. The page grounds it in BPOM regulation No. 24/2017.
- [RJ] gives `Medication.form.coding.system` = `http://terminology.kemkes.go.id/CodeSystem/medication-form`.
- [ST] §7.3 lists the codes under the same system: `BS019` Kapsul, `BS066` Tablet.
- Every [PM] example uses `BS066` "Tablet" or `BS019` "Kapsul".
- The sandbox accepted our `form` and rejected only the quantities.
- So the KFA `dosage_form` is the right value for `Medication.form`, and only for `Medication.form`.

## Recommended shape

This is the contained Medication for a non-compounded tablet. The hub already sends every field except `extension`.

```json
{
  "resourceType": "Medication",
  "id": "medication",
  "meta": { "profile": ["https://fhir.kemkes.go.id/r4/StructureDefinition/Medication"] },
  "identifier": [{ "system": "http://sys-ids.kemkes.go.id/medication/{org}", "use": "official", "value": "…" }],
  "code": { "coding": [{ "system": "http://sys-ids.kemkes.go.id/kfa", "code": "93006334", "display": "Paracetamol 500 mg Tablet (INDOFARMA)" }] },
  "status": "active",
  "form": { "coding": [{ "system": "http://terminology.kemkes.go.id/CodeSystem/medication-form", "code": "BS066", "display": "Tablet" }] },
  "extension": [
    {
      "url": "https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType",
      "valueCodeableConcept": {
        "coding": [{ "system": "http://terminology.kemkes.go.id/CodeSystem/medication-type", "code": "NC", "display": "Non-compound" }]
      }
    }
  ]
}
```

`meta` is optional (§1). This is the quantity for a tablet. The same shape works for `dispenseRequest.quantity`, `doseAndRate[].doseQuantity` and `MedicationDispense.quantity`:

```json
{ "value": 10, "unit": "TAB", "system": "http://terminology.hl7.org/CodeSystem/v3-orderableDrugForm", "code": "TAB" }
```

For a capsule, use `"unit": "CAP", "code": "CAP"`.

## Could not verify

- Whether the server accepts `https://terminology.kemkes.go.id/...medication-type`, the variant on [R-MED]. Send `http://`.
- Whether the server checks that the quantity code matches `Medication.form`. No rule says so.
- Whether `unit` must equal the code (`"TAB"`) or may be a display (`"Tablet"`). [PM] uses the code, and no rule constrains `unit`.
- Any official mapping from `medication-form` BS codes to orderableDrugForm, or a KFA endpoint that returns one (§3).
- Whether `meta.profile` is ever enforced.
