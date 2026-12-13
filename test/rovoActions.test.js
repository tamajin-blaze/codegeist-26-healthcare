// Tests for the Rovo actions (SOP 5.11):
//   1. src/shared/rovoActions.js : key checks, error wording, reply shape
//   2. src/index.js handlers     : getVisitBrief / addVisitFinding against a
//      fake Jira (needs --experimental-test-module-mocks; `npm test` has it)
//
// Run with:   npm test

import { test, describe, mock, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
    normaliseIssueKey, INVALID_KEY_MESSAGE, jiraErrorMessage, UNEXPECTED_MESSAGE, briefReply,
} from '../src/shared/rovoActions.js';
import { toIntake, withIntake, withReferral, withConsultationStarted, MAX_FINDING_CHARS } from '../src/shared/visitActions.js';

const RECEPTION = { accountId: 'acc-r', displayName: 'Reception desk' };
const NURSE = { accountId: 'acc-n', displayName: 'Nurse A' };

// A visit at its first stop (emergency, In Consultation), with no findings yet.
function sampleVisit() {
    const v = withIntake(null, toIntake({
        name: 'Test Patient Ravi M', age: '58', sex: 'M', complaint: 'chest pain',
        hr: '118', sbp: '88', spo2: '93', temp: '36.8', rr: '24', allergies: 'aspirin',
        notes: 'SECRET-NOTE pain for 40 minutes',
    }), RECEPTION);
    return withConsultationStarted(withReferral(v, 'emergency', NURSE), NURSE);
}

// ===========================================================================
// 1. Pure parts
// ===========================================================================

describe('normaliseIssueKey', () => {
    const good = [['PF-4', 'PF-4'], [' pf-4 ', 'PF-4'], ['CARE_2-120', 'CARE_2-120'], ['A-1', 'A-1']];
    for (const [input, expected] of good) {
        test(`${JSON.stringify(input)} -> ${expected}`, () => assert.equal(normaliseIssueKey(input), expected));
    }
    const bad = ['', '   ', 'PF', 'PF-', 'PF-0', 'PF-04', '4-PF', '1PF-4', 'PF 4', 'PF-4/../x',
        'https://x.atlassian.net/browse/PF-4', 'PF-4 and PF-5', null, undefined, 4, {}];
    for (const input of bad) {
        test(`${JSON.stringify(input) ?? String(input)} -> null`, () => assert.equal(normaliseIssueKey(input), null));
    }
});

describe('jiraErrorMessage', () => {
    test('401 / 403 -> permission', () => {
        assert.match(jiraErrorMessage(403, 'PF-4'), /^You do not have permission to see PF-4 \(Jira 403\)\.$/);
        assert.match(jiraErrorMessage(401, 'PF-4'), /permission/);
    });
    test('404 -> no visit data, with the possible reasons', () => {
        assert.match(jiraErrorMessage(404, 'PF-4'), /^No visit data found on PF-4\./);
        assert.match(jiraErrorMessage(404, 'PF-4'), /no intake has been saved/);
    });
    test('anything else -> generic, with the status', () => {
        assert.equal(jiraErrorMessage(500, 'PF-4'), 'Jira returned an error for PF-4 (Jira 500). Try again in a moment.');
    });
});

describe('briefReply', () => {
    test('found, key, and the same text renderText(buildBrief()) gives', () => {
        const reply = briefReply('PF-4', sampleVisit());
        assert.equal(reply.found, true);
        assert.equal(reply.issueKey, 'PF-4');
        assert.match(reply.brief, /^Test Patient Ravi M, 58 M\nRoute: Emergency\n/);
        assert.ok(reply.brief.includes('- Drug allergy: aspirin [R8 · triage · '));
    });
});

// ===========================================================================
// 2. Handlers in src/index.js, with @forge/api replaced by a fake
// ===========================================================================

const canMock = typeof mock.module === 'function';
const SKIP = canMock ? false : 'needs: node --test --experimental-test-module-mocks';
if (!canMock) test('index.js handler tests (run with npm test)', { skip: SKIP }, () => {});

let calls;        // every request: { method, path, body }
let responses;    // 'METHOD path' -> Response (or a function returning one)
let logs;         // everything written with console.log / console.error

