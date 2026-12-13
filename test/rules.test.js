// Tests for src/shared/rules.js (SOP section 5.3: rules and evaluate()).
//
// Run with:   node --test
//
// Covers:
//   1. Gate: every seed visit gets its expected route and red flags, and
//      evaluate({}) / evaluate({ age: 40, complaint: 'x' }) do not throw.
//   2. The three DECISIONS: precedence, default route, flags never route.
//   3. Each rule's edges (NEWS2 totals 4/5/6/7, SBP 100/101, age 15/16, ...).
//   4. Missing or odd data.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { evaluate, RULES, ALLERGY_CONFLICTS } from '../src/shared/rules.js';
import { SEED_VISITS } from '../src/shared/seedData.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Vitals that score NEWS2 0. Tests copy this and change one or two values.
const NORMAL = { hr: 70, sbp: 120, spo2: 98, temp: 37.0, rr: 16 };

// Build an adult intake. Anything passed in overrides the defaults, and
// `vitals` is merged with NORMAL so a test only states what it changes.
function adult({ vitals = {}, ...rest } = {}) {
    return { age: 40, complaint: 'x', allergies: [], ...rest, vitals: { ...NORMAL, ...vitals } };
}

// Rule ids that matched, read back from the "<id>: <reason>" strings.
function firedIds(result) {
    return result.reasons
        .filter(r => /^R\w+: /.test(r))
        .map(r => r.split(':')[0]);
}

// Vitals for specific NEWS2 totals with no single parameter scoring 3.
//   rr 21 -> 2, hr 91 -> 1, hr 111 -> 2, spo2 94 -> 1, spo2 92 -> 2, temp 38.1 -> 1
const TOTAL_4 = { rr: 21, hr: 91, spo2: 94 };                 // 2+1+1
const TOTAL_5 = { rr: 21, hr: 91, spo2: 94, temp: 38.1 };     // 2+1+1+1
const TOTAL_6 = { rr: 21, hr: 111, spo2: 94, temp: 38.1 };    // 2+2+1+1
const TOTAL_7 = { rr: 21, hr: 111, spo2: 92, temp: 38.1 };    // 2+2+2+1

// ---------------------------------------------------------------------------
// 1. Gate
// ---------------------------------------------------------------------------

describe('Gate: seed visits', () => {
    for (const v of SEED_VISITS) {
        test(`${v.name} routes to ${v.expected.route}`, () => {
            const r = evaluate(v);
            assert.equal(r.route, v.expected.route);
            // Copy before sorting: .sort() changes the array it is called on.
            assert.deepEqual([...r.redFlags].sort(), [...v.expected.redFlags].sort());
        });
    }
});

describe('Gate: minimal input does not throw', () => {
    test('evaluate({})', () => {
        const r = evaluate({});
        assert.equal(r.route, 'general_medicine');
        assert.deepEqual(r.redFlags, []);
        assert.equal(r.news2, null);
    });

    test("evaluate({ age: 40, complaint: 'x' }) explains the missing score", () => {
        const r = evaluate({ age: 40, complaint: 'x' });
        assert.equal(r.route, 'general_medicine');
        assert.equal(r.news2, null);
        assert.ok(r.reasons.includes('NEWS2 not scored: vitals incomplete'));
    });
});

// ---------------------------------------------------------------------------
// 2. Decisions
// ---------------------------------------------------------------------------

