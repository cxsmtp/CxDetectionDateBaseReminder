/**
 * Who may use this utility, and what each person may do.
 *
 * Users sign in with their email and a password, or with a Checkmarx One API
 * key whose identity (email or username) is mapped to them. Each
 * user has one role; a role is a set of permissions from PERMISSIONS. Four
 * roles are built in:
 *
 *   Admin             everything, including the special permissions: the
 *                     Checkmarx One integration, the email server (SMTP), and
 *                     the utility-wide monthly credit limit (plus backups,
 *                     which carry those secrets)
 *   Security Analyst  everything else, including users and roles
 *   User              fetch findings, send reminders, follow and manage tracked reports
 *   Security Champion Govern (beta): budgets, enforcement, requests, restores, attribution
 *
 * Nobody can hand out more than they hold: a user may only assign roles, and
 * build roles, whose permissions are all their own, and may only change users
 * whose role they could have assigned. There is always at least one active
 * Admin. Stored in iam.json in the state folder (and in every backup).
 */

import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';

import { validCurrency } from './money.js';
import { LOOKS as ALL_LOOKS, NEXTGEN_ACCENTS } from '../public/look.js';
import { RESET_POLICIES } from './password-reset.js';
import { matchTotp, recoveryHash, typedCode, typedRecoveryCode } from './mfa.js';
import { storedSso } from './oidc.js';
import { readState, writeState } from './state-file.js';

const scrypt = promisify(scryptCb);

