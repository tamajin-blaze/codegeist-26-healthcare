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
export function pendingTransition(status, visit) {
    const lastEvent = visit?.history?.at(-1)?.event;
    const row = PENDING.find(([event, from]) => event === lastEvent && from === status);
    return row ? row[2] : null;
}

// ---------------------------------------------------------------------------
// panelMode(status, visit) -> { mode, transition? }
//
//   mode           when                                   panel shows
//   'notVisit'     unknown status, or no visit data       "This panel works on Visit work items"
//                  outside Registered
//   'retry'        saved, but the transition didn't run   Retry button (transition = name)
//   'intake'       Registered, no intake yet              Intake form
//   'triage'       Triaged with a triage result           Score, route, flags, Confirm referral
//   'referred'     Referred with at least one referral    Brief, Re-triage, Start consultation
//   'consultation' In Consultation                        Brief, Add finding, Refer onward, Close
//   'done'         Done                                   Brief, read-only
//   'incomplete'   right status, but data it needs is     Warning, no buttons
//                  missing (e.g. Triaged without triage)
//
// `visit` is null when the work item has no property yet.
// ---------------------------------------------------------------------------
export function panelMode(status, visit) {
    if (!Object.values(STATUS).includes(status)) return { mode: 'notVisit' };

    // Only a Registered visit may have no property (reception hasn't saved the
    // intake yet). A Task or Bug that happens to be "Done" lands here too.
    if (!visit && status !== STATUS.REGISTERED) return { mode: 'notVisit' };

    const transition = pendingTransition(status, visit);
    if (transition) return { mode: 'retry', transition };

    switch (status) {
        case STATUS.REGISTERED:
            return { mode: 'intake' };
        case STATUS.TRIAGED:
            return visit.triage ? { mode: 'triage' } : { mode: 'incomplete' };
        case STATUS.REFERRED:
            return visit.referrals?.length > 0 ? { mode: 'referred' } : { mode: 'incomplete' };
        case STATUS.IN_CONSULTATION:
            return { mode: 'consultation' };
        case STATUS.DONE:
            return { mode: 'done' };
        default:
            return { mode: 'notVisit' };   // unreachable: all statuses handled above
    }
}
