// Tests for src/shared/news2.js (SOP section 5.2: NEWS2 scoring).
//
// Run with:   node --test test/
//
// We use Node's built-in test runner (`node:test`) and assertion library
// (`node:assert/strict`), so no extra npm packages are needed.
//
// What is covered:
//   1. Every band edge for every parameter, taken straight from the SOP table
//      (RCP NEWS2 2017, adults 16+, SpO2 Scale 1, alert, on room air).
//   2. The SOP "Gate": totals for the synthetic visits in data/synthetic_visits.json.
//   3. Missing / bad input: news2Score must return null rather than guess.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    rrPoints,
    spo2Points,
    sbpPoints,
    hrPoints,
    tempPoints,
    news2Score,
} from '../src/shared/news2.js';

// ---------------------------------------------------------------------------
// Helper: run a list of [input, expectedPoints] pairs against one function.
// Each pair becomes its own sub-test so a failure tells you the exact value
// that broke, e.g. "rrPoints(9) -> 1".
// ---------------------------------------------------------------------------
function checkBands(fn, cases) {
    for (const [input, expected] of cases) {
        test(`${fn.name}(${input}) -> ${expected}`, () => {
            assert.equal(fn(input), expected);
        });
    }
}

// Values that are not a usable number. Every per-parameter function should
// return null for these, and news2Score should return null if any vital is one.
// NaN is the sneaky one: `typeof NaN === 'number'` is true in JavaScript.
const NOT_A_NUMBER = [undefined, null, NaN, '20', '', true, {}, []];

// Turn a test value into readable text for the test name. We special-case NaN
// because JSON.stringify(NaN) gives "null", which would hide which case failed.
// JSON.stringify(undefined) returns undefined, so `??` falls back to String().
function show(value) {
    if (Number.isNaN(value)) return 'NaN';
    return JSON.stringify(value) ?? String(value);
}

// ---------------------------------------------------------------------------
// 1. Band edges. For each band we test both the lowest and highest value that
//    belongs to it, so an off-by-one (< vs <=) on either side is caught.
// ---------------------------------------------------------------------------

describe('rrPoints: respiration rate (breaths/min)', () => {
    checkBands(rrPoints, [
        [0, 3], [8, 3],      // <= 8        -> 3
        [9, 1], [11, 1],     // 9 to 11     -> 1
        [12, 0], [20, 0],    // 12 to 20    -> 0
        [21, 2], [24, 2],    // 21 to 24    -> 2
        [25, 3], [60, 3],    // >= 25       -> 3
    ]);
});

describe('spo2Points: oxygen saturation (%), Scale 1', () => {
    checkBands(spo2Points, [
        [70, 3], [91, 3],    // <= 91       -> 3
        [92, 2], [93, 2],    // 92 to 93    -> 2
        [94, 1], [95, 1],    // 94 to 95    -> 1
        [96, 0], [100, 0],   // >= 96       -> 0
    ]);
});

describe('sbpPoints: systolic blood pressure (mmHg)', () => {
    checkBands(sbpPoints, [
        [60, 3], [90, 3],    // <= 90       -> 3
        [91, 2], [100, 2],   // 91 to 100   -> 2
        [101, 1], [110, 1],  // 101 to 110  -> 1
        [111, 0], [219, 0],  // 111 to 219  -> 0
        [220, 3], [250, 3],  // >= 220      -> 3
    ]);
});

describe('hrPoints: heart rate (beats/min)', () => {
    checkBands(hrPoints, [
        [30, 3], [40, 3],    // <= 40       -> 3
        [41, 1], [50, 1],    // 41 to 50    -> 1
        [51, 0], [90, 0],    // 51 to 90    -> 0
        [91, 1], [110, 1],   // 91 to 110   -> 1
        [111, 2], [130, 2],  // 111 to 130  -> 2
        [131, 3], [180, 3],  // >= 131      -> 3
    ]);
});

