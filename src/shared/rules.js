// src/shared/rules.js : triage rules and evaluate()   (SOP section 5.3)
//
// DECISIONS
//   1. Route precedence: emergency (priority 300) beats urgent_review (200)
//      beats a department route (100). The highest priority among matched
//      rules wins. If two matched rules share the top priority, the one that
//      comes first in RULES wins (Array.prototype.sort is stable).
//   2. Default route when no route rule matches: general_medicine.
//   3. Red flags never change the route by themselves. Only rules that carry a
//      route set it. Flags from every matched rule are kept.
//
// Source: teammate's Triage_rules.md, built on NEWS2 (Royal College of
// Physicians, 2017; adults 16 and over, SpO2 Scale 1). This app does not
// capture supplemental oxygen or level of consciousness, so the NEWS2 score
// assumes the patient is alert and on room air. The NEWS2 rule reasons say so.
//
// This file is plain JavaScript with no Forge imports, so `node --test` can
// run it directly and both the frontend and the resolver can share it.

import { news2Score } from './news2.js';

// ---------------------------------------------------------------------------
// Allergy lookup used by R8.
// Key   = drug the patient is allergic to (allergies are stored lowercase).
// Value = regular expression for complaints where that drug is likely to be
//         given. `/i` makes the match case-insensitive.
//
// Note: no `/g` flag. A regex with `/g` remembers where its last match ended
// (`lastIndex`), so calling `.test()` twice on it can give different answers.
// ---------------------------------------------------------------------------
export const ALLERGY_CONFLICTS = {
    aspirin: /chest pain/i,
    codeine: /pain|fall|fracture|injur/i,
};

// Return the allergies on this intake that clash with its complaint, as flag
// names like 'drug_allergy_aspirin'. Shared by R8's `when` and `flags`.
function allergyConflictFlags(intake) {
    // Stored data can be partial, so treat anything that isn't an array as
    // "no allergies" instead of crashing.
    const allergies = Array.isArray(intake.allergies) ? intake.allergies : [];
    const complaint = intake.complaint ?? '';

    return allergies
        // Normalise first so ' Aspirin ' and 'aspirin' are the same drug.
        // String() also copes with a stray non-string entry (e.g. a number)
        // instead of crashing on .trim().
        .map(drug => String(drug).trim().toLowerCase())
        // Object.hasOwn checks only keys we wrote ourselves. A plain
        // `ALLERGY_CONFLICTS[drug]` would also find inherited keys such as
        // 'constructor' or 'toString', which are functions, not regexes.
        .filter(drug => Object.hasOwn(ALLERGY_CONFLICTS, drug)
            && ALLERGY_CONFLICTS[drug].test(complaint))
        .map(drug => `drug_allergy_${drug}`);
}

// ---------------------------------------------------------------------------
// ROUTES: every place a patient can be sent. The ONE list used for the
// nurse's route picker (panel) and for checking referrals (visitActions.js).
// It includes every route a rule can suggest (test/visitActions.test.js checks this)
// plus stops a nurse or clinician may choose by hand, such as radiology and
// pharmacy. Object.freeze stops any code from changing the list at runtime.
// ---------------------------------------------------------------------------
export const ROUTES = Object.freeze([
    'emergency',
    'urgent_review',
    'general_medicine',
    'orthopedics',
    'dermatology',
    'radiology',
    'pharmacy',
]);

// routePriority(route) -> how urgent a route is, on the same scale as the
// rules (DECISIONS 1): emergency 300, urgent_review 200, any department 100.
// Routes no rule suggests (general_medicine, radiology, pharmacy) are
// departments, so 100. A route not in ROUTES is 0.
// Used to spot when a nurse picks a less urgent route than the rules did.
export const DEPARTMENT_PRIORITY = 100;
export function routePriority(route) {
    const fromRules = RULES.filter(r => r.route === route).map(r => r.priority);
    if (fromRules.length > 0) return Math.max(...fromRules);
    return ROUTES.includes(route) ? DEPARTMENT_PRIORITY : 0;
}

