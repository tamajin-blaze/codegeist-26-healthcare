// Tests for src/shared/seeder.js ("Load demo data", SOP 5.12).
//
// Run with:   npm test
//
// seedDemoVisits gets its Jira functions passed in, so here we pass fakes
// that record every call. No Forge, no network, no module mocking.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { buildSeedVisit, seedDemoVisits } from '../src/shared/seeder.js';
import { SEED_VISITS } from '../src/shared/seedData.js';
import { STATUS, VISIT_TYPE, NO_VISIT_TYPE_MESSAGE, panelMode } from '../src/shared/workflow.js';
import { currentRoute } from '../src/shared/visit.js';

const SEEDER = { accountId: 'acc-seed', displayName: 'Demo seeder' };

// A fake jira.js. `calls` records [function name, ...args] in order.
// `options` lets a test change what Jira "has".
function fakeJira({ synthetic = [], hasVisitType = true } = {}) {
    const calls = [];
    let n = 0;
    const jira = {
        searchVisits: async (...args) => { calls.push(['searchVisits', ...args]); return synthetic; },
        getVisitTypeId: async (...args) => {
            calls.push(['getVisitTypeId', ...args]);
            // Same behaviour as the real one: no Visit type -> throw the message.
            if (!hasVisitType) throw new Error(NO_VISIT_TYPE_MESSAGE);
            return '7';
        },
        createWorkItem: async (...args) => { calls.push(['createWorkItem', ...args]); n += 1; return { key: `PF-${n}` }; },
        saveVisit: async (...args) => { calls.push(['saveVisit', ...args]); },
        transition: async (...args) => { calls.push(['transition', ...args]); },
        addComment: async (...args) => { calls.push(['addComment', ...args]); },
    };
    const named = (name) => calls.filter(c => c[0] === name);
    return { jira, calls, named };
}

describe('seedDemoVisits: project has no Visit work type', () => {
    test('throws the README message and creates nothing', async () => {
        const { jira, calls, named } = fakeJira({ hasVisitType: false });
        const progress = [];

        await assert.rejects(
            seedDemoVisits({ projectKey: 'PF', user: SEEDER, jira, onProgress: (i, t) => progress.push([i, t]) }),
            { message: 'This project has no Visit work type. Add it first (README step 3).' },
        );

        // Only the two read-only calls happened; no writes of any kind.
        assert.deepEqual(calls.map(c => c[0]), ['searchVisits', 'getVisitTypeId']);
        for (const write of ['createWorkItem', 'saveVisit', 'transition', 'addComment']) {
            assert.equal(named(write).length, 0, `${write} must not be called`);
        }
        assert.deepEqual(progress, []);
    });
});

describe('seedDemoVisits: already loaded', () => {
    test('stops before even looking up the work type', async () => {
        const { jira, calls } = fakeJira({ synthetic: [{ key: 'PF-1' }] });
        assert.deepEqual(await seedDemoVisits({ projectKey: 'PF', user: SEEDER, jira }), { status: 'alreadyLoaded' });
        assert.deepEqual(calls.map(c => c[0]), ['searchVisits']);
        assert.deepEqual(calls[0], ['searchVisits', 'PF', { syntheticOnly: true }]);
    });
});

describe('seedDemoVisits: happy path', () => {
    test('creates all six, one at a time, with the Visit type id', async () => {
        const { jira, named } = fakeJira();
        const progress = [];
        const result = await seedDemoVisits({ projectKey: 'PF', user: SEEDER, jira, onProgress: (i, t) => progress.push(`${i} of ${t}`) });

        assert.equal(result.status, 'done');
        assert.equal(result.keys.length, SEED_VISITS.length);
        assert.deepEqual(progress, SEED_VISITS.map((_, i) => `${i + 1} of ${SEED_VISITS.length}`));

        const creates = named('createWorkItem');
        assert.equal(creates.length, SEED_VISITS.length);
        for (const [i, [, project, typeId, summary]] of creates.entries()) {
            assert.equal(project, 'PF');
            assert.equal(typeId, '7');
            assert.equal(summary, `${SEED_VISITS[i].name} - ${SEED_VISITS[i].complaint}`);
        }
        // Registered seed (Kabir) gets no property; the other five do.
        assert.equal(named('saveVisit').length, SEED_VISITS.filter(s => s.demo.targetStatus !== 'Registered').length);
        assert.equal(named('transition').length, SEED_VISITS.reduce((sum, s) => sum + s.demo.path.length, 0));
        assert.equal(named('addComment').length, SEED_VISITS.filter(s => s.demo.referrals.length > 0).length);
    });
});

describe('buildSeedVisit: each seed lands on the right panel screen', () => {
    const SCREEN = {
        [STATUS.REGISTERED]: 'intake', [STATUS.TRIAGED]: 'triage', [STATUS.REFERRED]: 'referred',
        [STATUS.IN_CONSULTATION]: 'consultation', [STATUS.DONE]: 'done',
    };
    for (const seed of SEED_VISITS) {
        test(`${seed.name} -> ${seed.demo.targetStatus} shows ${SCREEN[seed.demo.targetStatus]}`, () => {
            const visit = buildSeedVisit(seed, SEEDER);
            if (seed.demo.targetStatus === 'Registered') {
                assert.equal(visit, null);
                return;
            }
            assert.equal(visit.synthetic, true);
            assert.equal(visit.history.at(-1).event, 'seeded');
            assert.equal(visit.triage.route, seed.expected.route);
            assert.deepEqual(visit.referrals.map(r => r.route), seed.demo.referrals);
            assert.deepEqual(visit.findings.map(f => f.afterReferral), seed.demo.findingAfterReferral);
            assert.deepEqual(panelMode(seed.demo.targetStatus, visit, VISIT_TYPE), { mode: SCREEN[seed.demo.targetStatus] });
        });
    }

    test('Lakshmi ends at orthopedics, after radiology', () => {
        const lakshmi = SEED_VISITS.find(s => s.name.endsWith('Lakshmi R'));
        assert.equal(currentRoute(buildSeedVisit(lakshmi, SEEDER)), 'orthopedics');
    });
});