describe('tempPoints: temperature (°C), decimal edges', () => {
    // Temperature bands have one decimal place, so the edges are x.0 / x.1.
    // Note there is no 2-point band on the cold side and no 3-point band on
    // the hot side: >= 39.1 is 2 points, not 3.
    checkBands(tempPoints, [
        [34.0, 3], [35.0, 3],    // <= 35.0       -> 3
        [35.1, 1], [36.0, 1],    // 35.1 to 36.0  -> 1
        [36.1, 0], [38.0, 0],    // 36.1 to 38.0  -> 0
        [38.1, 1], [39.0, 1],    // 38.1 to 39.0  -> 1
        [39.1, 2], [41.0, 2],    // >= 39.1       -> 2
    ]);
});

describe('per-parameter functions reject non-numbers', () => {
    for (const fn of [rrPoints, spo2Points, sbpPoints, hrPoints, tempPoints]) {
        for (const bad of NOT_A_NUMBER) {
            test(`${fn.name}(${show(bad)}) -> null`, () => {
                assert.equal(fn(bad), null);
            });
        }
    }
});

// ---------------------------------------------------------------------------
// 2. The Gate: totals for the synthetic visits.
//    We read the same JSON file the app uses, so if the data changes the test
//    notices. Expected totals come from the SOP, not from the code.
// ---------------------------------------------------------------------------

const visits = JSON.parse(
    readFileSync(new URL('../data/synthetic_visits.json', import.meta.url), 'utf8'),
);

// Find a visit by the patient's first name, e.g. "Ravi" -> "Test Patient Ravi M".
function visitFor(firstName) {
    const visit = visits.find(v => v.name.includes(` ${firstName} `));
    assert.ok(visit, `no visit found for ${firstName}`);
    return visit;
}

describe('Gate: NEWS2 totals for synthetic visits', () => {
    const expectedTotals = { Ravi: 9, Meera: 2, Asha: 0, Imran: 4, Lakshmi: 0 };

    for (const [firstName, total] of Object.entries(expectedTotals)) {
        test(`${firstName} scores ${total}`, () => {
            const result = news2Score(visitFor(firstName).vitals);
            assert.notEqual(result, null);
            assert.equal(result.total, total);
        });
    }

    test('Kabir is a child, so NEWS2 (adults 16+) does not apply to him', () => {
        // The SOP says Kabir's score is never used. news2Score itself does not
        // know the patient's age, so the caller must skip it; here we just
        // confirm the data still describes him as under 16.
        assert.ok(visitFor('Kabir').age < 16);
    });

    test('Ravi: hasRed is true and parts break down the total', () => {
        // Ravi's SBP of 88 scores 3 in a single parameter: a "red" score.
        const result = news2Score(visitFor('Ravi').vitals);
        assert.equal(result.hasRed, true);
        assert.deepEqual(result.parts, { rr: 2, spo2: 2, sbp: 3, hr: 2, temp: 0 });
    });

    test('Meera: no single parameter scores 3, so hasRed is false', () => {
        const result = news2Score(visitFor('Meera').vitals);
        assert.equal(result.hasRed, false);
        assert.deepEqual(result.parts, { rr: 0, spo2: 1, sbp: 0, hr: 1, temp: 0 });
    });
});

// ---------------------------------------------------------------------------
// 3. news2Score with missing or bad data must return null (no partial score).
// ---------------------------------------------------------------------------

describe('news2Score: missing data returns null', () => {
    // A complete, normal set of vitals that scores 0. We copy it and break one
    // field at a time.
    const normal = { hr: 70, sbp: 120, spo2: 98, temp: 37.0, rr: 16 };

    test('sanity: normal vitals score 0 with no red', () => {
        assert.deepEqual(news2Score(normal), {
            total: 0,
            hasRed: false,
            parts: { rr: 0, spo2: 0, sbp: 0, hr: 0, temp: 0 },
        });
    });

    test('vitals is undefined', () => assert.equal(news2Score(undefined), null));
    test('vitals is null', () => assert.equal(news2Score(null), null));
    test('vitals is an empty object', () => assert.equal(news2Score({}), null));

    for (const field of Object.keys(normal)) {
        test(`${field} is missing`, () => {
            const vitals = { ...normal };   // spread = shallow copy
            delete vitals[field];
            assert.equal(news2Score(vitals), null);
        });

        for (const bad of NOT_A_NUMBER) {
            test(`${field} is ${show(bad)}`, () => {
                assert.equal(news2Score({ ...normal, [field]: bad }), null);
            });
        }
    }
});
