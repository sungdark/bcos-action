# BCOS GitHub Action

A reusable GitHub Action for running **BCOS v2 (Beacon Certified Open Source)** scans on any repository.

## What is BCOS?

BCOS v2 is an open-source verification engine that scans your repository and produces a trust score (0-100), a structured JSON report, and a BLAKE2b commitment suitable for on-chain anchoring via RustChain.

## Usage

```yaml
name: BCOS Scan

on:
  pull_request:
    types: [opened, synchronize, reopened]
  push:
    branches: [main]

jobs:
  bcos-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: Scottcjn/bcos-action@v1
        with:
          tier: 'L0'        # L0, L1, or L2
          reviewer: ''       # Human reviewer name (required for L2)
          node-url: 'https://50.28.86.131'  # RustChain node
```

## Inputs

| Input | Description | Required | Default |
|-------|-------------|----------|---------|
| `tier` | Scan tier (L0, L1, L2) | No | `L0` |
| `reviewer` | Human reviewer name (required for L2) | No | `''` |
| `node-url` | RustChain node URL for attestation | No | `https://50.28.86.131` |

## Outputs

| Output | Description |
|--------|-------------|
| `trust_score` | BCOS trust score (0-100) |
| `cert_id` | Certificate ID (BLAKE2b hash of the scan) |
| `tier_met` | Whether the tier threshold was met (`true`/`false`) |

## Tier Thresholds

| Tier | Minimum Score | Human Review |
|------|--------------|--------------|
| L0 | 40/100 | Not required |
| L1 | 60/100 | Not required |
| L2 | 80/100 | Required (Ed25519 signature) |

## Score Breakdown

| Category | Max Points |
|----------|-----------|
| License Compliance (SPDX headers + OSI licenses) | 20 |
| Vulnerability Scan (CVEs) | 25 |
| Static Analysis (semgrep) | 20 |
| SBOM Completeness (CycloneDX) | 10 |
| Dependency Freshness | 5 |
| Test Evidence | 10 |
| Review Attestation | 10 |

## Example: Require L1 in CI

```yaml
jobs:
  bcos-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: Scottcjn/bcos-action@v1
        id: bcos
        with:
          tier: 'L1'
      - name: Enforce L1 threshold
        if: steps.bcos.outputs.tier_met != 'true'
        run: |
          echo "BCOS L1 not met. Score: ${{ steps.bcos.outputs.trust_score }}"
          exit 1
```

## License

MIT — See [BCOS Spec](https://github.com/Scottcjn/Rustchain/blob/main/docs/BEACON_CERTIFIED_OPEN_SOURCE.md)
