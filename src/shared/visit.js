

export const PROPERTY_KEY = 'visit';  // name of the property on the Jira work item

export function emptyVisit() {
    return {
        schemaVersion: 1, synthetic: false, intake: null,
        triage: null, referrals: [], findings: [], history: [],
    }
};

export function stamp(user) {
    // Writes are strict: every history entry must say who did it. Without a
    // real accountId we throw instead of saving an entry with no author.
    // (`?.` means a missing user also lands here instead of crashing on `.accountId`.)
    const accountId = user?.accountId;
    if (typeof accountId !== 'string' || accountId === '') {
        throw new TypeError('stamp(user): user.accountId must be a non-empty string');
    }

    return {
        // displayName is just a label (Forge context doesn't include it), so it
        // may be missing. Use null, not undefined: JSON.stringify drops keys whose
        // value is undefined, so the saved entry would lose its `name` field.
        by: { accountId, name: user.displayName ?? null },
        at: new Date().toISOString(),
    }
};

export function currentRoute(visit) { // where is the patient headed now?
    // `?.` (optional chaining) stops and gives undefined instead of throwing
    // when the thing on its left is null/undefined, so a partial or missing
    // visit doesn't crash. `.at(-1)` on an empty array is also undefined.
    const lastReferral = visit?.referrals?.at(-1);

    if (lastReferral) {                     // nurse confirmed at least once → latest confirmation wins
        return lastReferral.route ?? null;  // `??` turns undefined into null
    }

    return visit?.triage?.route ?? null;    // rules' suggestion if any, else nothing yet
};

// `extra` adds fields to the history entry, e.g. { backfill: true } for a
// step recorded after the Jira status had already moved past it. stamp()
// goes last so extra can never overwrite who/when.
export function logEvent(visit, event, user, extra = {}) {
    const entry = { event, ...extra, ...stamp(user) }

    return {...visit, history: [...visit.history, entry]}
};