export const PERMISSIONS = [
  { id: 'findings.fetch', group: 'Workbench', label: 'Fetch findings', description: 'Load projects and findings from Checkmarx One.' },
  { id: 'reminders.send', group: 'Workbench', label: 'Send reminders', description: 'Preview and send reminders, and download HTML reports.' },
  { id: 'initiators.tag', group: 'Workbench', label: 'Tag initiator addresses', description: 'Give a scan initiator without an address an email address, from the dashboard.' },
  { id: 'reports.view', group: 'Tracked reports', label: 'View tracked reports', description: 'See tracked reports, their progress, and download them.' },
  { id: 'reports.remind', group: 'Tracked reports', label: 'Send follow-ups', description: 'Send a tracked report’s follow-up reminder.' },
  { id: 'reports.manage', group: 'Tracked reports', label: 'Manage tracked reports', description: 'Save and schedule tracked reports, and verify their fixes with a Checkmarx One rescan (starts scans).' },
  { id: 'reports.delete', group: 'Tracked reports', label: 'Delete reports', description: 'Delete tracked reports and the Cx Credits Calculator’s projection reports. Only the Admin role holds it: it cannot be given to another role.', special: true, adminOnly: true },
  { id: 'triage.run', group: 'AI & credits', label: 'Run AI Triage & Remediation', description: 'Start AI Triage or Remediation from the dashboard or a tracked report (spends credits).' },
  { id: 'credits.view', group: 'AI & credits', label: 'View credits', description: 'See credit balances and usage.' },
  { id: 'credits.allocate', group: 'AI & credits', label: 'Allocate credits to projects', description: 'Give projects credits out of the credit pool, or take extra credits back.' },
  { id: 'credits.limit', group: 'AI & credits', label: 'Set the credit pool', description: 'The credit pool for the whole utility: its size and whether it refills monthly.', special: true },
  { id: 'settings.view', group: 'Settings', label: 'View settings', description: 'Open the Settings page read-only. Passwords and keys are never shown.' },
  { id: 'settings.recipients', group: 'Settings', label: 'Recipient list', description: 'Change the default To / Cc / Bcc.' },
  { id: 'settings.initiators', group: 'Settings', label: 'Initiator addresses', description: 'Change how scan initiators are resolved to addresses.' },
  { id: 'settings.template', group: 'Settings', label: 'Email template', description: 'Change the reminder email template.' },
  { id: 'branding.view', group: 'Settings', label: 'See the Branding page', description: 'Open Settings → Branding: the organisation’s names, logo and colours that everyone uses by default.' },
  { id: 'settings.branding', group: 'Settings', label: 'Branding', description: 'Change the organisation’s names, logo and colours.' },
  { id: 'branding.personal', group: 'Settings', label: 'Their own branding', description: 'Set their own names, logo and colours under Settings → Your branding, for their demonstrations: the reports and emails they make then carry them. Everyone else keeps the organisation’s.' },
  { id: 'settings.links', group: 'Settings', label: 'Links & server address', description: 'Change links into Checkmarx One and the CxMissionZero server address.' },
  { id: 'settings.ai', group: 'Settings', label: 'AI Triage & Remediation rules', description: 'Allow triage and remediation from reports, re-triage, and the administrator contact.' },
  { id: 'settings.automation', group: 'Settings', label: 'Automation', description: 'Change, run and reset automatic reminders.' },
  { id: 'integration.cxone', group: 'Integrations', label: 'Checkmarx One integration', description: 'Connect the server to Checkmarx One (its API key and endpoints).', special: true },
  { id: 'integration.smtp', group: 'Integrations', label: 'Email server (SMTP)', description: 'Configure and test the mail server.', special: true },
  { id: 'security.https', group: 'Integrations', label: 'HTTPS and certificates', description: 'Upload and replace the server certificate, and move the server from http to HTTPS.', special: true },
  { id: 'audit.view', group: 'Audit & data', label: 'View the audit log', description: 'Browse, verify and reconcile the credit audit log.' },
  { id: 'audit.export', group: 'Audit & data', label: 'Export the audit log', description: 'Download the audit log as CSV or JSON Lines.' },
  { id: 'backup.view', group: 'Audit & data', label: 'View backup status', description: 'See the state folder and backups.' },
  { id: 'backup.run', group: 'Audit & data', label: 'Back up to the folder', description: 'Write a backup into the server’s backup folder.' },
  { id: 'backup.manage', group: 'Audit & data', label: 'Download & restore backups', description: 'Backups hold the SMTP password, API keys and users — so this is an Admin permission.', special: true },
  { id: 'beta.use', group: 'Beta', label: 'Beta features', description: 'SLAs while they are in Beta, and the source-code host tokens (GitHub, GitLab, Azure DevOps, Bitbucket) that Code authors and Match usernames read. Labs and each item in it have their own permissions.' },
  // Labs: shown only to roles holding labs.view, and only while one of its items is active for them; each item has its own.
  { id: 'labs.view', group: 'Labs', label: 'See Labs', description: 'Labs in the menu: the early features still being tried out. It appears only while one of its items is turned on for them: in Beta, unlocked by its activation code where it needs one, and ticked below.' },
  { id: 'labs.codeAuthors', group: 'Labs', label: 'Labs: Code authors', description: 'Find the developer who last changed each vulnerable line, and email them the findings in their code.' },
  { id: 'labs.identityMatching', group: 'Labs', label: 'Labs: Match usernames', description: 'Turn the usernames of scan initiators on GitHub, GitLab, Azure DevOps or Bitbucket into email addresses.' },
  { id: 'labs.fusionResults', group: 'Labs', label: 'Labs: Fusion results', description: 'What Checkmarx One Fusion re-scored in the projects loaded, with triage and remediation of its results.' },
  { id: 'labs.faeFlush', group: 'Labs', label: 'Labs: FAE Flush', description: 'Findings Analysis on the backlog for the whole tenant (once its activation code is in force). Running it also needs the Checkmarx One integration.' },
  { id: 'labs.statusBoard', group: 'Labs', label: 'Labs: Status board', description: 'Every project\u2019s last scan and its results at a glance (once its activation code is in force). Also needs Fetch findings.' },
  { id: 'labs.consolidated', group: 'Labs', label: 'Labs: Consolidated view', description: 'Every connected tenant in one place, read only (once its activation code is in force), and only for the people an Admin also ticks under People & roles.' },
  { id: 'labs.govern', group: 'Labs', label: 'Labs: Govern', description: 'Credit governance (once its activation code is in force). What they may do there still follows the Govern permissions.' },
  { id: 'labs.scanLimits', group: 'Labs', label: 'Labs: Scan limits', description: 'See every person\u2019s running and queued Checkmarx One scans against the scan limits, and what is past a limit.' },
  { id: 'scanLimits.manage', group: 'Labs', label: 'Scan limits: manage', description: 'Change the scan limits (for all users, for named people, for the whole tenant) and switch them to Enforce: scans past a limit are then cancelled in Checkmarx One.', special: true },
  { id: 'labs.valueMap', group: 'Labs', label: 'Labs: Value Map', description: 'What the tenant\u2019s Checkmarx One has been used for since its first scan and the value it brought: findings reported, fixed in code, changed away and reoccurred, scans, branches, integrations, people and bots, contributing developers and licence usage, and the value report as slides. Also needs Fetch findings.' },
  { id: 'activation.view', group: 'Settings', label: 'See the Activation codes page', description: 'Open Settings → Activation codes read-only: which add-ons are unlocked, and until when.' },
  { id: 'activation.manage', group: 'Settings', label: 'Activation codes', description: 'Enter the activation codes that unlock add-ons on this installation (Hebrew; several Checkmarx One tenants), or turn them off.', special: true },
  { id: 'tenants.manage', group: 'Settings', label: 'Super Admin: tenants', description: 'With a tenants activation code: turn on several Checkmarx One tenants, add, rename and remove them, switch between them, and choose who works in which.', special: true },
  { id: 'faeFlush.notExploitable', group: 'Beta', label: 'FAE Flush: mark Not exploitable', description: 'Start a FAE Flush that marks the false positives it finds Not exploitable (final at once, without a person confirming each) rather than Proposed not exploitable. Only the Admin role holds it: it cannot be given to another role.', special: true, adminOnly: true },
  { id: 'features.manage', group: 'Beta', label: 'Make Beta features final', description: 'Promote a Beta feature to a standard one (or put it back in Beta) for everyone in the organisation.', special: true },
  { id: 'projections.use', group: 'AI & credits', label: 'Cx Credits Calculator', description: 'Open the Cx Credits Calculator: work out and save the credits a customer needs for triage and remediation of their backlog and for Fusion scans of their projects, and make projection reports. Admins have it; tick it for any other role that should.' },
  { id: 'language.he', group: 'Languages', label: 'Hebrew', description: 'Offered Hebrew (עברית) in their language list. Listed here only while a Hebrew activation code is in force; Admins always have it.', language: 'he' },
  { id: 'support.manage', group: 'Access', label: 'Answer support cases & enhancements', description: 'See the support cases and enhancement requests raised in the tenants they work in, answer them, and mark them in progress, completed or declined. Gets an email for each new request.' },
  { id: 'iam.view', group: 'Access', label: 'View users & roles', description: 'See who has access and what each role allows.' },
  { id: 'iam.manage', group: 'Access', label: 'Manage users & roles', description: 'Add, change and remove users and roles — never beyond their own permissions.' },
  { id: 'system.metrics', group: 'Access', label: 'Server load', description: 'See the server’s load and cache figures.' },
  { id: 'system.update', group: 'Audit & data', label: 'Update & recovery', description: 'Install new versions, roll back, turn on auto-update, restart and troubleshoot the server from Settings.', special: true },
  { id: 'diagnostics.export', group: 'Audit & data', label: 'Download troubleshooting logs', description: 'Download the usage and troubleshooting log (no personal data, keys or findings).' },
  // Govern (beta, behind its activation code): credit governance (src/govern/).
  { id: 'govern.view', group: 'Govern', label: 'See Govern', description: 'See Govern: the tenant\u2019s credits, every budget, what each user, group, project and application used, restrictions, alerts and attribution.' },
  { id: 'govern.request', group: 'Govern', label: 'Ask for credits', description: 'Ask for credits for themselves, or for a project, group or application. Without “See Govern” they see only their own requests and their own usage.' },
  { id: 'govern.approve', group: 'Govern', label: 'Approve credit requests', description: 'Approve credit requests (all or part of what was asked, for a while or for good), deny them with a reason, or ask a question.' },
  { id: 'govern.budgets', group: 'Govern', label: 'Manage budgets', description: 'Create, change, import and delete budgets and exemptions (in Monitor: nothing is restricted).' },
  { id: 'govern.enforce', group: 'Govern', label: 'Enforce budgets', description: 'Switch a budget to Enforce: when it is used up, Govern restricts in Checkmarx One (AI roles, Auto Triage, PR remediation), reversibly.', special: true },
  { id: 'govern.restore', group: 'Govern', label: 'Restore restrictions', description: 'Lift a restriction Govern made in Checkmarx One at once, with a grace until usage grows again or the period ends.' },
  { id: 'govern.attribution', group: 'Govern', label: 'Decide attribution', description: 'Decide who consumption counts towards: map it to someone, reject a match for good, or ignore a shared account.' },
  { id: 'govern.settings', group: 'Govern', label: 'Govern settings', description: 'Govern\u2019s cycle, the AI roles a restriction removes, AI-only groups, notifications (email recipients, webhook and its secret) and the permission check.', special: true },
];
export const PERMISSION_IDS = PERMISSIONS.map((p) => p.id);
/**
 * Granted to one person at a time by an Admin, never by a role (not even Admin's): the consolidated view of every
 * tenant they work in (Labs, behind its activation code). Held as a flag on the user; src/routes/guards.js adds it to what they may do.
 */