describe('Decision 1: highest priority route wins', () => {
    test('emergency (300) beats urgent_review (200) beats department (100)', () => {
        // R1 emergency + R3 urgent_review + R4b orthopedics all match.
        const r = evaluate(adult({ complaint: 'fall', vitals: { ...TOTAL_7, sbp: 90 } }));
        assert.deepEqual(firedIds(r).filter(id => ['R1', 'R3', 'R4b'].includes(id)), ['R1', 'R3', 'R4b']);
        assert.equal(r.route, 'emergency');
    });

    test('urgent_review (200) beats a department route (100)', () => {
        const r = evaluate(adult({ complaint: 'itchy rash', vitals: TOTAL_5 }));
        assert.equal(r.route, 'urgent_review');
    });

    test('tie at the same priority: earlier rule in RULES wins (R4a before R4b)', () => {
        const r = evaluate(adult({ complaint: 'rash after a fall' }));
        assert.equal(r.route, 'dermatology');
    });

    test('every rule with a route has a priority, and vice versa', () => {
        for (const rule of RULES) {
            assert.equal('route' in rule, 'priority' in rule, rule.id);
        }
    });
});

describe('Decision 2: default route', () => {
    test('nothing matches: general_medicine', () => {
        assert.equal(evaluate(adult()).route, 'general_medicine');
    });
});

describe('Decision 3: flags never change the route on their own', () => {
    test('R5 flag only: stays general_medicine', () => {
        const r = evaluate(adult({ vitals: TOTAL_4 }));
        assert.deepEqual(r.redFlags, ['repeat_vitals_due']);
        assert.equal(r.route, 'general_medicine');
    });

    test('R8 allergy flag only: route comes from the complaint', () => {
        const r = evaluate(adult({ complaint: 'wrist injury', allergies: ['codeine'] }));
        assert.deepEqual(r.redFlags, ['drug_allergy_codeine']);
        assert.equal(r.route, 'orthopedics');
    });

    test('flags from every matched rule are kept', () => {
        // Ravi-like: R1, R3, R7 and R8 all add flags.
        const r = evaluate(adult({
            complaint: 'chest pain', allergies: ['aspirin'],
            vitals: { hr: 118, sbp: 88, spo2: 93, temp: 36.8, rr: 24 },
        }));
        assert.deepEqual([...r.redFlags].sort(), [
            'chest_pain_with_low_sbp', 'drug_allergy_aspirin',
            'news2_high_risk', 'single_parameter_red',
        ]);
    });
});

// ---------------------------------------------------------------------------
// 3. Rule edges
// ---------------------------------------------------------------------------

describe('NEWS2 bands: R5 (4), R2 (5-6), R1 (7+)', () => {
    const cases = [
        [{}, 0, [], 'general_medicine'],
        [TOTAL_4, 4, ['R5'], 'general_medicine'],
        [TOTAL_5, 5, ['R2'], 'urgent_review'],
        [TOTAL_6, 6, ['R2'], 'urgent_review'],
        [TOTAL_7, 7, ['R1'], 'emergency'],
    ];
    for (const [vitals, total, ids, route] of cases) {
        test(`total ${total} -> ${ids.join(',') || 'no NEWS2 rule'} -> ${route}`, () => {
            const r = evaluate(adult({ vitals }));
            assert.equal(r.news2.total, total);
            assert.equal(r.news2.hasRed, false);
            assert.deepEqual(firedIds(r), ids);
            assert.equal(r.route, route);
        });
    }
});

describe('R3: single red parameter', () => {
    test('one 3-point vital with a low total still means urgent_review', () => {
        const r = evaluate(adult({ vitals: { sbp: 90 } }));   // SBP 90 -> 3, total 3
        assert.equal(r.news2.total, 3);
        assert.deepEqual(firedIds(r), ['R3']);
        assert.deepEqual(r.redFlags, ['single_parameter_red']);
        assert.equal(r.route, 'urgent_review');
    });
});

describe('R4a / R4b: complaint words', () => {
    for (const word of ['rash', 'Skin lesion', 'ITCHY arms']) {
        test(`"${word}" -> dermatology`, () => {
            assert.equal(evaluate(adult({ complaint: word })).route, 'dermatology');
        });
    }
    for (const word of ['ankle', 'wrist', 'fracture', 'sprain', 'fall', 'twisted', 'injury', 'Injured knee']) {
        test(`"${word}" -> orthopedics`, () => {
            assert.equal(evaluate(adult({ complaint: word })).route, 'orthopedics');
        });
    }
});

