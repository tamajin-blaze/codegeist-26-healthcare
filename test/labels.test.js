// Tests for src/shared/labels.js: how route and flag ids are shown to people.
//
// Run with:   npm test

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { label, hasExplicitLabel } from '../src/shared/labels.js';
import { ROUTES, RULES, ALLERGY_CONFLICTS } from '../src/shared/rules.js';

describe('label: routes', () => {
    const expected = {
        emergency: 'Emergency',
        urgent_review: 'Urgent review',
        general_medicine: 'General medicine',
        orthopedics: 'Orthopedics',
        dermatology: 'Dermatology',
        radiology: 'Radiology',
        pharmacy: 'Pharmacy',
    };
    for (const [id, text] of Object.entries(expected)) {
        test(`${id} -> "${text}"`, () => assert.equal(label(id), text));
    }

    test('every route in ROUTES has its own label (not the fallback)', () => {
        for (const route of ROUTES) assert.ok(hasExplicitLabel(route), route);
    });
});

describe('label: flags', () => {
    test('every flag a rule can raise has its own label', () => {
        for (const rule of RULES.filter(r => r.flag)) assert.ok(hasExplicitLabel(rule.flag), rule.flag);
    });

    test('fixed flags read as plain words', () => {
        assert.equal(label('news2_high_risk'), 'NEWS2 high risk (7 or more)');
        assert.equal(label('single_parameter_red'), 'Single vital sign scoring 3');
        assert.equal(label('repeat_vitals_due'), 'Repeat vitals due (NEWS2 is 4)');
        assert.equal(label('stroke_signs_fast_positive'), 'Stroke signs (FAST positive)');
        assert.equal(label('chest_pain_with_low_sbp'), 'Chest pain with low blood pressure');
    });

    test('every R8 drug allergy flag gets "Drug allergy: <drug>"', () => {
        for (const drug of Object.keys(ALLERGY_CONFLICTS)) {
            assert.equal(label(`drug_allergy_${drug}`), `Drug allergy: ${drug}`);
        }
    });

    test('no label shows an underscore', () => {
        const ids = [...ROUTES, ...RULES.filter(r => r.flag).map(r => r.flag), 'drug_allergy_codeine'];
        for (const id of ids) assert.ok(!label(id).includes('_'), id);
    });
});

describe('label: fallback and odd input', () => {
    test('unknown id: underscores to spaces, first letter capitalised', () => {
        assert.equal(label('some_new_flag'), 'Some new flag');
        assert.equal(label('triage'), 'Triage');
    });

    test('"drug_allergy_" with no drug falls back instead of "Drug allergy: "', () => {
        assert.equal(label('drug_allergy_'), 'Drug allergy');
    });

    test('never empty: blank, null, numbers -> "Unknown"', () => {
        for (const bad of ['', '   ', null, undefined, 42, {}]) assert.equal(label(bad), 'Unknown');
    });

    test('inherited object keys are not labels', () => {
        assert.equal(label('constructor'), 'Constructor');
        assert.equal(label('toString'), 'ToString');
    });
});
