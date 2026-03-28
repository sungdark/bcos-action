#!/usr/bin/env node
/**
 * BCOS v2 GitHub Action
 * Runs Beacon Certified Open Source verification on the repository.
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Read inputs
const tier = core.getInput('tier') || 'L0';
const reviewer = core.getInput('reviewer') || '';
const nodeUrl = core.getInput('node-url') || 'https://50.28.86.131';

// Try to load @actions/core
let core;
try {
  core = require('@actions/core');
} catch (e) {
  // Fallback minimal core implementation for local testing
  core = {
    getInput: (name) => process.env[`INPUT_${name.toUpperCase().replace(/-/g, '_')}`] || '',
    setOutput: (name, value) => console.log(`::set-output::${name}::${value}`),
    info: (msg) => console.log(msg),
    error: (msg) => console.error(msg),
    warning: (msg) => console.warn(msg),
  };
}

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.INPUT_REPO_TOKEN || '';
const GITHUB_REPOSITORY = process.env.GITHUB_REPOSITORY || '';
const GITHUB_EVENT_NAME = process.env.GITHUB_EVENT_NAME || '';
const GITHUB_SHA = process.env.GITHUB_SHA || '';
const GITHUB_WORKFLOW = process.env.GITHUB_WORKFLOW || '';

// Extract PR number from event
function getPRNumber() {
  if (GITHUB_EVENT_NAME === 'pull_request') {
    try {
      const eventPath = process.env.GITHUB_EVENT_PATH;
      if (eventPath && fs.existsSync(eventPath)) {
        const event = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
        return event.pull_request?.number || event.issue?.number || null;
      }
    } catch (e) {}
  }
  return null;
}

// Run shell command
function run(cmd, opts = {}) {
  const { cwd = process.cwd(), env = {}, timeout = 120000 } = opts;
  try {
    const result = execSync(cmd, {
      cwd,
      env: { ...process.env, ...env },
      timeout,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { code: 0, stdout: result, stderr: '' };
  } catch (e) {
    return { code: e.status || 1, stdout: e.stdout || '', stderr: e.stderr || '' };
  }
}

// Download file from URL
function downloadFile(url, dest) {
  const result = run(`curl -sL "${url}" -o "${dest}"`);
  return result.code === 0;
}

// Main execution
async function main() {
  const repoPath = process.cwd();
  core.info(`BCOS v2 Scan — tier=${tier}, reviewer=${reviewer}`);

  // Step 1: Set up Python
  core.info('Setting up Python...');
  let r = run('which python3 || which python');
  if (r.code !== 0) {
    run('apt-get update && apt-get install -y python3 python3-pip');
  }
  run('pip3 install requests');

  // Step 2: Download BCOS engine
  core.info('Downloading BCOS engine...');
  const enginePath = path.join(repoPath, 'bcos_engine.py');
  if (!downloadFile('https://raw.githubusercontent.com/Scottcjn/Rustchain/main/tools/bcos_engine.py', enginePath)) {
    core.error('Failed to download BCOS engine');
    core.setOutput('trust_score', '0');
    core.setOutput('cert_id', 'engine-download-failed');
    core.setOutput('tier_met', 'false');
    return;
  }

  // Step 3: Run BCOS scan
  core.info('Running BCOS scan...');
  const reportPath = path.join(repoPath, 'bcos_report.json');
  const reviewerArg = reviewer ? `--reviewer "${reviewer}"` : '';
  r = run(`python3 "${enginePath}" "${repoPath}" --tier ${tier} ${reviewerArg} --json > "${reportPath}" 2>&1`);
  
  let report = {};
  if (fs.existsSync(reportPath)) {
    try {
      report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    } catch (e) {
      core.warning('Could not parse JSON report');
    }
  }

  const trustScore = report.trust_score || 0;
  const certId = report.cert_id || 'none';
  const thresholds = { L0: 40, L1: 60, L2: 80 };
  const threshold = thresholds[tier] || 40;
  const tierMet = trustScore >= threshold ? 'true' : 'false';

  core.setOutput('trust_score', String(trustScore));
  core.setOutput('cert_id', certId);
  core.setOutput('tier_met', tierMet);
  core.info(`Trust Score: ${trustScore}/100 (tier ${tier} threshold: ${threshold}) — MET: ${tierMet}`);

  // Step 4: Post PR comment
  const prNumber = getPRNumber();
  if (prNumber && GITHUB_TOKEN) {
    core.info(`Posting PR comment to #${prNumber}...`);
    const badge = tierMet === 'true' ? '✅' : '❌';
    const tierName = tierMet === 'true' ? 'PASSED' : 'FAILED';
    
    const lcScore = report.license_compliance?.score ?? 0;
    const vcScore = report.vulnerability_scan?.score ?? 0;
    const saScore = report.static_analysis?.score ?? 0;
    const sbomScore = report.sbom_completeness?.score ?? 0;
    const depScore = report.dependency_freshness?.score ?? 0;
    const teScore = report.test_evidence?.score ?? 0;
    const raScore = report.review_attestation?.score ?? 0;

    const comment = `## 🛡️ BCOS v2 Scan Results

${badge} **Trust Score: ${trustScore}/100** — Tier \`${tier}\` ${tierName}

### Score Breakdown
| Category | Score |
|----------|-------|
| License Compliance | ${lcScore}/20 |
| Vulnerability Scan | ${vcScore}/25 |
| Static Analysis | ${saScore}/20 |
| SBOM Completeness | ${sbomScore}/10 |
| Dependency Freshness | ${depScore}/5 |
| Test Evidence | ${teScore}/10 |
| Review Attestation | ${raScore}/10 |

**Certificate ID:** \`${certId}\`

| Tier | Threshold | Required Score |
|------|-----------|----------------|
| L0 | 40 | ✅/❌ |
| L1 | 60 | ✅/❌ |
| L2 | 80 + human review | ✅/❌ |

_BCOS v2 — Beacon Certified Open Source · [Verify on RustChain](https://rustchain.org/bcos/)_`;

    const apiUrl = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues/${prNumber}/comments`;
    const { execSync: _exec } = require('child_process');
    try {
      const fetch = require('https').request || require('http').request;
      // Use curl to post the comment
      const commentData = JSON.stringify({ body: comment });
      const curlCmd = `curl -s -X POST "${apiUrl}" -H "Authorization: token ${GITHUB_TOKEN}" -H "Content-Type: application/json" -d @- <<< '${commentData.replace(/'/g, "'\"'\"'")}'`;
      run(curlCmd);
      core.info('PR comment posted successfully');
    } catch (e) {
      core.warning(`Could not post PR comment: ${e.message}`);
    }
  }

  // Step 5: Anchor attestation on merge
  if (GITHUB_EVENT_NAME === 'pull_request') {
    try {
      const eventPath = process.env.GITHUB_EVENT_PATH;
      if (eventPath && fs.existsSync(eventPath)) {
        const event = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
        if (event.action === 'closed' && event.pull_request?.merged) {
          core.info('PR merged — anchoring attestation to RustChain...');
          const anchorData = JSON.stringify({
            cert_id: certId,
            repo: GITHUB_REPOSITORY,
            sha: GITHUB_SHA,
            tier,
            trust_score: trustScore,
          });
          const curlCmd = `curl -s -X POST "${nodeUrl}/attest" -H "Content-Type: application/json" -d @- <<< '${anchorData.replace(/'/g, "'\"'\"'")}'`;
          run(curlCmd, { timeout: 15000 });
          core.info('Attestation anchored');
        }
      }
    } catch (e) {
      core.warning(`Could not anchor attestation: ${e.message}`);
    }
  }

  core.info(`BCOS scan complete. Score: ${trustScore}/100, Cert: ${certId}`);
}

main().catch((e) => {
  console.error('BCOS action error:', e);
  process.exit(1);
});
