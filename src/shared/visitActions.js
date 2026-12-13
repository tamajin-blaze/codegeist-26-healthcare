// src/shared/visitActions.js : what each panel button does to the visit data
//
// Every function here takes the current visit and returns a NEW visit
// (spread copies, never changing the old one), with the matching history
// event logged. The panel then saves the result with saveVisit() and moves
// the Jira status. Keeping these steps here, as plain functions, means the
// data rules from the SOP's "Field rules" table are tested in Node:
//   - vitals are numbers, never strings; an empty box becomes undefined, not 0
//   - allergies are lowercase strings; [] when none
//   - notes are capped at 500 characters, findings at 50 per visit
//   - finding text is 1 to 500 characters
//   - afterReferral = referrals.length at the moment a finding is written
//   - a referral records the rules' suggestion and whether the nurse overrode it
//   - a less urgent route than suggested, with red flags, needs a reason (max 200)
//
// Error messages thrown here are shown in the panel, so they never include
// patient content (no names, notes or finding text).

import { emptyVisit, stamp, logEvent } from './visit.js';
import { evaluate, ROUTES, routePriority } from './rules.js';

export const MAX_NOTES_CHARS = 500;
export const MAX_OVERRIDE_REASON_CHARS = 200;
export const MAX_FINDING_CHARS = 500;
export const MAX_FINDINGS = 50;
export const SEXES = Object.freeze(['M', 'F', 'Other']);

// ---------------------------------------------------------------------------
// Form value helpers. Form values arrive as strings (or, for a Select, as an
// option object like { label: 'F', value: 'F' }).
// ---------------------------------------------------------------------------

// Trimmed text, or undefined when blank.
function text(value) {
    const s = typeof value === 'string' ? value.trim() : '';
    return s === '' ? undefined : s;
}

// A number, or undefined when blank or not a number.
// Number('') is 0, which would record a heart rate of 0, so blank is checked
// first. Number('abc') is NaN; JSON would save NaN as null, so that becomes
// undefined too. Number.isFinite also rejects Infinity.
export function toNumber(value) {
    if (value == null) return undefined;          // null or undefined
    const s = String(value).trim();
    if (s === '') return undefined;
    const n = Number(s);
    return Number.isFinite(n) ? n : undefined;
}

// The value inside a Select option ({ label, value }), or the plain value.
function optionValue(value) {
    return value !== null && typeof value === 'object' ? value.value : value;
}

// "Aspirin, CODEINE , ,aspirin" -> ['aspirin', 'codeine'] (lowercase, trimmed,
// no blanks, no duplicates).
export function parseAllergies(value) {
    if (typeof value !== 'string') return [];
    const list = value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    return [...new Set(list)];
}

// ---------------------------------------------------------------------------
// toIntake(formData) -> intake fields (without by/at; withIntake adds those)
// ---------------------------------------------------------------------------
export function toIntake(data = {}) {
    // Only keep vitals that were actually entered, so the saved object has no
    // keys with undefined values.
    const vitals = {};
    for (const key of ['hr', 'sbp', 'spo2', 'temp', 'rr']) {
        const n = toNumber(data[key]);
        if (n !== undefined) vitals[key] = n;
    }

    const sex = optionValue(data.sex);

    return {
        name: text(data.name),
        age: toNumber(data.age),
        sex: SEXES.includes(sex) ? sex : undefined,
        complaint: text(data.complaint),
        vitals,
        allergies: parseAllergies(data.allergies),
        notes: text(data.notes)?.slice(0, MAX_NOTES_CHARS),
    };
}

// ---------------------------------------------------------------------------
// One function per button. `user` is the result of getMe().
// ---------------------------------------------------------------------------

// BACKFILL: a Visit can be moved on the Jira board before its data is
// recorded (e.g. dragged to Referred with no intake). The panel then lets
// staff record the missing step WITHOUT moving the status again. Those
// history entries get `backfill: true`, so workflow.js never mistakes them
// for a step whose status change failed and needs a retry.
const backfillExtra = (options) => (options?.backfill ? { backfill: true } : {});

// Save intake (Registered, or later as a backfill): store the intake, run
// the rules, log intake_saved.
export function withIntake(visit, intakeFields, user, options = {}) {
    const stamped = { ...intakeFields, ...stamp(user) };
    const triage = { ...evaluate(stamped), at: stamped.at };
    return logEvent({ ...(visit ?? emptyVisit()), intake: stamped, triage }, 'intake_saved', user,
        backfillExtra(options));
}

