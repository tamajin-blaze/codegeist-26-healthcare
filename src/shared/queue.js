// src/shared/queue.js : rows for the Patient Flow page's tables   (SOP 5.12)
//
// The page (src/frontend/spacePage.jsx) turns these plain objects into
// DynamicTable cells. Keeping the sorting and the "what goes in each column"
// logic here means it can be tested in Node without Forge.
//
// Like everything in src/shared/, no Forge imports here.

import { PROPERTY_KEY, currentRoute } from './visit.js';
import { RULES } from './rules.js';
import { label } from './labels.js';

// Shown in any cell that has no value yet (an en dash, not a hyphen).
export const NONE = '–';

// Where NEWS2 comes from and what it assumes. Shown under the Rules table.
export const NEWS2_CITATION =
    'NEWS2, Royal College of Physicians 2017; adults 16+, assumes alert and on room air';

// Lower number = higher in the queue. Every other route (or no route) is 2.
const ROUTE_RANK = Object.freeze({ emergency: 0, urgent_review: 1 });
const OTHER_RANK = 2;
const rankOf = (route) => ROUTE_RANK[route] ?? OTHER_RANK;

// ---------------------------------------------------------------------------
// queueRows(issues) -> rows for the Queue table, most urgent first
//
// `issues` is what jira.searchVisits() returns: newest first, each with
// `key`, `fields.summary`, `fields.status.name`, `properties.visit`.
//
// Each row: { key, href, patient, status, route, routeLabel, redFlags, news2 }
//   route       the id ('emergency'), used for sorting and the lozenge
//   routeLabel  what people read ('Emergency'), or NONE
//   redFlags    a number (0 when not triaged yet)
//   news2       the NEWS2 total, or NONE (not triaged, child, vitals missing)
//
// Sort: emergency, then urgent_review, then everything else. Inside each
// group the incoming order is kept (newest first), because Array.sort is
// "stable": items that compare equal stay in the order they arrived.
// ---------------------------------------------------------------------------
export function queueRows(issues = []) {
    const rows = issues.map((issue) => {
        const visit = issue.properties?.[PROPERTY_KEY] ?? null;
        const route = currentRoute(visit);          // latest referral, else triage suggestion
        const total = visit?.triage?.news2?.total;
        return {
            key: issue.key,
            href: `/browse/${issue.key}`,
            // No intake yet: fall back to the work item's summary.
            patient: visit?.intake?.name || issue.fields?.summary || NONE,
            status: issue.fields?.status?.name ?? NONE,
            route,
            routeLabel: route ? label(route) : NONE,
            redFlags: visit?.triage?.redFlags?.length ?? 0,
            news2: typeof total === 'number' ? total : NONE,
        };
    });
    // [...rows] copies first, so we never sort an array someone else holds.
    return [...rows].sort((a, b) => rankOf(a.route) - rankOf(b.route));
}

// ---------------------------------------------------------------------------
// rulesRows(rules = RULES) -> rows for the Rules table
//   { id, condition, route, flag, reason }, every value a display string.
// R8 has no fixed flag (it makes one per drug), so it shows the pattern.
// ---------------------------------------------------------------------------
export function rulesRows(rules = RULES) {
    return rules.map((rule) => ({
        id: rule.id,
        condition: rule.condition,
        route: rule.route ? label(rule.route) : NONE,
        flag: rule.flag ? label(rule.flag) : (rule.flags ? 'Drug allergy: <drug>' : NONE),
        reason: rule.reason,
    }));
}
