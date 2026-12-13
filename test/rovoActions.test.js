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
    writeErrorMessage, readBackMissingMessage, readBackFailedMessage, findingSaved, findingAddedReply,
    visitPropertyPath,
} from '../src/shared/rovoActions.js';
import { toIntake, withIntake, withReferral, withConsultationStarted, withFinding, MAX_FINDING_CHARS } from '../src/shared/visitActions.js';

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

describe('add-visit-finding helpers', () => {
    const before = sampleVisit();
    const after = withFinding(before, { stop: 'radiology', text: 'Fracture confirmed' }, NURSE);
    const finding = after.findings.at(-1);

    test('findingSaved: yes when the count went up and this exact finding is there', () => {
        assert.equal(findingSaved(before, after, finding), true);
    });
    test('findingSaved: no when the saved visit is the old one (save lost)', () => {
        assert.equal(findingSaved(before, before, finding), false);
    });
    test('findingSaved: no when an identical text exists but from an earlier save', () => {
        const older = withFinding(before, { stop: 'radiology', text: 'Fracture confirmed' }, NURSE);
        const olderOnly = { ...older, findings: older.findings.map(f => ({ ...f, at: '2000-01-01T00:00:00.000Z' })) };
        assert.equal(findingSaved(before, olderOnly, finding), false);
    });
    test('findingSaved: no for a missing or malformed saved visit', () => {
        assert.equal(findingSaved(before, null, finding), false);
        assert.equal(findingSaved(before, { findings: 'x' }, finding), false);
    });
    test('findingAddedReply reports the saved count', () => {
        assert.deepEqual(findingAddedReply('PF-6', after), { added: true, issueKey: 'PF-6', findings: 1 });
    });
    test('messages name the call and status, never content', () => {
        assert.equal(visitPropertyPath('PF-6'), '/rest/api/3/issue/PF-6/properties/visit');
        assert.match(writeErrorMessage(400, 'PF-6'), /not saved on PF-6 \(Jira 400 on PUT \/rest\/api\/3\/issue\/PF-6\/properties\/visit\)/);
        assert.match(writeErrorMessage(403, 'PF-6'), /permission to change PF-6.*Jira 403 on PUT/);
        assert.match(readBackFailedMessage(500, 'PF-6'), /Jira 500 on GET .*not added twice/);
        assert.match(readBackMissingMessage('PF-6'), /not in the visit when read back/);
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
            calls.push({ method, path, body: options.body, headers: options.headers });
            const r = responses[`${method} ${path}`];
            if (!r) throw new Error(`test set-up: no response for ${method} ${path}`);
            // A Response body can only be read once, so hand out a fresh copy
            // each time (tests may call a handler several times).
            // A function gets the request options, so a fake PUT can store the body.
            return typeof r === 'function' ? r(options) : r.clone();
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
    // A fake Jira that STORES the property: a PUT replaces it, a GET returns
    // whatever is stored now. Tests can break each step separately.
    let stored;
    const ready = () => {
        stored = sampleVisit();
        responses[`GET ${VISIT_PATH}`] = () => json(200, { key: 'visit', value: stored });
        responses['GET /rest/api/3/myself'] = json(200, ME);
        responses[`PUT ${VISIT_PATH}`] = (options) => { stored = JSON.parse(options.body); return json(200); };
    };
    const putCall = () => calls.find(c => c.method === 'PUT');
    const putBody = () => JSON.parse(putCall().body);
    const ADD = { issueKey: 'PF-6', stop: 'radiology', text: 'Fracture confirmed' };

    // --- success ----------------------------------------------------------

    test('success: PUT, read back, then { added: true, findings: n }', async () => {
        ready();
        const reply = await index.addVisitFinding({ ...ADD, issueKey: 'pf-6' });
        assert.deepEqual(reply, { added: true, issueKey: 'PF-6', findings: 1 });
        assert.equal(stored.findings.length, 1);

        // read + myself (in parallel), then PUT, then the read-back GET.
        const order = calls.map(c => `${c.method} ${c.path}`);
        assert.deepEqual(order.slice(2), [`PUT ${VISIT_PATH}`, `GET ${VISIT_PATH}`]);
        assert.deepEqual(order.slice(0, 2).sort(), [`GET ${VISIT_PATH}`, 'GET /rest/api/3/myself'].sort());
        assert.deepEqual(logs, ['addVisitFinding PF-6: finding_added']);
    });

    test('PUT request: property key "visit", JSON header, body is the NEW visit', async () => {
        ready();
        await index.addVisitFinding(ADD);
        const put = putCall();
        assert.equal(put.path, VISIT_PATH);
        assert.equal(put.headers['Content-Type'], 'application/json');
        const saved = putBody();
        const finding = saved.findings.at(-1);
        assert.equal(finding.stop, 'radiology');
        assert.equal(finding.text, 'Fracture confirmed');
        assert.equal(finding.afterReferral, 1);                       // one referral so far
        assert.deepEqual(finding.by, { accountId: 'acc-d', name: 'Dr B' });   // from /myself, no email
        assert.equal(saved.history.at(-1).event, 'finding_added');
        assert.equal(saved.intake.name, 'Test Patient Ravi M');       // rest of the visit kept
    });

    test('a second finding counts up from the saved visit', async () => {
        ready();
        await index.addVisitFinding(ADD);
        assert.deepEqual(await index.addVisitFinding({ ...ADD, text: 'Cast applied' }), { added: true, issueKey: 'PF-6', findings: 2 });
    });

    test(`text of exactly ${MAX_FINDING_CHARS} characters is accepted`, async () => {
        ready();
        const reply = await index.addVisitFinding({ ...ADD, text: 'x'.repeat(MAX_FINDING_CHARS) });
        assert.equal(reply.added, true);
    });

    // --- failure: before any write ----------------------------------------

    test('invalid key: error, Jira never called', async () => {
        assert.deepEqual(await index.addVisitFinding({ issueKey: 'PF 6', stop: 'x', text: 'y' }), { error: INVALID_KEY_MESSAGE });
        assert.equal(calls.length, 0);
    });

    test(`text over ${MAX_FINDING_CHARS} characters: clear error, nothing written`, async () => {
        ready();
        const reply = await index.addVisitFinding({ ...ADD, text: 'x'.repeat(MAX_FINDING_CHARS + 1) });
        assert.match(reply.error, /500 characters or fewer \(this one has 501\)/);
        assert.equal(putCall(), undefined);
    });

    test('blank stop or blank text: error, nothing written', async () => {
        ready();
        assert.match((await index.addVisitFinding({ issueKey: 'PF-6', stop: '  ', text: 'x' })).error, /needs a stop/);
        assert.match((await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology', text: '' })).error, /needs some text/);
        assert.match((await index.addVisitFinding({ issueKey: 'PF-6', stop: 'radiology' })).error, /needs some text/);
        assert.equal(putCall(), undefined);
    });

    test('first read 404 (no visit property): error, nothing written', async () => {
        ready();
        responses[`GET ${VISIT_PATH}`] = json(404);
        assert.deepEqual(await index.addVisitFinding(ADD), { error: jiraErrorMessage(404, 'PF-6') });
        assert.equal(putCall(), undefined);
        assert.deepEqual(logs, ['addVisitFinding PF-6: GET failed, Jira 404']);
    });

    test('/myself fails (401): error, nothing written', async () => {
        ready();
        responses['GET /rest/api/3/myself'] = json(401);
        assert.deepEqual(await index.addVisitFinding(ADD), { error: jiraErrorMessage(401, 'PF-6') });
        assert.equal(putCall(), undefined);
    });

    // --- failure: the PUT -------------------------------------------------

    for (const status of [400, 403, 409, 500]) {
        test(`PUT ${status}: "Jira ${status} on PUT ..." error, status logged, no success log, no read-back`, async () => {
            ready();
            responses[`PUT ${VISIT_PATH}`] = json(status, { errorMessages: ['SECRET-BODY'] });
            const reply = await index.addVisitFinding(ADD);
            assert.deepEqual(reply, { error: writeErrorMessage(status, 'PF-6') });
            assert.match(reply.error, new RegExp(`Jira ${status} on PUT /rest/api/3/issue/PF-6/properties/visit`));
            assert.ok(!reply.error.includes('SECRET'));
            assert.deepEqual(logs, [`addVisitFinding PF-6: PUT failed, Jira ${status}`]);
            assert.equal(calls.filter(c => c.method === 'GET' && c.path === VISIT_PATH).length, 1);   // only the first read
        });
    }

    // --- failure: after a "successful" PUT --------------------------------

    test('PUT says 200 but the finding is not stored: error, no success log (the reported bug)', async () => {
        ready();
        responses[`PUT ${VISIT_PATH}`] = json(204);          // accepted, but nothing changes in the fake
        const reply = await index.addVisitFinding(ADD);
        assert.deepEqual(reply, { error: readBackMissingMessage('PF-6') });
        assert.deepEqual(logs, ['addVisitFinding PF-6: read-back missing finding']);
    });

    test('another save overwrites ours straight after (e.g. a stale panel): error', async () => {
        ready();
        const original = stored;
        responses[`PUT ${VISIT_PATH}`] = (options) => { stored = JSON.parse(options.body); stored = original; return json(200); };
        assert.deepEqual(await index.addVisitFinding(ADD), { error: readBackMissingMessage('PF-6') });
    });

    test('read-back GET fails (500): "may be saved, check first" error', async () => {
        ready();
        let gets = 0;
        responses[`GET ${VISIT_PATH}`] = () => (++gets === 1 ? json(200, { key: 'visit', value: stored }) : json(500));
        const reply = await index.addVisitFinding(ADD);
        assert.deepEqual(reply, { error: readBackFailedMessage(500, 'PF-6') });
        assert.deepEqual(logs, ['addVisitFinding PF-6: READBACK failed, Jira 500']);
    });

    test('read-back returns an empty property: treated as missing (404 on read-back)', async () => {
        ready();
        let gets = 0;
        responses[`GET ${VISIT_PATH}`] = () => (++gets === 1 ? json(200, { key: 'visit', value: stored }) : json(200, { key: 'visit' }));
        assert.deepEqual(await index.addVisitFinding(ADD), { error: readBackFailedMessage(404, 'PF-6') });
    });

    // --- logs ---------------------------------------------------------------

    test('logs never contain the finding text or other visit content', async () => {
        ready();
        await index.addVisitFinding({ ...ADD, text: 'SECRET-FINDING' });
        await index.addVisitFinding({ ...ADD, text: 'SECRET-' + 'x'.repeat(600) });
        responses[`PUT ${VISIT_PATH}`] = json(500, { errorMessages: ['SECRET-BODY'] });
        await index.addVisitFinding({ ...ADD, text: 'SECRET-FINDING' });
        assert.ok(logs.every(l => !l.includes('SECRET')), logs.join('\n'));
        assert.deepEqual(logs, [
            'addVisitFinding PF-6: finding_added',
            'addVisitFinding PF-6: input rejected',
            'addVisitFinding PF-6: PUT failed, Jira 500',
        ]);
    });
});

describe('addComment (template action): no response body in logs or errors', { skip: SKIP }, () => {
    const PATH = '/rest/api/3/issue/10001/comment';

    test('success: logs the length only, never the comment text', async () => {
        responses[`POST ${PATH}`] = json(201, { id: '1' });
        assert.deepEqual(await index.addComment({ issueId: '10001', comment: 'SECRET-COMMENT' }), { success: true, issueId: '10001' });
        assert.deepEqual(logs, ['Added comment (14 chars) to issueId: 10001']);
    });

    test('Jira error: throws and logs the status only', async () => {
        responses[`POST ${PATH}`] = json(400, { errorMessages: ['SECRET-BODY echoing SECRET-COMMENT'] });
        await assert.rejects(index.addComment({ issueId: '10001', comment: 'SECRET-COMMENT' }), (err) => {
            assert.ok(!String(err.message).includes('SECRET'), err.message);
            return true;
        });
        assert.deepEqual(logs, ['addComment 10001: POST failed, Jira 400']);
    });
});

describe('fetchComments is gone', { skip: SKIP }, () => {
    test('index.js no longer exports it', () => assert.equal('fetchComments' in index, false));
});