describe('R6: stroke signs in complaint OR notes', () => {
    for (const text of ['facial droop', 'arm weakness', 'speech difficulty', 'Slurred words']) {
        test(`complaint "${text}" -> emergency`, () => {
            const r = evaluate(adult({ complaint: text }));
            assert.equal(r.route, 'emergency');
            assert.ok(r.redFlags.includes('stroke_signs_fast_positive'));
        });
    }

    test('match in notes only also fires', () => {
        const r = evaluate(adult({ complaint: 'headache', notes: 'Wife noticed slurred speech' }));
        assert.equal(r.route, 'emergency');
    });

    test('fires for children too (not NEWS2-based)', () => {
        assert.equal(evaluate({ age: 8, complaint: 'facial droop' }).route, 'emergency');
    });
});

describe('R7: chest pain with SBP <= 100', () => {
    test('SBP 100 fires', () => {
        const r = evaluate(adult({ complaint: 'chest pain', vitals: { sbp: 100 } }));
        assert.ok(r.redFlags.includes('chest_pain_with_low_sbp'));
        assert.equal(r.route, 'emergency');
    });

    test('SBP 101 does not fire', () => {
        const r = evaluate(adult({ complaint: 'chest pain', vitals: { sbp: 101 } }));
        assert.ok(!firedIds(r).includes('R7'));
    });

    test('low SBP without chest pain does not fire R7', () => {
        const r = evaluate(adult({ complaint: 'dizzy', vitals: { sbp: 95 } }));
        assert.ok(!firedIds(r).includes('R7'));
    });

    test('missing SBP (null) does not count as low', () => {
        // null <= 100 is true in JavaScript, so this guards a real trap.
        const r = evaluate({ age: 40, complaint: 'chest pain', vitals: { sbp: null } });
        assert.ok(!firedIds(r).includes('R7'));
    });
});

describe('R8: allergy conflicts', () => {
    test('aspirin + chest pain -> drug_allergy_aspirin', () => {
        const r = evaluate(adult({ complaint: 'chest pain', allergies: ['aspirin'] }));
        assert.ok(r.redFlags.includes('drug_allergy_aspirin'));
    });

    test('allergy that does not clash with the complaint: no flag', () => {
        const r = evaluate(adult({ complaint: 'itchy rash', allergies: ['aspirin', 'codeine'] }));
        assert.deepEqual(r.redFlags, []);
    });

    test('several clashes give several flags from one rule', () => {
        const r = evaluate(adult({ complaint: 'chest pain', allergies: ['aspirin', 'codeine'] }));
        assert.ok(r.redFlags.includes('drug_allergy_aspirin'));
        assert.ok(r.redFlags.includes('drug_allergy_codeine'));
        assert.equal(firedIds(r).filter(id => id === 'R8').length, 1);
    });

    test('duplicate allergy entries give one flag (unique)', () => {
        const r = evaluate(adult({ complaint: 'fall', allergies: ['codeine', 'codeine'] }));
        assert.deepEqual(r.redFlags, ['drug_allergy_codeine']);
    });

    test("['Aspirin'] (capitalised) -> drug_allergy_aspirin", () => {
        const r = evaluate(adult({ complaint: 'chest pain', allergies: ['Aspirin'] }));
        assert.ok(r.redFlags.includes('drug_allergy_aspirin'));
    });

    test("[' CODEINE '] (spaces, upper case) -> drug_allergy_codeine", () => {
        const r = evaluate(adult({ complaint: 'fall', allergies: [' CODEINE '] }));
        assert.deepEqual(r.redFlags, ['drug_allergy_codeine']);
    });

    test('spellings that normalise to the same drug give one flag', () => {
        const r = evaluate(adult({ complaint: 'fall', allergies: ['codeine', ' Codeine', 'CODEINE '] }));
        assert.deepEqual(r.redFlags, ['drug_allergy_codeine']);
    });

    test('non-string allergy entries do not throw', () => {
        const r = evaluate(adult({ complaint: 'fall', allergies: [null, 42, {}, 'codeine'] }));
        assert.deepEqual(r.redFlags, ['drug_allergy_codeine']);
    });

    test('unknown drug is ignored', () => {
        assert.deepEqual(evaluate(adult({ complaint: 'fall', allergies: ['penicillin'] })).redFlags, []);
    });

    test('names of built-in object keys do not crash the lookup', () => {
        const r = evaluate(adult({ complaint: 'pain', allergies: ['constructor', 'toString'] }));
        assert.deepEqual(r.redFlags, []);
    });

    test('ALLERGY_CONFLICTS regexes have no /g flag (stateful .test())', () => {
        for (const re of Object.values(ALLERGY_CONFLICTS)) assert.equal(re.global, false);
    });
});

