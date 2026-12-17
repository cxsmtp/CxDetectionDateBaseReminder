/**
 * Checkmarx One refusing to start AI Triage or AI Remediation, in words (from MZ-01.01.35).
 *
 * With Checkmarx One's AI access control (CX-3066, version 3.73), starting AI Triage needs the create-ai-triage
 * permission (in the role triage-with-ai) and AI Remediation create-ai-remediation (in remediate-with-ai), whether from
 * Risk Orchestration or the API. Its on-demand settings ("User-Initiated AI Triage / Remediation", per tenant and
 * project) can also exclude a finding: by default only the main branch, Critical, High and Medium, and, for
 * remediation, Confirmed findings. A "not allowed" from Checkmarx One is said that way rather than as a bare status.
 */
// Not allowed (403), or not acceptable for this finding (422). A 400 has many causes (a scan id, a field): said elsewhere.
const REFUSED = new Set([403, 422]);

const SETTINGS = {
  triage: 'by default, the main branch only, and Critical, High and Medium',
  remediation: 'by default, the main branch only; Critical, High and Medium; and Confirmed findings only',
};

/** Checkmarx One's own words, short and on one line, for an Admin (never for a report's reader). */
function said(error) {
  const raw = String(error?.body ?? '').trim();
  if (!raw) return '';
  let text = raw;
  try {
    const j = JSON.parse(raw);
    text = String(j?.message ?? j?.error ?? j?.detail ?? j?.title ?? raw);
  } catch {}
  text = text.replace(/\s+/g, ' ').trim().slice(0, 200);
  return text ? ` Checkmarx One said: "${text}"` : '';
}

/**
 * The words for a refusal of `kind` ('triage' or 'remediation'), or null when the error is not one (no credits, not
 * found, busy, unreachable: said elsewhere). `audience`: 'report' (anyone reading a report: plain, no names of
 * permissions or Checkmarx One's own words) or 'admin'.
 */
export function aiRefusal(error, kind, { audience = 'admin' } = {}) {
  const status = Number(error?.status) || 0;
  if (!REFUSED.has(status)) return null;
  const remediation = kind === 'remediation';
  const action = remediation ? 'AI Remediation' : 'AI Triage';
  const settings = SETTINGS[remediation ? 'remediation' : 'triage'];
  if (audience === 'report') {
    return `Checkmarx One did not allow ${action} for this finding: its AI settings may not cover it (${settings}), or AI is turned off for this project. Ask your security team.`;
  }
  const permission = remediation ? 'create-ai-remediation' : 'create-ai-triage';
  const role = remediation ? 'remediate-with-ai' : 'triage-with-ai';
  return `Checkmarx One refused to start ${action} (${status}). Where its AI access control is on, the server key's user needs ${permission} (the role ${role}), and the project's on-demand ${action} settings must cover the finding (${settings}). Settings → Checkmarx One shows what this key may do.${said(error)}`;
}