// route`...` in @forge/api builds a safe path; the fake encodes values the same way.
const fakeRoute = (strings, ...values) =>
    strings.reduce((out, s, i) => out + s + (i < values.length ? encodeURIComponent(values[i]) : ''), '');

const fakeApi = {
    asUser: () => ({
        requestJira: async (path, options = {}) => {
            const method = options.method ?? 'GET';
            calls.push({ method, path, body: options.body });
            const r = responses[`${method} ${path}`];
            if (!r) throw new Error(`test set-up: no response for ${method} ${path}`);
            // A Response body can only be read once, so hand out a fresh copy
            // each time (tests may call a handler several times).
            return typeof r === 'function' ? r() : r.clone();
        },
    }),
};

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });

let index;
before(async () => {
    if (!canMock) return;
    mock.module('@forge/api', { defaultExport: fakeApi, namedExports: { route: fakeRoute } });
    index = await import('../src/index.js');
});

beforeEach(() => {
    calls = [];
    responses = {};
    logs = [];
    mock.method(console, 'log', (...a) => logs.push(a.join(' ')));
    mock.method(console, 'error', (...a) => logs.push(a.join(' ')));
});
afterEach(() => mock.restoreAll());

const VISIT_PATH = '/rest/api/3/issue/PF-6/properties/visit';
const ME = { accountId: 'acc-d', displayName: 'Dr B', emailAddress: 'secret@example.com' };

describe('getVisitBrief', { skip: SKIP }, () => {
    test('valid key: reads the property as the user, returns the brief', async () => {
        responses[`GET ${VISIT_PATH}`] = json(200, { key: 'visit', value: sampleVisit() });
        const reply = await index.getVisitBrief({ issueKey: ' pf-6 ' });
        assert.equal(reply.found, true);
        assert.equal(reply.issueKey, 'PF-6');
        assert.match(reply.brief, /Route: Emergency/);
        assert.deepEqual(calls.map(c => `${c.method} ${c.path}`), [`GET ${VISIT_PATH}`]);
    });

    test('invalid key: error, and Jira is never called', async () => {
        assert.deepEqual(await index.getVisitBrief({ issueKey: 'not a key' }), { error: INVALID_KEY_MESSAGE });
        assert.deepEqual(await index.getVisitBrief({}), { error: INVALID_KEY_MESSAGE });
        assert.deepEqual(await index.getVisitBrief(undefined), { error: INVALID_KEY_MESSAGE });
        assert.equal(calls.length, 0);
    });

    test('404 (no visit property): { error }, not "Not recorded"', async () => {
        responses[`GET ${VISIT_PATH}`] = json(404, { errorMessages: ['not found'] });
        assert.deepEqual(await index.getVisitBrief({ issueKey: 'PF-6' }), { error: jiraErrorMessage(404, 'PF-6') });
    });

    test('property exists but has no value: treated as no visit data', async () => {
        responses[`GET ${VISIT_PATH}`] = json(200, { key: 'visit' });
        assert.deepEqual(await index.getVisitBrief({ issueKey: 'PF-6' }), { error: jiraErrorMessage(404, 'PF-6') });
    });

    test('403: permission message', async () => {
        responses[`GET ${VISIT_PATH}`] = json(403, { errorMessages: ['SECRET-BODY'] });
        const reply = await index.getVisitBrief({ issueKey: 'PF-6' });
        assert.deepEqual(reply, { error: jiraErrorMessage(403, 'PF-6') });
        assert.ok(!JSON.stringify(reply).includes('SECRET'));
    });

    test('broken JSON: generic message; the parse error (which quotes data) is not logged', async () => {
        responses[`GET ${VISIT_PATH}`] = () => new Response('{"value": SECRET-NOTE', { status: 200 });
        assert.deepEqual(await index.getVisitBrief({ issueKey: 'PF-6' }), { error: UNEXPECTED_MESSAGE });
        assert.ok(logs.every(l => !l.includes('SECRET')), logs.join('\n'));
        assert.ok(logs.some(l => l.startsWith('getVisitBrief PF-6: unexpected')));
    });

    test('logs hold the key and outcome only, never visit content', async () => {
        responses[`GET ${VISIT_PATH}`] = json(200, { key: 'visit', value: sampleVisit() });
        await index.getVisitBrief({ issueKey: 'PF-6' });
        assert.deepEqual(logs, ['getVisitBrief PF-6: ok']);
    });
});

