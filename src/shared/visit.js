

export const PROPERTY_KEY = 'visit';  // name of the property on the Jira work item

export function emptyVisit() {
    return {
        schemaVersion: 1, synthetic: false, intake: null,
        triage: null, referrals: [], findings: [], history: [],
    }
};

export function stamp(user) {
    return {
        by: {accountId: user.accountId, name: user.displayName},
        at: new Date().toISOString(),
    }
};

export function currentRoute(visit) { // where is the patient headed now?
    if (visit.referrals.length > 0) {               // nurse confirmed at least once → latest confirmation wins
        return visit.referrals.at(-1).route
    };

    if (visit.triage) {                  // only rules have suggested a route
        return visit.triage.route
    };

    return null;                            // nothing yet
};

export function logEvent(visit, event, user) {
    const entry = { event, ...stamp(user) }

    return {...visit, history: [...visit.history, entry]}
};

