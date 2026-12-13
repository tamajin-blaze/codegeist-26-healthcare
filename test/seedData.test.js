// Tests for src/shared/seedData.js (SOP section 5.6: demo visits).
//
// Run with:   node --test
//
// The seeder walks each visit's demo.path in real Jira, where a wrong
// transition name or an impossible step only shows up as an error halfway
// through loading demo data. These tests catch that offline:
//   1. The teammate's fields were copied faithfully (only the two agreed
//      expected.redFlags fixes differ from data/synthetic_visits.json).
//   2. Each demo.path is a legal walk through the README workflow and ends in
//      demo.targetStatus.
//   3. demo.referrals and demo.findingAfterReferral agree with the path.
//   4. The table in SOP 5.6: which visit ends in which status.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SEED_VISITS } from '../src/shared/seedData.js';

// The workflow from README section 4, as { transitionName: [from, to] }.
// 'Create' is left out: every work item starts in Registered.
const WORKFLOW = {
    'Registered-to-Triaged': ['Registered', 'Triaged'],
    'Triaged-to-Referred': ['Triaged', 'Referred'],
    'Referred-to-Triaged': ['Referred', 'Triaged'],
    'Referred-to-InConsultation': ['Referred', 'In Consultation'],
    'InConsultation-to-Referred': ['In Consultation', 'Referred'],
    'InConsultation-to-Done': ['In Consultation', 'Done'],
};

// Walk a list of transition names from Registered. Returns the final status,
// or throws naming the step that is not allowed.
function walk(path) {
    let status = 'Registered';
    for (const name of path) {
        assert.ok(Object.hasOwn(WORKFLOW, name), `unknown transition "${name}"`);
        const [from, to] = WORKFLOW[name];
        assert.equal(status, from, `"${name}" can't run from status "${status}"`);
        status = to;
    }
    return status;
}

const byFirstName = (first) => SEED_VISITS.find(v => v.name.includes(` ${first} `));

// ---------------------------------------------------------------------------
// 1. Faithful copy of the teammate's data
// ---------------------------------------------------------------------------

describe('copied from data/synthetic_visits.json', () => {
    const source = JSON.parse(
        readFileSync(new URL('../data/synthetic_visits.json', import.meta.url), 'utf8'),
    );

    test('same six visits, same order', () => {
        assert.deepEqual(SEED_VISITS.map(v => v.name), source.map(v => v.name));
    });

    for (const original of source) {
        test(`${original.name}: teammate fields unchanged`, () => {
            const seed = SEED_VISITS.find(v => v.name === original.name);
            // Rest syntax: copy every field except expected and demo.
            const { expected: _e, demo: _d, ...seedFields } = seed;
            const { expected: _o, ...originalFields } = original;
            assert.deepEqual(seedFields, originalFields);
            assert.equal(seed.expected.route, original.expected.route);
        });
    }

    test('only the two agreed redFlags fixes differ', () => {
        const changed = source
            .filter(o => {
                const seed = SEED_VISITS.find(v => v.name === o.name);
                return JSON.stringify([...seed.expected.redFlags].sort())
                    !== JSON.stringify([...o.expected.redFlags].sort());
            })
            .map(o => o.name);
        assert.deepEqual(changed, ['Test Patient Ravi M', 'Test Patient Meera S']);

        assert.ok(byFirstName('Ravi').expected.redFlags.includes('single_parameter_red'));
        assert.ok(!byFirstName('Meera').expected.redFlags.includes('onset_within_hours'));
    });
});

// ---------------------------------------------------------------------------
// 2 & 3. Each demo block is internally consistent
// ---------------------------------------------------------------------------

describe('demo blocks', () => {
    for (const v of SEED_VISITS) {
        describe(v.name, () => {
            const { targetStatus, path, referrals, findingAfterReferral } = v.demo;

            test(`path is legal and ends in ${targetStatus}`, () => {
                assert.equal(walk(path), targetStatus);
            });

            test('one referral per "...-to-Referred" transition', () => {
                const intoReferred = path.filter(name => WORKFLOW[name][1] === 'Referred').length;
                assert.equal(referrals.length, intoReferred);
                for (const route of referrals) assert.equal(typeof route, 'string');
            });

            test('findingAfterReferral lines up with findings', () => {
                if (targetStatus === 'Registered') {
                    // No property is seeded, so nothing to line up.
                    assert.deepEqual(findingAfterReferral, []);
                    return;
                }
                assert.equal(findingAfterReferral.length, v.findings.length);
                for (const n of findingAfterReferral) {
                    assert.ok(Number.isInteger(n) && n >= 0 && n <= referrals.length,
                        `afterReferral ${n} must be 0..${referrals.length}`);
                }
                // Findings are written in order, so the numbers never go down.
                const sorted = [...findingAfterReferral].sort((a, b) => a - b);
                assert.deepEqual(findingAfterReferral, sorted);
            });
        });
    }
});

// ---------------------------------------------------------------------------
// 4. SOP 5.6 table: the queue shows every stage
// ---------------------------------------------------------------------------

describe('SOP 5.6 target states', () => {
    const table = {
        Kabir: 'Registered',
        Ravi: 'Triaged',
        Imran: 'Triaged',
        Meera: 'Referred',
        Lakshmi: 'In Consultation',
        Asha: 'Done',
    };
    for (const [first, status] of Object.entries(table)) {
        test(`${first} ends in ${status}`, () => {
            assert.equal(byFirstName(first).demo.targetStatus, status);
        });
    }

    test('every workflow status appears at least once', () => {
        const statuses = new Set(SEED_VISITS.map(v => v.demo.targetStatus));
        assert.deepEqual([...statuses].sort(),
            ['Done', 'In Consultation', 'Referred', 'Registered', 'Triaged']);
    });

    test('Meera: one referral to emergency', () => {
        assert.deepEqual(byFirstName('Meera').demo.referrals, ['emergency']);
    });

    test('Lakshmi: two referrals, three findings (triage, radiology, pharmacy)', () => {
        const lakshmi = byFirstName('Lakshmi');
        assert.equal(lakshmi.demo.referrals.length, 2);
        assert.deepEqual(lakshmi.findings.map(f => f.stop), ['triage', 'radiology', 'pharmacy']);
    });

    test("Lakshmi's path matches the SOP example exactly", () => {
        assert.deepEqual(byFirstName('Lakshmi').demo.path, [
            'Registered-to-Triaged', 'Triaged-to-Referred', 'Referred-to-InConsultation',
            'InConsultation-to-Referred', 'Referred-to-InConsultation',
        ]);
    });
});