describe('addVisitFinding', { skip: SKIP }, () => {
    const ready = () => {
        responses[`GET ${VISIT_PATH}`] = json(200, { key: 'visit', value: sampleVisit() });
        responses['GET /rest/api/3/myself'] = json(200, ME);
        responses[`PUT ${VISIT_PATH}`] = json(200);
    };
    const putBody = () => JSON.parse(calls.find(c => c.method === 'PUT').body);

    test('appends the finding (stamped, afterReferral) and writes the visit back', async () => {
        ready();
        const reply = await index.addVisitFinding({ issueKey: 'pf-6', stop: 'radiology', text: 'Fracture confirmed' });
        assert.deepEqual(reply, { added: true, issueKey: 'PF-6' });

        const saved = putBody();
        const finding = saved.findings.at(-1);
        assert.equal(finding.stop, 'radiology');
        assert.equal(finding.text, 'Fracture confirmed');
        assert.equal(finding.afterReferral, 1);                       // one referral so far
        assert.deepEqual(finding.by, { accountId: 'acc-d', name: 'Dr B' });   // from /myself, no email
        assert.equal(saved.history.at(-1).event, 'finding_added');
        assert.equal(saved.intake.name, 'Test Patient Ravi M');       // rest of the visit kept
    });

    test(`text of exactly ${MAX_FINDING_CHARS} characters is accepted`, async () => {
        ready();
        const reply = await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'x'.repeat(MAX_FINDING_CHARS) });
        assert.equal(reply.added, true);
    });

    test(`text over ${MAX_FINDING_CHARS} characters: clear error, nothing written`, async () => {
        ready();
        const reply = await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'x'.repeat(MAX_FINDING_CHARS + 1) });
        assert.match(reply.error, /500 characters or fewer \(this one has 501\)/);
        assert.equal(calls.some(c => c.method === 'PUT'), false);
    });

    test('blank stop or blank text: error, nothing written', async () => {
        ready();
        assert.match((await index.addVisitFinding({ issueKey: 'PF-6', stop: '  ', text: 'x' })).error, /needs a stop/);
        assert.match((await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: '' })).error, /needs some text/);
        assert.match((await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology' })).error, /needs some text/);
        assert.equal(calls.some(c => c.method === 'PUT'), false);
    });

    test('invalid key: error, Jira never called', async () => {
        assert.deepEqual(await index.addVisitFinding({ issueKey: 'PF 6', stop: 'x', text: 'y' }), { error: INVALID_KEY_MESSAGE });
        assert.equal(calls.length, 0);
    });

    test('no visit property (404): error, nothing written', async () => {
        ready();
        responses[`GET ${VISIT_PATH}`] = json(404);
        assert.deepEqual(await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'x' }),
            { error: jiraErrorMessage(404, 'PF-6') });
        assert.equal(calls.some(c => c.method === 'PUT'), false);
    });

    test('save refused (403): permission error', async () => {
        ready();
        responses[`PUT ${VISIT_PATH}`] = json(403, { errorMessages: ['SECRET-BODY'] });
        assert.deepEqual(await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'x' }),
            { error: jiraErrorMessage(403, 'PF-6') });
    });

    test('logs never contain the finding text or other visit content', async () => {
        ready();
        await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'SECRET-FINDING' });
        await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'SECRET-' + 'x'.repeat(600) });
        responses[`PUT ${VISIT_PATH}`] = json(500, { errorMessages: ['SECRET-BODY'] });
        await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: 'SECRET-FINDING' });
        assert.ok(logs.length >= 3);
        assert.ok(logs.every(l => !l.includes('SECRET')), logs.join('\n'));
        assert.deepEqual(logs, [
            'addVisitFinding PF-6: finding_added',
            'addVisitFinding PF-6: input rejected',
            'addVisitFinding PF-6: Jira 500',
        ]);
    });
});

describe('fetchComments is gone', { skip: SKIP }, () => {
    test('index.js no longer exports it', () => assert.equal('fetchComments' in index, false));
});