// Re-triage (Referred), or run a missing triage as a backfill: run the rules
// again on the saved intake.
export function withRetriage(visit, user, options = {}) {
    const triage = { ...evaluate(visit.intake), at: stamp(user).at };
    return logEvent({ ...visit, triage }, 'retriaged', user, backfillExtra(options));
}

// needsOverrideReason(visit, route) -> true when the nurse must explain the
// choice: the chosen route is LESS urgent than the rules' suggestion
// (routePriority) AND triage raised at least one red flag. The suggestion and
// flags come from the visit's triage, for both Confirm referral and Refer
// onward. The panel uses this to show the reason box; withReferral enforces it.
export function needsOverrideReason(visit, route) {
    const suggested = visit?.triage?.route;
    const flags = visit?.triage?.redFlags ?? [];
    return Boolean(suggested)
        && flags.length > 0
        && routePriority(route) < routePriority(suggested);
}

// Confirm referral (Triaged) and Refer onward (In Consultation).
// overrideReason: required (1 to 200 characters) when needsOverrideReason();
// stored as referral.overrideReason whenever one is given.
export function withReferral(visit, route, user, overrideReason, options = {}) {
    if (!ROUTES.includes(route)) {
        throw new Error(`Choose a route from the list (got "${route}")`);
    }
    const reason = text(overrideReason);
    if (needsOverrideReason(visit, route) && !reason) {
        throw new Error('This route is less urgent than the rules suggest and there are red flags: give a reason');
    }
    if (reason && reason.length > MAX_OVERRIDE_REASON_CHARS) {
        throw new Error(`Keep the reason to ${MAX_OVERRIDE_REASON_CHARS} characters or fewer`);
    }

    const suggested = visit.triage?.route ?? null;
    const referral = {
        route,
        suggested,
        overridden: route !== suggested,
        // Spread an empty object when there's no reason, so the saved
        // referral has no overrideReason key at all (rather than undefined).
        ...(reason ? { overrideReason: reason } : {}),
        ...stamp(user),
    };
    return logEvent({ ...visit, referrals: [...visit.referrals, referral] }, 'referral_confirmed', user,
        backfillExtra(options));
}

// Start consultation (Referred).
export function withConsultationStarted(visit, user) {
    return logEvent(visit, 'consultation_started', user);
}

// Add finding (In Consultation). `stop` is where the finding was made.
export function withFinding(visit, { stop, text: findingText } = {}, user) {
    const cleanStop = text(stop);
    const cleanText = text(findingText);
    if (!cleanStop) throw new Error('A finding needs a stop (where it was made)');
    if (!cleanText) throw new Error('A finding needs some text');
    if (cleanText.length > MAX_FINDING_CHARS) {
        throw new Error(`Keep a finding to ${MAX_FINDING_CHARS} characters or fewer (this one has ${cleanText.length})`);
    }
    if (visit.findings.length >= MAX_FINDINGS) {
        throw new Error(`This visit already has ${MAX_FINDINGS} findings, the limit`);
    }
    const finding = {
        stop: cleanStop,
        text: cleanText,
        afterReferral: visit.referrals.length,
        ...stamp(user),
    };
    return logEvent({ ...visit, findings: [...visit.findings, finding] }, 'finding_added', user);
}

// Close visit (In Consultation).
export function withClosed(visit, user) {
    return logEvent(visit, 'closed', user);
}

// ---------------------------------------------------------------------------
// Lost-update guard
//
// The panel saves the WHOLE visit. If something else (Rovo's
// add-visit-finding, another person's panel) saved the visit after this
// panel loaded it, saving our older copy would silently erase that change.
// So before saving, the panel re-reads the visit and compares versions.
//
// Every change appends one history entry, so "same number of entries and the
// same last entry" means nobody else has saved in between.
// ---------------------------------------------------------------------------
export function sameVisitVersion(loaded, current) {
    if (!loaded || !current) return !loaded && !current;   // both missing = same
    const a = loaded.history ?? [];
    const b = current.history ?? [];
    if (a.length !== b.length) return false;
    const lastA = a.at(-1);
    const lastB = b.at(-1);
    return lastA?.event === lastB?.event && lastA?.at === lastB?.at;
}

export const STALE_VISIT_MESSAGE =
    'This visit was changed somewhere else (for example a finding added through Rovo) after the panel loaded it. ' +
    'Nothing was saved. The panel has reloaded the latest version; please do that step again.';
