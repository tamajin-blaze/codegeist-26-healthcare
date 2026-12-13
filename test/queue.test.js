// Tests for src/shared/queue.js (SOP 5.12: Queue and Rules tables).
//
// Run with:   npm test

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { queueRows, rulesRows, NONE, NEWS2_CITATION } from '../src/shared/queue.js';
import { RULES } from '../src/shared/rules.js';
import { SEED_VISITS } from '../src/shared/seedData.js';
import { buildSeedVisit } from '../src/shared/seeder.js';

const USER = { accountId: 'acc-1', displayName: 'Tester' };

// A fake search result, shaped like jira.searchVisits() returns.
const issue = (key, visit, status = 'Triaged', summary = `Summary ${key}`) => ({
    key, fields: { summary, status: { name: status } }, properties: visit === undefined ? {} : { visit },
});
// Smallest visit that gives a route (and optional flags / NEWS2).
const triaged = (route, { redFlags = [], news2 = null, name = 'P' } = {}) => ({
    intake: { name }, triage: { route, redFlags, news2 }, referrals: [], findings: [], history: [],
});

describe('queueRows: sort order', () => {
    test('emergency, then urgent_review, then others; newest-first kept inside each group', () => {
        const rows = queueRows([
            issue('PF-9', triaged('orthopedics')),
            issue('PF-8', triaged('urgent_review')),
            issue('PF-7', null),                       // no visit yet
            issue('PF-6', triaged('emergency')),
            issue('PF-5', triaged('dermatology')),
            issue('PF-4', triaged('urgent_review')),
            issue('PF-3', triaged('emergency')),
        ]);
        assert.deepEqual(rows.map(r => r.key), ['PF-6', 'PF-3', 'PF-8', 'PF-4', 'PF-9', 'PF-7', 'PF-5']);
    });

    test('the latest referral decides, not the triage suggestion', () => {
        const v = { ...triaged('orthopedics'), referrals: [{ route: 'emergency' }] };
        const rows = queueRows([issue('PF-1', triaged('radiology')), issue('PF-2', v)]);
        assert.deepEqual(rows.map(r => [r.key, r.route]), [['PF-2', 'emergency'], ['PF-1', 'radiology']]);
    });

    test('does not reorder the array it was given', () => {
        const input = [issue('PF-1', triaged('pharmacy')), issue('PF-2', triaged('emergency'))];
        queueRows(input);
        assert.deepEqual(input.map(i => i.key), ['PF-1', 'PF-2']);
    });

    test('empty or missing input -> no rows', () => {
        assert.deepEqual(queueRows([]), []);
        assert.deepEqual(queueRows(), []);
    });
});

describe('queueRows: row contents', () => {
    test('a triaged visit', () => {
        const [row] = queueRows([issue('PF-2', triaged('urgent_review', {
            name: 'Test Patient Ravi M', redFlags: ['a', 'b', 'c'], news2: { total: 9 },
        }), 'Referred')]);
        assert.deepEqual(row, {
            key: 'PF-2', href: '/browse/PF-2', patient: 'Test Patient Ravi M', status: 'Referred',
            route: 'urgent_review', routeLabel: 'Urgent review', redFlags: 3, news2: 9,
        });
    });

    test('NEWS2 total of 0 is shown as 0, not "–"', () => {
        const [row] = queueRows([issue('PF-1', triaged('general_medicine', { news2: { total: 0 } }))]);
        assert.equal(row.news2, 0);
    });

    test('no visit property: summary as patient, dashes, 0 flags', () => {
        const [row] = queueRows([issue('PF-7', undefined, 'Registered', 'Test Patient Kabir D - rash')]);
        assert.equal(row.patient, 'Test Patient Kabir D - rash');
        assert.equal(row.status, 'Registered');
        assert.equal(row.route, null);
        assert.equal(row.routeLabel, NONE);
        assert.equal(row.redFlags, 0);
        assert.equal(row.news2, NONE);
    });

    test('NEWS2 not scored (child: news2 null) -> "–"', () => {
        const [row] = queueRows([issue('PF-1', triaged('dermatology', { news2: null }))]);
        assert.equal(row.news2, NONE);
    });

    test('missing fields do not crash', () => {
        const [row] = queueRows([{ key: 'PF-1' }]);
        assert.equal(row.patient, NONE);
        assert.equal(row.status, NONE);
    });

    test('seeded demo visits: emergencies at the top', () => {
        const issues = SEED_VISITS.map((s, i) => issue(`PF-${i + 1}`, buildSeedVisit(s, USER) ?? undefined, s.demo.targetStatus));
        const rows = queueRows(issues);
        const ranks = rows.map(r => (r.route === 'emergency' ? 0 : r.route === 'urgent_review' ? 1 : 2));
        assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
        assert.equal(rows[0].route, 'emergency');
    });
});

describe('rulesRows', () => {
    const rows = rulesRows();

    test('one row per rule, same order, ids unchanged', () => {
        assert.deepEqual(rows.map(r => r.id), RULES.map(r => r.id));
    });

    test('labels for route and flag; dashes when a rule has neither', () => {
        const r1 = rows.find(r => r.id === 'R1');
        assert.equal(r1.route, 'Emergency');
        assert.equal(typeof r1.flag, 'string');
        assert.notEqual(r1.flag, 'news2_high_risk');       // label, not the id

        const r9 = rows.find(r => r.id === 'R9');
        assert.equal(r9.route, NONE);
        assert.equal(r9.flag, NONE);
    });

    test('R8 (one flag per drug) shows the pattern', () => {
        assert.equal(rows.find(r => r.id === 'R8').flag, 'Drug allergy: <drug>');
    });

    test('condition and reason copied as written', () => {
        for (const [i, rule] of RULES.entries()) {
            assert.equal(rows[i].condition, rule.condition);
            assert.equal(rows[i].reason, rule.reason);
        }
    });

    test('citation text', () => {
        assert.equal(NEWS2_CITATION, 'NEWS2, Royal College of Physicians 2017; adults 16+, assumes alert and on room air');
    });
});
