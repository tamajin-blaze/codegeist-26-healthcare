// src/shared/workflow.js : the Visit workflow and the panel's state machine
//
// Status and transition names must match the README exactly: the app looks
// transitions up by NAME, because their ids differ on every Jira site.
//
// panelMode(status, visit) is SOP 5.10's state machine table as a plain
// function, so it can be tested in Node. The panel (panel.jsx) only draws
// whatever mode this returns.
//
// Like everything in src/shared/, no Forge imports here.

export const STATUS = Object.freeze({
    REGISTERED: 'Registered',
    TRIAGED: 'Triaged',
    REFERRED: 'Referred',
    IN_CONSULTATION: 'In Consultation',
    DONE: 'Done',
});

export const TRANSITION = Object.freeze({
    SAVE_INTAKE: 'Registered-to-Triaged',
    CONFIRM_REFERRAL: 'Triaged-to-Referred',
    RETRIAGE: 'Referred-to-Triaged',
    START_CONSULTATION: 'Referred-to-InConsultation',
    REFER_ONWARD: 'InConsultation-to-Referred',
    CLOSE: 'InConsultation-to-Done',
});

// ---------------------------------------------------------------------------
// Retrying a failed transition
//
// Every button saves the visit property FIRST and transitions SECOND. If the
// transition fails, the data is safe but the status didn't move. We can spot
// that afterwards: the last history event says what the user just did, and
// the status is still the one it should have moved away from.
//
// Each row: [last history event, status we're still in, transition to retry]
// ---------------------------------------------------------------------------
const PENDING = [
    ['intake_saved',         STATUS.REGISTERED,      TRANSITION.SAVE_INTAKE],
    ['referral_confirmed',   STATUS.TRIAGED,         TRANSITION.CONFIRM_REFERRAL],
    ['retriaged',            STATUS.REFERRED,        TRANSITION.RETRIAGE],
    ['consultation_started', STATUS.REFERRED,        TRANSITION.START_CONSULTATION],
    ['referral_confirmed',   STATUS.IN_CONSULTATION, TRANSITION.REFER_ONWARD],
    ['closed',               STATUS.IN_CONSULTATION, TRANSITION.CLOSE],
];

// pendingTransition(status, visit) -> transition name to retry, or null.
//
// A BACKFILL entry (see visitActions.js) is a step recorded on purpose
// WITHOUT a status change, because the card had already been moved on the
// board. Those must never look like a failed transition, so we skip them.
// Example: a backfilled referral_confirmed while In Consultation would
// otherwise match the REFER_ONWARD row and offer a wrong "Retry".
export function pendingTransition(status, visit) {
    const last = visit?.history?.at(-1);
    if (!last || last.backfill === true) return null;
    const row = PENDING.find(([event, from]) => event === last.event && from === status);
    return row ? row[2] : null;
}

// Only work items of this type get the workflow. Everything else (Task, Bug,
// ...) gets a one-line "this panel works on Visit work items" message.
export const VISIT_TYPE = 'Visit';

// Shown when a project has no Visit work type. jira.js throws it from
// getVisitTypeId(); one copy here so the page and the tests share it.
export const NO_VISIT_TYPE_MESSAGE = 'This project has no Visit work type. Add it first (README step 3).';

// ---------------------------------------------------------------------------
// panelMode(status, visit, issueType) -> { mode, transition?, backfill?, missing? }
//
//   mode             when                                     panel shows
//   'notVisit'       work item type is not Visit              "This panel works on Visit work items"
//   'unknownStatus'  a Visit in a status not in STATUS        warning, no buttons
//   'closedNoIntake' Done, and no intake was ever recorded    "Closed without an intake record."
//   'retry'          saved, but the transition didn't run     Retry button (transition = name)
//   'intake'         no intake yet                            Intake form
//   'runTriage'      intake saved, but no triage result       "Run triage" button
//   'triage'         Triaged (or later) with no referral yet  Score, route, flags, Confirm referral
//   'referred'       Referred with at least one referral      Brief, Re-triage, Start consultation
//   'consultation'   In Consultation with a referral          Brief, Add finding, Refer onward, Close
//   'done'           Done with an intake                      Brief, read-only
//
// BACKFILL: someone can drag a Visit card on the board before the data for
// the earlier steps was recorded. Then `backfill: true` and `missing` say
// which step is missing ('intake' | 'triage' | 'referral'). The panel shows
// the form for that step plus backfillMessage(), and saves WITHOUT moving
// the status (it is already past that step). Once the gap is filled, the
// next call returns the normal mode for the current status.
//
// `visit` is null when the work item has no property yet.
// ---------------------------------------------------------------------------
export function panelMode(status, visit, issueType) {
    if (issueType !== VISIT_TYPE) return { mode: 'notVisit' };
    if (!Object.values(STATUS).includes(status)) return { mode: 'unknownStatus' };

    const pastRegistered = status !== STATUS.REGISTERED;

    // 1. No intake. (`?.` covers visit === null: no property at all.)
    if (!visit?.intake) {
        if (status === STATUS.DONE) return { mode: 'closedNoIntake' };
        return pastRegistered
            ? { mode: 'intake', backfill: true, missing: 'intake' }
            : { mode: 'intake', backfill: false };
    }

    // 2. A step saved but its transition failed? (Needs an intake, so it
    //    comes after step 1; backfill entries never count, see above.)
    const transition = pendingTransition(status, visit);
    if (transition) return { mode: 'retry', transition };

    // 3. Done is read-only even if later steps are missing: the brief just
    //    shows what was recorded.
    if (status === STATUS.DONE) return { mode: 'done' };
    if (status === STATUS.REGISTERED) return { mode: 'intake', backfill: false };

    // 4. Past Registered: fill gaps in order, intake -> triage -> referral.
    if (!visit.triage) return { mode: 'runTriage', backfill: true, missing: 'triage' };

    const hasReferral = visit.referrals?.length > 0;
    switch (status) {
        case STATUS.TRIAGED:
            // Confirm referral is the normal next step here, not a backfill.
            return { mode: 'triage' };
        case STATUS.REFERRED:
            return hasReferral ? { mode: 'referred' } : { mode: 'triage', backfill: true, missing: 'referral' };
        case STATUS.IN_CONSULTATION:
            return hasReferral ? { mode: 'consultation' } : { mode: 'triage', backfill: true, missing: 'referral' };
        default:
            return { mode: 'unknownStatus' };   // unreachable: all statuses handled above
    }
}

// backfillMessage(missing, status) -> the text above a backfill form.
const BACKFILL_ACTION = Object.freeze({
    intake: ['intake', 'record the intake'],
    triage: ['triage result', 'run triage'],
    referral: ['referral', 'confirm the referral'],
});

export function backfillMessage(missing, status) {
    const [what, todo] = BACKFILL_ACTION[missing] ?? ['data', 'fill it in'];
    return `No ${what} recorded for this visit yet. It was moved to ${status} on the board; ${todo} to continue.`;
}