describe('R9: children', () => {
    test('age 15: not scored, R9 reason, route by complaint', () => {
        const r = evaluate({ age: 15, complaint: 'itchy rash', vitals: { ...NORMAL, sbp: 80 } });
        assert.equal(r.news2, null);
        assert.ok(firedIds(r).includes('R9'));
        assert.ok(!r.reasons.includes('NEWS2 not scored: vitals incomplete'));
        assert.equal(r.route, 'dermatology');
        assert.deepEqual(r.redFlags, []);
    });

    test('age 15 with extreme vitals: no NEWS2 emergency', () => {
        const r = evaluate({ age: 15, complaint: 'x', vitals: { hr: 150, sbp: 80, spo2: 85, temp: 40, rr: 30 } });
        assert.equal(r.route, 'general_medicine');
    });

    test('age 16 is an adult: scored, no R9', () => {
        const r = evaluate({ age: 16, complaint: 'x', vitals: NORMAL });
        assert.notEqual(r.news2, null);
        assert.ok(!firedIds(r).includes('R9'));
    });
});

// ---------------------------------------------------------------------------
// 4. Missing / odd data
// ---------------------------------------------------------------------------

describe('missing data', () => {
    test('undefined and null intake behave like {}', () => {
        assert.deepEqual(evaluate(undefined), evaluate({}));
        assert.deepEqual(evaluate(null), evaluate({}));
    });

    test('adult with one vital missing: no score, reason says so', () => {
        const { temp, ...noTemp } = NORMAL;   // rest syntax: copy without temp
        const r = evaluate({ age: 40, complaint: 'x', vitals: noTemp });
        assert.equal(r.news2, null);
        assert.ok(r.reasons.includes('NEWS2 not scored: vitals incomplete'));
    });

    test('missing age: treated as not adult, no "incomplete" reason', () => {
        const r = evaluate({ complaint: 'x', vitals: NORMAL });
        assert.equal(r.news2, null);
        assert.ok(!r.reasons.includes('NEWS2 not scored: vitals incomplete'));
    });

    test('allergies not an array does not throw', () => {
        assert.doesNotThrow(() => evaluate({ age: 40, complaint: 'chest pain', allergies: 'aspirin' }));
    });

    test('result shape', () => {
        const r = evaluate(adult());
        assert.deepEqual(Object.keys(r).sort(), ['news2', 'reasons', 'redFlags', 'route']);
    });

    test('reasons are "<id>: <reason>" for each matched rule', () => {
        const r = evaluate(adult({ complaint: 'ankle' }));
        const r4b = RULES.find(rule => rule.id === 'R4b');
        assert.deepEqual(r.reasons, [`R4b: ${r4b.reason}`]);
    });

    test('does not change the intake passed in', () => {
        const intake = adult({ complaint: 'chest pain', allergies: ['aspirin'], vitals: { sbp: 90 } });
        const before = structuredClone(intake);
        evaluate(intake);
        assert.deepEqual(intake, before);
    });
});