// ---------------------------------------------------------------------------
// RULES
// Each rule is a plain object:
//   id         short label used in reasons, e.g. 'R7'
//   priority   only on rules with a route (300 / 200 / 100, see DECISIONS)
//   route      optional: where this rule sends the patient
//   flag       optional: one red flag name
//   flags      optional: function (intake) => array of flag names (R8 only)
//   condition  plain words, shown in the Rules view
//   reason     why the rule matters, shown in the triage reasons
//   when       function (intake, ctx) => true/false
//
// `ctx` is worked out once in evaluate(): { adult, score }, where score is the
// news2Score() result for adults and null for children.
//
// `ctx.score?.total` uses optional chaining: if score is null (child, or
// incomplete vitals) the whole expression is undefined, and
// `undefined >= 7` is false, so the rule simply doesn't match.
// ---------------------------------------------------------------------------
export const RULES = [
    {
        id: 'R1',
        priority: 300,
        route: 'emergency',
        flag: 'news2_high_risk',
        condition: 'Adult with NEWS2 total 7 or more',
        reason: 'NEWS2 7 or more is high clinical risk needing an emergency response (scored assuming alert, on room air)',
        when: (intake, ctx) => ctx.adult && ctx.score?.total >= 7,
    },
    {
        id: 'R2',
        priority: 200,
        route: 'urgent_review',
        condition: 'Adult with NEWS2 total 5 or 6',
        reason: 'NEWS2 5 to 6 is medium risk needing urgent clinician assessment (scored assuming alert, on room air)',
        when: (intake, ctx) => ctx.adult && ctx.score?.total >= 5 && ctx.score.total <= 6,
    },
    {
        id: 'R3',
        priority: 200,
        route: 'urgent_review',
        flag: 'single_parameter_red',
        condition: 'Adult with any single NEWS2 parameter scoring 3',
        reason: 'One extreme vital sign is a trigger even when the NEWS2 total is low',
        when: (intake, ctx) => ctx.adult && ctx.score?.hasRed === true,
    },
    {
        id: 'R4a',
        priority: 100,
        route: 'dermatology',
        condition: 'Complaint mentions rash, skin or itch',
        reason: 'Skin complaint is handled by dermatology',
        when: (intake) => /rash|skin|itch/i.test(intake.complaint ?? ''),
    },
    {
        id: 'R4b',
        priority: 100,
        route: 'orthopedics',
        condition: 'Complaint mentions ankle, wrist, fracture, sprain, fall, twist or injury',
        reason: 'Musculoskeletal complaint is handled by orthopedics',
        when: (intake) => /ankle|wrist|fracture|sprain|fall|twist|injur/i.test(intake.complaint ?? ''),
    },
    {
        id: 'R5',
        flag: 'repeat_vitals_due',
        condition: 'Adult with NEWS2 total exactly 4',
        reason: 'One more point reaches the medium-risk band at 5, so repeat vitals to watch the trend',
        when: (intake, ctx) => ctx.adult && ctx.score?.total === 4,
    },
    {
        id: 'R6',
        priority: 300,
        route: 'emergency',
        flag: 'stroke_signs_fast_positive',
        condition: 'Complaint or notes mention facial droop, arm weakness, speech problems or slurred speech',
        reason: 'Possible stroke: NEWS2 does not capture focal neurological signs, so this overrides the score',
        // Template literal joins complaint and notes so one regex checks both.
        when: (intake) => /facial droop|arm weakness|speech|slurred/i
            .test(`${intake.complaint ?? ''} ${intake.notes ?? ''}`),
    },
    {
        id: 'R7',
        priority: 300,
        route: 'emergency',
        flag: 'chest_pain_with_low_sbp',
        condition: 'Chest pain with SBP 100 or lower',
        reason: 'Low pressure with chest pain suggests circulatory compromise',
        when: (intake) => {
            const sbp = intake.vitals?.sbp;
            // The typeof check matters: `null <= 100` is TRUE in JavaScript
            // (null turns into 0), so a missing SBP would otherwise look low.
            return /chest pain/i.test(intake.complaint ?? '')
                && typeof sbp === 'number' && sbp <= 100;
        },
    },
    {
        id: 'R8',
        condition: 'A recorded allergy clashes with a drug likely to be used for the complaint',
        reason: 'Allergy conflict surfaced before prescribing; route unchanged',
        when: (intake) => allergyConflictFlags(intake).length > 0,
        flags: allergyConflictFlags,       // can return several flags at once
    },
    {
        id: 'R9',
        condition: 'Age under 16',
        reason: 'NEWS2 is not used for children under 16; route by complaint with clinician review',
        when: (intake) => intake.age < 16,
    },
];

// ---------------------------------------------------------------------------
// evaluate(intake) -> { route, redFlags, reasons, news2 }
//
// Runs every rule against one intake and combines the results:
//   route     highest-priority matched route, else 'general_medicine'
//   redFlags  unique flags from all matched rules (order: RULES order)
//   reasons   one "<id>: <reason>" string per matched rule
//   news2     the NEWS2 result for adults, or null (child / incomplete vitals)
// ---------------------------------------------------------------------------
export function evaluate(intake) {
    // Missing intake: treat as an empty object so every rule just doesn't match.
    intake = intake ?? {};

    // Work out shared facts once, so rules don't each recompute the score.
    // `undefined >= 16` is false, so a missing age counts as "not adult".
    const adult = intake.age >= 16;
    const ctx = { adult, score: adult ? news2Score(intake.vitals) : null };

    // Keep only the rules whose condition is true for this intake.
    const matched = RULES.filter(rule => rule.when(intake, ctx));

    // Collect flags. flatMap lets each rule return 0, 1 or many flags and
    // flattens them into one list. A Set drops duplicates; spreading it back
    // into [...] turns it into an ordinary array again.
    const allFlags = matched.flatMap(rule => [
        ...(rule.flag ? [rule.flag] : []),
        ...(rule.flags ? rule.flags(intake) : []),
    ]);
    const redFlags = [...new Set(allFlags)];

    const reasons = matched.map(rule => `${rule.id}: ${rule.reason}`);
    if (adult && ctx.score === null) {
        reasons.push('NEWS2 not scored: vitals incomplete');
    }

    // filter() returns a new array, so sorting it does not reorder RULES.
    // (b.priority - a.priority) sorts highest first.
    const best = matched
        .filter(rule => rule.route)
        .sort((a, b) => b.priority - a.priority)[0];

    const route = best?.route ?? 'general_medicine';

    return { route, redFlags, reasons, news2: ctx.score };
}