export const PERSON_GRANTS = [{ id: 'consolidated.view', group: 'Labs', label: 'May see the consolidated view (all connected tenants)', description: 'Labs → Consolidated view: every tenant they work in, read only. Given to one person at a time by an Admin, never through a role.' }];
const PERSON_GRANT_IDS = new Set(PERSON_GRANTS.map((p) => p.id));
const ADMIN_ONLY = PERMISSIONS.filter((p) => p.special).map((p) => p.id);
/** Held by the Admin role alone: never by any other role, whoever builds it. */
export const ADMIN_ROLE_ONLY = PERMISSIONS.filter((p) => p.adminOnly).map((p) => p.id);
/** Permissions that only mean something with an add-on on (a language behind an activation code). */
export const LANGUAGE_PERMISSIONS = Object.fromEntries(PERMISSIONS.filter((p) => p.language).map((p) => [p.id, p.language]));

export const DEFAULT_ROLES = {
  admin: {
    name: 'Admin',
    description: 'Everything, including the Checkmarx One and email integrations, the utility-wide credit budget, and backups.',
    permissions: PERMISSION_IDS,
    builtin: true,
    locked: true,
  },
  analyst: {
    name: 'Security Analyst',
    description: 'Everything except the Admin-only integrations, credit budget and backups — including users and roles.',
    // Seeing the Activation codes page, the Cx Credits Calculator and Hebrew are the Admin's to hand out; of Govern, seeing it and asking for credits.
    permissions: PERMISSION_IDS.filter((id) => !ADMIN_ONLY.includes(id) && !['activation.view', 'projections.use', 'language.he'].includes(id) && (!id.startsWith('govern.') || ['govern.view', 'govern.request'].includes(id))),
    builtin: true,
  },
  user: {
    name: 'User',
    description: 'Fetch findings, send reminders and follow tracked reports. Settings are read-only; users and roles are hidden.',
    // Of Labs, what a User could use before it had permissions of its own: the Status board and Govern (asking for credits).
    permissions: ['findings.fetch', 'reminders.send', 'initiators.tag', 'reports.view', 'reports.remind', 'reports.manage', 'credits.view', 'settings.view', 'govern.request', 'labs.view', 'labs.statusBoard', 'labs.govern'],
    builtin: true,
  },
  // Govern (beta): complete control of the credits in the pool — budgets, enforcement, requests, restores and
  // attribution — but not Govern's settings, and not users and roles.
  champion: {
    name: 'Security Champion',
    description: 'Complete control of the credits in the pool with Govern: budgets (Enforce too), credit requests, restores and attribution; fetches findings and sees reports and credits. Not Govern settings, not users and roles.',
    permissions: ['govern.view', 'govern.request', 'govern.approve', 'govern.budgets', 'govern.enforce', 'govern.restore', 'govern.attribution', 'findings.fetch', 'reports.view', 'credits.view', 'labs.view', 'labs.statusBoard', 'labs.govern'],
    builtin: true,
  },
};

export const MIN_PASSWORD_LENGTH = 12;
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;
const EMAIL = /^(?=[^]{3,254}$)[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// Messages name no one: they reach the browser and the server log, so an email address (the one
// typed, or anyone else's) is never part of one.
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const norm = (value) => String(value ?? '').trim().toLowerCase();

/** A strong temporary password that is easy to read out and type: 4 groups of 5. */
export function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(20);
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('').match(/.{5}/g).join('-');
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function checkPassword(password, stored) {
  const [kind, N, r, p, salt, hash] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) {
    // Same work either way, so timing does not reveal whether an account exists.
    await scrypt(String(password), 'no-such-user-salt', 32, { N: 16384, r: 8, p: 1 });
    return false;
  }
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(String(password), Buffer.from(salt, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(actual, expected);
}

export function passwordProblem(password) {
  const text = String(password ?? '');
  if (text.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (text.length > 256) return 'That password is too long.';
  if (new Set(text).size < 5) return 'That password is too repetitive.';
  return '';
}

export class IamStore {
  #file;
  #state;
  #mtime = 0;

  #migrated = false;

  constructor({ file }) {
    this.#file = file;
    this.#state = this.#load();
    // A change made once to the roles an older version saved is kept, so it is never made twice.
    if (this.#migrated) this.#save();
  }

  /** Pick up changes another process made (e.g. `node scripts/reset-admin.mjs` on a running server). */
  #fresh() {
    try {
      const mtime = fs.statSync(this.#file).mtimeMs;
      if (mtime !== this.#mtime) this.#state = this.#load();
    } catch {}
  }

  get file() {
    return this.#file;
  }

  #load() {
    // No file yet: a new installation, with nobody in it. A file that is there and cannot be read is
    // never "nobody": readState() uses its last good copy, or stops (src/state-file.js), so a damaged
    // iam.json can no longer end in a new first administrator saved over everyone.
    const raw = readState(this.#file, { fallback: {}, holds: 'the users, their roles and the sign-in rules' });
    try {
      this.#mtime = fs.statSync(this.#file).mtimeMs;
    } catch {}
    const roles = {};
    for (const [id, role] of Object.entries(DEFAULT_ROLES)) {
      const stored = raw.roles?.[id];
      roles[id] = {
        ...role,
        // Admin always holds every permission, including ones added later.
        permissions: role.locked ? [...PERMISSION_IDS] : rolePermissions(stored?.permissions ?? role.permissions),
        // A built-in role may be renamed (Security Analyst → "AppSec team"); Admin keeps its name.
        name: role.locked ? role.name : String(stored?.name ?? role.name).trim().slice(0, 60) || role.name,
        description: stored?.description ?? role.description,
      };
    }
    for (const [id, role] of Object.entries(raw.roles ?? {})) {
      if (DEFAULT_ROLES[id] || ['__proto__', 'constructor', 'prototype'].includes(id)) continue;
      roles[id] = { name: String(role.name ?? id), description: String(role.description ?? ''), permissions: rolePermissions(role.permissions), builtin: false };
    }
    const users = Array.isArray(raw.users) ? raw.users.filter((u) => u?.id && u?.email) : [];
    const migrations = Array.isArray(raw.migrations) ? raw.migrations.filter((m) => typeof m === 'string') : [];
    // Server-wide sign-in rules (People & roles → Sign-in): who may reset a forgotten password by email, whether
    // everyone with a password needs two-step sign-in, and single sign-on (src/oidc.js; its client secret is here too).
    const policy = {
      passwordReset: RESET_POLICIES.includes(raw.policy?.passwordReset) ? raw.policy.passwordReset : 'everyone',
      twoStepRequired: raw.policy?.twoStepRequired === true,
      // Whose two-step sign-in RESET_TWO_STEP last took off (so the variable, left in the environment, works once).
      twoStepResetFor: typeof raw.policy?.twoStepResetFor === 'string' ? raw.policy.twoStepResetFor : '',
      sso: storedSso(raw.policy?.sso),
    };
    const state = { version: 1, roles, users, migrations, policy };
    if (Object.keys(raw).length && !migrations.includes(ROLES_1_0_63)) {
      migrateRoles1063(state);
      this.#migrated = true;
    }
    if (!state.migrations.includes(ROLES_1_0_63)) state.migrations.push(ROLES_1_0_63);
    if (Object.keys(raw).length && !migrations.includes(ROLES_GOVERN)) {
      migrateRolesGovern(state);
      this.#migrated = true;
    }
    if (!state.migrations.includes(ROLES_GOVERN)) state.migrations.push(ROLES_GOVERN);
    if (Object.keys(raw).length && !migrations.includes(ROLES_LABS)) {
      migrateRolesLabs(state);
      this.#migrated = true;
    }
    if (!state.migrations.includes(ROLES_LABS)) state.migrations.push(ROLES_LABS);
    if (Object.keys(raw).length && !migrations.includes(ROLES_SCAN_LIMITS)) {
      migrateRolesScanLimits(state);
      this.#migrated = true;
    }
    if (!state.migrations.includes(ROLES_SCAN_LIMITS)) state.migrations.push(ROLES_SCAN_LIMITS);
    return state;
  }

  /**
   * Flushed to the disk, the file it replaces kept as iam.json.bak, the last good copy (src/state-file.js).
   * `forget`: this save takes something out on purpose (a person removed, a password replaced), so the copy
   * of the file before is not kept; the next save keeps one again.
   */
  #save({ forget = false } = {}) {
    writeState(this.#file, this.#state, { space: 2, keepLast: !forget });
    this.#mtime = fs.statSync(this.#file).mtimeMs;
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  hasUsers() {
    this.#fresh();
    return this.#state.users.length > 0;
  }

  roles() {
    this.#fresh();
    return Object.entries(this.#state.roles).map(([id, role]) => ({
      id,
      ...role,
      users: this.#state.users.filter((u) => u.role === id).length,
    }));
  }

  /** A role by id: only the roles themselves, never a property every object has ("constructor", "__proto__"). */
  #role(id) {
    return Object.hasOwn(this.#state.roles, String(id)) ? this.#state.roles[String(id)] : null;
  }

  role(id) {
    const role = this.#role(id);
    return role ? { id, ...role } : null;
  }

  users() {
    this.#fresh();
    return this.#state.users.map(publicUser);
  }

  user(id) {
    this.#fresh();
    return this.#state.users.find((u) => u.id === id) ?? null;
  }

  findByEmail(email) {
    this.#fresh();
    const key = norm(email);
    return this.#state.users.find((u) => norm(u.email) === key) ?? null;
  }

  /**
   * The user a Checkmarx One identity belongs to: by email, then by mapped username. Never by the token's client
   * id: every API key is exchanged through the same public client (ast-app, src/cxone/auth.js), so it names no one.
   */
  findByCxIdentity({ email = '', user = '' } = {}) {
    this.#fresh();
    const keys = [email, user].map(norm).filter((k) => k && !SHARED_CLIENTS.has(k));
    if (!keys.length) return null;
    return (
      this.#state.users.find((u) => keys.includes(norm(u.email))) ??
      this.#state.users.find((u) => (u.cxoneIdentities ?? []).some((alias) => keys.includes(norm(alias)))) ??
      null
    );
  }

  /** The permissions a user holds right now (a role change applies at once). */
  permissionsOf(user) {
    if (!user || user.disabled) return new Set();
    return new Set(this.#role(user.role)?.permissions ?? []);
  }

  // -------------------------------------------------------------------------
  // Guard rails
  // -------------------------------------------------------------------------

  /** May someone holding `actorPerms` hand out this role (or build one like it)? */
  canGrant(actorPerms, permissions) {
    // A per-person grant (the consolidated view) is not a role's: it never stops someone being managed.
    return [...permissions].every((p) => actorPerms.has(p) || PERSON_GRANT_IDS.has(p));
  }

  #assertCanGrantRole(actorPerms, roleId) {
    const role = this.#role(roleId);
    if (!role) throw fail(400, 'That role does not exist.');
    if (!this.canGrant(actorPerms, role.permissions)) {
      throw fail(403, `You cannot assign "${role.name}": it holds permissions you do not have.`);
    }
  }

  #activeAdmins(except = null) {
    return this.#state.users.filter((u) => u.id !== except && u.role === 'admin' && !u.disabled).length;
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------

  async createUser({ email, name = '', role, password = '', cxoneIdentities = [], mustChangePassword = true }, { actorPerms = null, actorId = '' } = {}) {
    const address = norm(email);
    if (!EMAIL.test(address)) throw fail(400, 'Enter a valid email address.');
    if (this.findByEmail(address)) throw fail(409, 'That email address already has access.');
    if (actorPerms) this.#assertCanGrantRole(actorPerms, role);
    else if (!this.#role(role)) throw fail(400, 'That role does not exist.');
    const aliases = cleanAliases(cxoneIdentities);
    this.#assertAliasesFree(aliases, null);
    if (password) {
      const problem = passwordProblem(password);
      if (problem) throw fail(400, problem);
    }
    const user = {
      id: randomUUID(),
      email: address,
      name: String(name).trim().slice(0, 120),
      role,
      cxoneIdentities: aliases,
      passwordHash: password ? await hashPassword(password) : '',
      mustChangePassword: Boolean(password) && mustChangePassword,
      disabled: false,
      failedLogins: 0,
      lockedUntil: 0,
      createdAt: new Date().toISOString(),
      createdBy: actorId,
      lastLoginAt: '',
    };
    this.#state.users.push(user);
    this.#save();
    return publicUser(user);
  }

  #assertAliasesFree(aliases, userId) {
    for (const alias of aliases) {
      const owner = this.#state.users.find((u) => u.id !== userId && (norm(u.email) === alias || (u.cxoneIdentities ?? []).map(norm).includes(alias)));
      if (owner) throw fail(409, 'One of those Checkmarx One identities already belongs to someone else here.');
    }
  }

  /** Change a user's name, role, identities or status. Returns {before, after}. */
  updateUser(id, patch, { actorPerms, actorId = '' }) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    if (!this.canGrant(actorPerms, this.permissionsOf({ ...user, disabled: false }))) {
      throw fail(403, 'You cannot change this person: their role holds permissions you do not have.');
    }
    const before = publicUser(user);
    const next = { ...user };
    if ('name' in patch) next.name = String(patch.name ?? '').trim().slice(0, 120);
    if ('role' in patch && patch.role !== user.role) {
      this.#assertCanGrantRole(actorPerms, patch.role);
      if (id === actorId) throw fail(400, 'You cannot change your own role.');
      next.role = patch.role;
    }
    if ('cxoneIdentities' in patch) {
      next.cxoneIdentities = cleanAliases(patch.cxoneIdentities);
      this.#assertAliasesFree(next.cxoneIdentities, id);
    }
    if ('disabled' in patch) {
      if (patch.disabled && id === actorId) throw fail(400, 'You cannot disable yourself.');
      next.disabled = patch.disabled === true;
      if (!next.disabled) {
        next.failedLogins = 0;
        next.lockedUntil = 0;
      }
    }
    if (user.role === 'admin' && !user.disabled && (next.role !== 'admin' || next.disabled) && this.#activeAdmins(id) === 0) {
      throw fail(400, 'There must always be at least one active Admin.');
    }
    Object.assign(user, next);
    this.#save();
    return { before, after: publicUser(user) };
  }

  /**
   * An administrator changes someone's sign-in email. Never to an address another person signs in
   * with, or lists as a Checkmarx One identity (an email always counts as one). Returns {before, after}.
   */
  changeEmail(id, email, { actorPerms }) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    if (!this.canGrant(actorPerms, this.permissionsOf({ ...user, disabled: false }))) {
      throw fail(403, 'You cannot change this person: their role holds permissions you do not have.');
    }
    const address = norm(email);
    if (!EMAIL.test(address)) throw fail(400, 'Enter a valid email address.');
    const before = user.email;
    if (address === norm(before)) return { before, after: before };
    const taken = this.#state.users.find((u) => u.id !== id && (norm(u.email) === address || (u.cxoneIdentities ?? []).map(norm).includes(address)));
    if (taken) throw fail(409, 'That email address already signs in here.');
    user.email = address;
    this.#save();
    return { before, after: address };
  }

  /**
   * The Checkmarx One tenants a person works in (several tenants: src/tenancy.js). Empty means
   * the first tenant only. Super Admins (tenants.manage) work in every tenant whatever this says.
   */
  /** An Admin lets this person see the consolidated view (a per-person grant, never a role's). Returns {before, after}. */
  setConsolidated(id, on) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    const before = publicUser(user);
    user.consolidated = on === true;
    this.#save();
    return { before, after: publicUser(user) };
  }

  setTenants(id, tenantIds) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    const before = publicUser(user);
    user.tenants = [...new Set((Array.isArray(tenantIds) ? tenantIds : []).map(String).filter(Boolean))].slice(0, 100);
    this.#save();
    return { before, after: publicUser(user) };
  }

  /** A person's profile (name, language, time zone, programming languages, Impact figures, look): theirs, or an Admin's change. Returns {before, after}. */
  updateProfile(id, patch = {}) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    const before = publicUser(user);
    const profile = { ...(user.profile ?? {}), ...cleanProfile(patch) };
    if ('name' in patch) user.name = String(patch.name ?? '').trim().slice(0, 120);
    user.profile = profile;
    this.#save();
    return { before, after: publicUser(user) };
  }

  /** Set (a data: URL) or remove ('') a person's picture. */
  setAvatar(id, dataUrl) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    if (dataUrl) user.avatar = { ...parseAvatar(dataUrl), at: new Date().toISOString() };
    else delete user.avatar;
    this.#save();
    return publicUser(user);
  }

  /** A person's own branding (Settings → Your branding), already checked (cleanPersonalBranding). */
  setBranding(id, branding) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    const before = user.branding ?? null;
    user.branding = branding;
    this.#save();
    return { before, after: branding };
  }

  /** A person's picture: {type, bytes}, or null. */
  avatar(id) {
    const avatar = this.user(id)?.avatar;
    return avatar?.data ? { type: avatar.type, bytes: Buffer.from(avatar.data, 'base64'), at: avatar.at } : null;
  }

  deleteUser(id, { actorPerms, actorId = '' }) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    if (id === actorId) throw fail(400, 'You cannot remove yourself.');
    if (!this.canGrant(actorPerms, this.permissionsOf({ ...user, disabled: false }))) {
      throw fail(403, 'You cannot remove this person: their role holds permissions you do not have.');
    }
    if (user.role === 'admin' && !user.disabled && this.#activeAdmins(id) === 0) {
      throw fail(400, 'There must always be at least one active Admin.');
    }
    this.#state.users = this.#state.users.filter((u) => u.id !== id);
    this.#save({ forget: true });
    return publicUser(user);
  }

  /** Who may reset a forgotten password by email: 'everyone', 'not-admins' or 'off'. */
  passwordResetPolicy() {
    return this.#state.policy?.passwordReset ?? 'everyone';
  }

  setPasswordResetPolicy(value) {
    if (!RESET_POLICIES.includes(value)) throw fail(400, `Choose one of: ${RESET_POLICIES.join(', ')}.`);
    const before = this.passwordResetPolicy();
    this.#state.policy = { ...(this.#state.policy ?? {}), passwordReset: value };
    this.#save();
    return { before, after: value };
  }

  /** Whether everyone who signs in with a password must have two-step sign-in (an Admin's switch, off by default). */
  twoStepRequired() {
    return this.#state.policy?.twoStepRequired === true;
  }

  setTwoStepRequired(on) {
    const before = this.twoStepRequired();
    this.#state.policy = { ...(this.#state.policy ?? {}), twoStepRequired: on === true };
    this.#save();
    return { before, after: on === true };
  }

  // -------------------------------------------------------------------------
  // Single sign-on: who a person is at the identity provider (its issuer and subject), kept from their first sign-in
  // -------------------------------------------------------------------------

  /** The person linked to this account at the identity provider, or null. */
  findBySso(issuer, sub) {
    this.#fresh();
    if (!issuer || !sub) return null;
    return this.#state.users.find((u) => u.sso?.issuer === issuer && u.sso?.sub === sub) ?? null;
  }

  /** Link a person to their account at the identity provider (at their first single sign-on). */
  linkSso(id, { issuer, sub }) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    user.sso = { issuer: String(issuer), sub: String(sub), linkedAt: new Date().toISOString() };
    this.#save();
    return publicUser(user);
  }

  /** Take the link off (their account at the provider was made anew): the next single sign-on links them again. */
  unlinkSso(id) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    const had = Boolean(user.sso?.sub);
    delete user.sso;
    if (had) this.#save();
    return had;
  }

  /** Take every link off (the identity provider was changed): how many there were. */
  clearSsoLinks() {
    const linked = this.#state.users.filter((u) => u.sso?.sub);
    for (const user of linked) delete user.sso;
    if (linked.length) this.#save();
    return linked.length;
  }

  /** The email RESET_TWO_STEP was last used for ('' once the server has started without the variable). */
  twoStepResetFor() {
    return this.#state.policy?.twoStepResetFor ?? '';
  }

  noteTwoStepResetFor(email) {
    const value = norm(email);
    if (this.twoStepResetFor() === value) return;
    this.#state.policy = { ...(this.#state.policy ?? {}), twoStepResetFor: value };
    this.#save();
  }

  /** Single sign-on as saved (src/oidc.js), client secret included: for the server only, never sent to a browser. */
  sso() {
    this.#fresh();
    return this.#state.policy?.sso ?? storedSso();
  }

  /** Save single sign-on settings already checked (mergeSso). A client secret replaced or taken out leaves no last good copy holding it. */
  setSso(next) {
    const before = this.sso();
    this.#state.policy = { ...(this.#state.policy ?? {}), sso: storedSso(next) };
    this.#save({ forget: Boolean(before.clientSecret) && before.clientSecret !== next.clientSecret });
    return { before, after: this.sso() };
  }

  // -------------------------------------------------------------------------
  // Two-step sign-in (src/mfa.js): the secret sits with the person, recovery codes as hashes
  // -------------------------------------------------------------------------

  /** Turn it on, once a first code has proved the authenticator app holds the secret. `step`: that code's, so it is not used twice. */
  enableTwoStep(id, secret, { step = 0, recovery = [] } = {}) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    user.mfa = { secret, enabledAt: new Date().toISOString(), lastStep: step, recovery: [...recovery] };
    this.#save();
    return publicUser(user);
  }

  /** Take it off (the person's own choice, or an Admin's reset). Nothing of the secret stays, not in the last good copy either. */
  resetTwoStep(id) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    const had = Boolean(user.mfa?.secret);
    delete user.mfa;
    if (had) this.#save({ forget: true });
    return had;
  }

  /** New recovery codes (their hashes) in place of the ones before. */
  setRecoveryCodes(id, recovery) {
    const user = this.user(id);
    if (!user?.mfa?.secret) throw fail(400, 'Two-step sign-in is not on.');
    user.mfa.recovery = [...recovery];
    this.#save({ forget: true });
    return publicUser(user);
  }

  /**
   * Check a code from the authenticator app, or (unless `recovery` is false) a recovery code, which is
   * then gone. Returns { kind: 'code' | 'recovery', left }. A wrong one throws 401 and counts as a wrong
   * password does: five in a row lock the account for a quarter of an hour (423 while it is locked).
   */
  checkTwoStep(id, typed, { now = Date.now(), recovery = true } = {}) {
    const user = this.user(id);
    if (!user?.mfa?.secret) throw fail(400, 'Two-step sign-in is not on.');
    if (user.lockedUntil > now) {
      throw fail(423, `Too many failed attempts: try again after ${new Date(user.lockedUntil).toLocaleTimeString()}, or ask an administrator.`, { userId: user.id });
    }
    const mfa = user.mfa;
    if (typedCode(typed)) {
      const step = matchTotp(mfa.secret, typed, { now, after: mfa.lastStep ?? 0 });
      if (step) {
        mfa.lastStep = step;
        this.#save();
        return { kind: 'code', left: (mfa.recovery ?? []).length };
      }
    } else if (recovery && typedRecoveryCode(typed)) {
      const hash = Buffer.from(recoveryHash(user.id, typed));
      const index = (mfa.recovery ?? []).findIndex((kept) => kept.length === hash.length && timingSafeEqual(Buffer.from(kept), hash));
      if (index >= 0) {
        mfa.recovery.splice(index, 1);
        // The used code is gone for good: the last good copy does not keep it either.
        this.#save({ forget: true });
        return { kind: 'recovery', left: mfa.recovery.length };
      }
    }
    user.failedLogins = (user.failedLogins ?? 0) + 1;
    if (user.failedLogins >= MAX_FAILED) {
      user.lockedUntil = now + LOCK_MS;
      user.failedLogins = 0;
    }
    this.#save();
    throw fail(401, 'That code is not right.', { userId: user.id, locked: user.lockedUntil > now });
  }

  /** Whether `password` is this person's current one (a reset may not choose it again). */
  async isCurrentPassword(id, password) {
    const user = this.user(id);
    return Boolean(user?.passwordHash) && checkPassword(password, user.passwordHash);
  }

  /** Set a password. An administrator's reset makes the user choose a new one at next sign-in. */
  async setPassword(id, password, { mustChange = false, actorPerms = null } = {}) {
    const user = this.user(id);
    if (!user) throw fail(404, 'No such user.');
    if (actorPerms && !this.canGrant(actorPerms, this.permissionsOf({ ...user, disabled: false }))) {
      throw fail(403, 'You cannot reset this person\'s password: their role holds permissions you do not have.');
    }
    const problem = passwordProblem(password);
    if (problem) throw fail(400, problem);
    user.passwordHash = await hashPassword(password);
    user.mustChangePassword = mustChange;
    user.failedLogins = 0;
    user.lockedUntil = 0;
    this.#save({ forget: true });
    return publicUser(user);
  }

  /**
   * Check an email and password. Returns the user, or throws 401 (same message
   * whether the account exists or not) / 423 when locked after repeated failures.
   * `more(user)`: true when a second step follows, so the sign-in is not recorded yet.
   */
  async signIn(email, password, now = Date.now(), { more = () => false } = {}) {
    const user = this.findByEmail(email);
    const ok = await checkPassword(password, user?.passwordHash);
    if (!user || !user.passwordHash) throw fail(401, 'Wrong email or password.');
    if (user.lockedUntil > now) {
      // Only someone who knows the password learns the account is locked: to anyone
      // else a locked account looks like any wrong password, so nothing gives it away.
      if (!ok) throw fail(401, 'Wrong email or password.', { userId: user.id, locked: true });
      throw fail(423, `Too many failed attempts: try again after ${new Date(user.lockedUntil).toLocaleTimeString()}, or ask an administrator.`, { userId: user.id });
    }
    if (!ok) {
      user.failedLogins = (user.failedLogins ?? 0) + 1;
      if (user.failedLogins >= MAX_FAILED) {
        user.lockedUntil = now + LOCK_MS;
        user.failedLogins = 0;
      }
      this.#save();
      throw fail(401, 'Wrong email or password.', { userId: user.id, locked: user.lockedUntil > now });
    }
    if (user.disabled) throw fail(403, 'This account is disabled. Ask an administrator.', { userId: user.id });
    // `more`: the password is right and something still stands between this person and a session (their
    // two-step code): they have not signed in yet, and wrong attempts keep counting until they have.
    if (!more(user)) this.recordSignIn(user, now);
    return user;
  }

  recordSignIn(user, now = Date.now()) {
    user.failedLogins = 0;
    user.lockedUntil = 0;
    user.lastLoginAt = new Date(now).toISOString();
    this.#save();
  }

  // -------------------------------------------------------------------------
  // Roles
  // -------------------------------------------------------------------------

  /** Create (no id) or change a role. Returns {before, after}. */
  saveRole(id, { name, description = '', permissions }, { actorPerms }) {
    const existing = id ? this.#role(id) : null;
    if (id && !existing) throw fail(404, 'No such role.');
    if (existing?.locked) throw fail(400, `${existing.name} always holds every permission and cannot be changed.`);
    const perms = validPermissions(permissions);
    if (perms.some((p) => ADMIN_ROLE_ONLY.includes(p))) throw fail(400, `Only the Admin role can ${perms.includes('reports.delete') ? 'delete reports' : 'hold that permission'}.`);
    if (!this.canGrant(actorPerms, perms)) throw fail(403, 'A role cannot hold permissions you do not have yourself.');
    if (existing && !this.canGrant(actorPerms, existing.permissions)) {
      throw fail(403, `You cannot change "${existing.name}": it holds permissions you do not have.`);
    }
    const label = String(name ?? existing?.name ?? '').trim().slice(0, 60);
    if (!label) throw fail(400, 'Give the role a name.');
    if (Object.entries(this.#state.roles).some(([rid, r]) => rid !== id && norm(r.name) === norm(label))) {
      throw fail(409, `A role called "${label}" already exists.`);
    }
    const roleId = id || `role-${randomUUID().slice(0, 8)}`;
    const before = existing ? { id: roleId, ...existing } : null;
    this.#state.roles[roleId] = {
      ...(existing ?? { builtin: false }),
      name: existing?.locked ? existing.name : label,
      description: String(description ?? '').trim().slice(0, 300),
      permissions: perms,
    };
    this.#save();
    return { before, after: { id: roleId, ...this.#state.roles[roleId] } };
  }

  deleteRole(id, { actorPerms }) {
    const role = this.#role(id);
    if (!role) throw fail(404, 'No such role.');
    if (role.builtin) throw fail(400, `${role.name} is built in and cannot be removed.`);
    if (!this.canGrant(actorPerms, role.permissions)) throw fail(403, `You cannot remove "${role.name}": it holds permissions you do not have.`);
    const holders = this.#state.users.filter((u) => u.role === id).length;
    if (holders) throw fail(400, `${holders} user(s) still have "${role.name}". Give them another role first.`);
    delete this.#state.roles[id];
    this.#save();
    return { id, ...role };
  }
}

function validPermissions(list) {
  return [...new Set((Array.isArray(list) ? list : []).filter((p) => PERMISSION_IDS.includes(p)))];
}

/** What a role other than Admin may hold: known permissions, never an Admin-role-only one. */
function rolePermissions(list) {
  return validPermissions(list).filter((p) => !ADMIN_ROLE_ONLY.includes(p));
}

/**
 * MZ-01.00.63, once, on roles an older version saved: the Cx Credits Calculator is no longer
 * behind an activation code, so the built-in Security Analyst role stops holding it (an Admin
 * ticks it for whoever should); and every role may now save, schedule and rescan tracked reports,
 * while deleting them is the Admin role's alone.
 */
const ROLES_1_0_63 = 'roles-1.0.63';
function migrateRoles1063(state) {
  const analyst = state.roles.analyst;
  if (analyst) analyst.permissions = analyst.permissions.filter((p) => p !== 'projections.use');
  for (const role of Object.values(state.roles)) {
    if (role.locked) continue;
    role.permissions = [...new Set([...role.permissions, 'reports.view', 'reports.remind', 'reports.manage'])];
  }
}

/**
 * Govern (beta), once, on roles an older version saved: the built-in Security Analyst sees Govern and may ask for
 * credits, the built-in User may ask for credits (their own requests and usage only). Roles made by people are
 * left as they are; the new Security Champion role comes with its defaults.
 */
const ROLES_GOVERN = 'roles-govern';
function migrateRolesGovern(state) {
  const add = (role, perms) => role && !role.locked && (role.permissions = [...new Set([...role.permissions, ...perms])]);
  add(state.roles.analyst, ['govern.view', 'govern.request']);
  add(state.roles.user, ['govern.request']);
}

/**
 * MZ-01.01.09, once, on roles an older version saved: Labs and each item in it got permissions of their own. Every
 * role keeps what it could use before: Beta features gave every Labs item; Fetch findings the Status board; a Govern
 * permission Govern; and the role of anyone an Admin ticked for the consolidated view keeps it for them.
 */
const ROLES_LABS = 'roles-labs';
/**
 * Labs → Scan limits (MZ-01.01.39), once, on roles an older version saved: the built-in Security Analyst sees it,
 * as on a new installation (changing the limits stays the Admin's: Scan limits: manage).
 */
const ROLES_SCAN_LIMITS = 'roles-scan-limits';
function migrateRolesScanLimits(state) {
  const analyst = state.roles.analyst;
  if (analyst && !analyst.locked && Array.isArray(analyst.permissions)) analyst.permissions = [...new Set([...analyst.permissions, 'labs.view', 'labs.scanLimits'])];
}
export const LABS_ITEM_PERMISSIONS = ['labs.codeAuthors', 'labs.identityMatching', 'labs.fusionResults', 'labs.faeFlush', 'labs.statusBoard', 'labs.consolidated', 'labs.govern', 'labs.scanLimits', 'labs.valueMap'];
function migrateRolesLabs(state) {
  const ticked = new Set(state.users.filter((u) => u.consolidated === true).map((u) => u.role));
  for (const [id, role] of Object.entries(state.roles)) {
    if (role.locked) continue;
    const held = new Set(role.permissions);
    const add = new Set();
    if (held.has('beta.use')) LABS_ITEM_PERMISSIONS.forEach((p) => add.add(p));
    if (held.has('findings.fetch')) add.add('labs.statusBoard');
    if ([...held].some((p) => p.startsWith('govern.'))) add.add('labs.govern');
    if (ticked.has(id)) add.add('labs.consolidated');
    if (add.size) role.permissions = [...new Set([...role.permissions, 'labs.view', ...add])];
  }
}

/** Client ids every API key signs in through: an identity that is one of them would let any key holder in. */
const SHARED_CLIENTS = new Set(['ast-app']);

function cleanAliases(list) {
  const values = Array.isArray(list) ? list : String(list ?? '').split(/[\n,]+/);
  const aliases = [...new Set(values.map(norm).filter(Boolean))].slice(0, 20);
  if (aliases.some((a) => SHARED_CLIENTS.has(a))) {
    throw fail(400, 'ast-app is the client every Checkmarx One API key signs in through, so it names no one: list the person\'s username or email instead.');
  }
  return aliases;
}

// ---------------------------------------------------------------------------
// Each person's own profile: language, time zone, programming languages and picture.
// ---------------------------------------------------------------------------

export const PROFILE_LANGUAGES = ['en', 'ja', 'zh-TW', 'zh-CN', 'ko', 'es', 'pt-BR', 'de', 'fr', 'ar', 'vi', 'th', 'ms', 'id', 'he'];
export const PROGRAMMING_LANGUAGES = [
  'Apex', 'C', 'C++', 'C#', 'COBOL', 'Dart', 'Go', 'Groovy', 'Java', 'JavaScript', 'Kotlin', 'Objective-C', 'Perl', 'PHP',
  'PL/SQL', 'Python', 'Ruby', 'Rust', 'Scala', 'Swift', 'TypeScript', 'VB.NET', 'Infrastructure as code',
];
const AVATAR_TYPES = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
export const AVATAR_MAX_BYTES = 200 * 1024;

/** An IANA time zone this server knows ("Asia/Tokyo"), or ''. */
export function validTimeZone(zone) {
  const text = String(zone ?? '').trim();
  if (!text || text.length > 64) return '';
  try {
    return new Intl.DateTimeFormat('en', { timeZone: text }).resolvedOptions().timeZone;
  } catch {
    return '';
  }
}

/** The profile fields of `patch` that are valid; anything else is refused with a reason. */
const PERSONAL_IMPACT = { currency: '', hourlyRate: null, creditPrice: null, triageMinutes: null, fixMinutes: null };

/** One person's Impact figures: each one empty (the organisation's) or checked as Settings checks it. */
export function cleanPersonalImpact(input = {}) {
  const out = { ...PERSONAL_IMPACT };
  if (!input || typeof input !== 'object') return out;
  const currency = validCurrency(input.currency);
  if (input.currency && !currency) throw fail(400, `"${String(input.currency).slice(0, 8)}" is not a currency this server knows.`);
  out.currency = currency;
  for (const [key, min, max, whole] of [['hourlyRate', 0, 1_000_000, false], ['creditPrice', 0, 1_000_000, false], ['triageMinutes', 1, 10_000, true], ['fixMinutes', 1, 10_000, true]]) {
    if (input[key] === null || input[key] === undefined || input[key] === '') continue;
    const n = Number(input[key]);
    if (!Number.isFinite(n) || n < min || n > max) throw fail(400, whole ? 'Minutes must be a whole number from 1 to 10000.' : 'An hourly cost or a credit price must be a number from 0 to 1000000.');
    out[key] = whole ? Math.round(n) : Math.round(n * 100) / 100;
  }
  return out;
}

/** How a person sees the app: the look (empty: the organisation's), light or dark, and the next-gen look's accent. */
export const LOOKS = ALL_LOOKS;
export const THEMES = ['auto', 'light', 'dark'];
export const ACCENTS = Object.keys(NEXTGEN_ACCENTS);

/** { fusion, last }: each a #rrggbb colour, or '' for the look's own. */
export function cleanScanColours(value) {
  const one = (v) => (/^#[0-9a-f]{6}$/i.test(String(v ?? '')) ? String(v).toLowerCase() : '');
  return { fusion: one(value?.fusion), last: one(value?.last) };
}

export function cleanProfile(patch = {}) {
  const out = {};
  if ('look' in patch) out.look = LOOKS.includes(patch.look) ? patch.look : '';
  if ('theme' in patch) out.theme = THEMES.includes(patch.theme) ? patch.theme : 'auto';
  if ('accent' in patch) out.accent = ACCENTS.includes(patch.accent) ? patch.accent : 'indigo';
  // Their own colours for Fusion and LAST scans ('' each: the look's gold and pink).
  if ('scanColours' in patch) out.scanColours = cleanScanColours(patch.scanColours);
  if ('language' in patch) {
    if (patch.language && !PROFILE_LANGUAGES.includes(patch.language)) throw fail(400, 'That language is not available.');
    out.language = patch.language || '';
  }
  if ('timeZone' in patch) {
    const zone = validTimeZone(patch.timeZone);
    if (patch.timeZone && !zone) throw fail(400, `"${String(patch.timeZone).slice(0, 64)}" is not a time zone this server knows.`);
    out.timeZone = zone;
  }
  if ('timeZoneAuto' in patch) out.timeZoneAuto = patch.timeZoneAuto !== false;
  // Their own Impact figures: currency, hourly cost, credit price and minutes ('' / null: the organisation's).
  if ('impact' in patch) out.impact = cleanPersonalImpact(patch.impact);
  if ('programmingLanguages' in patch) {
    const list = Array.isArray(patch.programmingLanguages) ? patch.programmingLanguages : [];
    const unknown = list.filter((l) => !PROGRAMMING_LANGUAGES.includes(l));
    if (unknown.length) throw fail(400, `Unknown programming language: ${String(unknown[0]).slice(0, 40)}.`);
    out.programmingLanguages = PROGRAMMING_LANGUAGES.filter((l) => list.includes(l));
  }
  return out;
}

/** A picture sent as a data: URL: PNG, JPEG or WebP (checked by its first bytes), at most 200 KB. */
export function parseAvatar(dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl ?? ''));
  if (!match) throw fail(400, 'Choose a PNG, JPEG or WebP picture.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > AVATAR_MAX_BYTES) throw fail(413, 'That picture is too large (at most 200 KB).');
  const magic = AVATAR_TYPES[match[1]];
  if (bytes.length < 12 || magic.some((b, i) => bytes[i] !== b) || (match[1] === 'image/webp' && bytes.toString('latin1', 8, 12) !== 'WEBP')) {
    throw fail(400, 'That file is not the picture it claims to be.');
  }
  return { type: match[1], data: bytes.toString('base64') };
}

/** A user as the browser may see them: never the password hash. */
export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name ?? '',
    role: user.role,
    cxoneIdentities: user.cxoneIdentities ?? [],
    tenants: user.tenants ?? [],
    consolidated: Boolean(user.consolidated),
    hasPassword: Boolean(user.passwordHash),
    // Two-step sign-in: on or off, and since when. Never the secret or the recovery codes.
    twoStep: Boolean(user.mfa?.secret),
    twoStepSince: user.mfa?.secret ? user.mfa.enabledAt ?? '' : '',
    // Linked to an account at the identity provider by their first single sign-on (never which one).
    ssoLinked: Boolean(user.sso?.sub),
    mustChangePassword: Boolean(user.mustChangePassword),
    disabled: Boolean(user.disabled),
    locked: (user.lockedUntil ?? 0) > Date.now(),
    createdAt: user.createdAt ?? '',
    lastLoginAt: user.lastLoginAt ?? '',
    profile: {
      language: user.profile?.language ?? '',
      timeZone: user.profile?.timeZone ?? '',
      timeZoneAuto: user.profile?.timeZoneAuto !== false,
      programmingLanguages: user.profile?.programmingLanguages ?? [],
      impact: { ...PERSONAL_IMPACT, ...(user.profile?.impact ?? {}) },
      look: user.profile?.look ?? '',
      theme: user.profile?.theme ?? 'auto',
      accent: user.profile?.accent ?? 'indigo',
      scanColours: cleanScanColours(user.profile?.scanColours),
    },
    // The picture itself is fetched on its own (GET /api/users/:id/avatar?v=avatarAt).
    avatarAt: user.avatar?.at ?? '',
  };
}
