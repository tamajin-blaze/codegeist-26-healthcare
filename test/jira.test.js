// Tests for src/frontend/jira.js (SOP section 5.8).
//
// Run with:   node --test --experimental-test-module-mocks
//
// jira.js imports requestJira from @forge/bridge, which only works inside
// Forge (importing it in plain Node throws). So these tests swap the whole
// module for a fake using node:test's mock.module(). On Node 24 that feature
// is behind the --experimental-test-module-mocks flag; without the flag this
// file SKIPS (it shows as "skipped" in the summary) instead of failing.
//
// The fake requestJira records every request and answers from a queue of
// real `Response` objects, so status codes and empty bodies behave exactly as
// they would in the browser.

import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const canMock = typeof mock.module === 'function';
const SKIP = canMock ? false : 'needs: node --test --experimental-test-module-mocks';

// A skipped describe() block counts as 0 tests, so a plain `node --test`
// summary would hide it. This one placeholder makes it show as "skipped 1".
if (!canMock) test('jira.js tests (run with --experimental-test-module-mocks)', { skip: SKIP }, () => {});

// ---------------------------------------------------------------------------
// Fake requestJira
// ---------------------------------------------------------------------------

let calls = [];       // every request: { path, options }
let replies = [];     // queued Responses, used in order

function fakeRequestJira(path, options = {}) {
    calls.push({ path, options });
    const next = replies.shift();
    if (!next) throw new Error(`test set-up: no reply queued for ${path}`);
    return Promise.resolve(next);
}

// Queue a reply. A body object is sent as JSON; 204 must have no body.
function reply(status, body) {
    const text = body === undefined ? null : JSON.stringify(body);
    replies.push(new Response(text, { status }));
}

// fresh() adds `_=<unique>` to read URLs so no cache can answer them.
// plain(path) checks that parameter is there and returns the path without it.
// Uses only the LAST `_=` so a real `_` inside a JQL value is not touched.
function plain(path) {
    const m = /[?&]_=([^&]+)$/.exec(path);
    assert.ok(m, `expected a cache-busting _= parameter on ${path}`);
    return path.slice(0, m.index);
}

let jira;   // the module under test, loaded after the mock is in place

before(async () => {
    if (!canMock) return;
    mock.module('@forge/bridge', { namedExports: { requestJira: fakeRequestJira } });
    jira = await import('../src/frontend/jira.js');
});

beforeEach(() => {
    calls = [];
    replies = [];
});

// ---------------------------------------------------------------------------
// call() behaviour, seen through the exported functions
// ---------------------------------------------------------------------------

describe('jira.js', { skip: SKIP }, () => {
    describe('getMe', () => {
        test('GET /myself, returns only accountId and displayName', async () => {
            reply(200, { accountId: 'acc-1', displayName: 'Nurse A', emailAddress: 'x@example.com' });
            assert.deepEqual(await jira.getMe(), { accountId: 'acc-1', displayName: 'Nurse A' });
            assert.equal(calls[0].path, '/rest/api/3/myself');
            assert.equal(calls[0].options.headers.Accept, 'application/json');
        });

        test('error message names status, method and path, never the body', async () => {
            reply(403, { errorMessages: ['SECRET patient text'] });
            await assert.rejects(jira.getMe(), (err) => {
                assert.equal(err.message, 'Jira 403 on GET /rest/api/3/myself');
                assert.ok(!err.message.includes('SECRET'));
                return true;
            });
        });
    });

    describe('fresh reads (stale cache fix)', () => {
        test('fresh(): adds _= with ? or &, and never repeats', () => {
            const a = jira.fresh('/rest/api/3/issue/PF-4/properties/visit');
            const b = jira.fresh('/rest/api/3/issue/PF-4/properties/visit');
            assert.match(a, /^\/rest\/api\/3\/issue\/PF-4\/properties\/visit\?_=\d+-\d+$/);
            assert.notEqual(a, b);
            assert.match(jira.fresh('/x?fields=status'), /^\/x\?fields=status&_=\d+-\d+$/);
        });

        test('getVisit twice: two different URLs, so the second cannot come from a cache', async () => {
            reply(200, { key: 'visit', value: { findings: [1, 2, 3] } });
            reply(200, { key: 'visit', value: { findings: [1, 2, 3, 4, 5, 6] } });
            await jira.getVisit('PF-22');
            const second = await jira.getVisit('PF-22');
            assert.notEqual(calls[0].path, calls[1].path);
            assert.equal(plain(calls[0].path), plain(calls[1].path));
            assert.equal(second.findings.length, 6);
        });

        test('every read whose answer changes is fresh; writes are not', async () => {
            reply(200, { key: 'visit', value: {} });                       // getVisit
            reply(200, { fields: { status: { name: 'Triaged' } } });         // getStatus
            reply(200, { fields: { status: { name: 'Triaged' }, issuetype: { name: 'Visit' } } }); // getWorkItem
            reply(200, { transitions: [{ id: '5', name: 'Triaged-to-Referred' }] }); // transition: list
            reply(204);                                                     // transition: POST
            reply(200, { issues: [] });                                     // searchVisits
            reply(200);                                                     // saveVisit
            await jira.getVisit('PF-4');
            await jira.getStatus('PF-4');
            await jira.getWorkItem('PF-4');
            await jira.transition('PF-4', 'Triaged-to-Referred');
            await jira.searchVisits('PF');
            await jira.saveVisit('PF-4', { a: 1 });

            const isFresh = (c) => /[?&]_=\d+-\d+$/.test(c.path);
            const method = (c) => c.options.method ?? 'GET';
            for (const c of calls) {
                assert.equal(isFresh(c), method(c) === 'GET', `${method(c)} ${c.path}`);
            }
        });

        test('error messages show the plain path, without _=', async () => {
            reply(500);
            await assert.rejects(jira.getWorkItem('PF-4'), { message: 'Jira 500 on GET /rest/api/3/issue/PF-4?fields=status,issuetype' });
        });
    });

    describe('getVisit', () => {
        test('returns the stored value', async () => {
            reply(200, { key: 'visit', value: { schemaVersion: 1, triage: null } });
            assert.deepEqual(await jira.getVisit('PF-4'), { schemaVersion: 1, triage: null });
            assert.equal(plain(calls[0].path), '/rest/api/3/issue/PF-4/properties/visit');
        });

        test('404 (no property yet) is a normal answer: null', async () => {
            reply(404, { errorMessages: ['not found'] });
            assert.equal(await jira.getVisit('PF-4'), null);
        });

        test('other errors throw without the body', async () => {
            reply(500, { errorMessages: ['SECRET'] });
            await assert.rejects(jira.getVisit('PF-4'),
                { message: 'Jira 500 on GET /rest/api/3/issue/PF-4/properties/visit' });
        });

        test('key is URL-encoded in the path', async () => {
            reply(404);
            await jira.getVisit('PF 4/../x');
            assert.equal(plain(calls[0].path), '/rest/api/3/issue/PF%204%2F..%2Fx/properties/visit');
        });
    });

    describe('saveVisit', () => {
        test('PUTs the JSON visit; empty 200/201 bodies are fine', async () => {
            reply(201);                     // created, no body
            reply(200);                     // updated, no body
            const visit = { schemaVersion: 1, history: [] };
            assert.equal(await jira.saveVisit('PF-4', visit), undefined);
            await jira.saveVisit('PF-4', visit);
            assert.equal(calls[0].options.method, 'PUT');
            assert.equal(calls[0].path, '/rest/api/3/issue/PF-4/properties/visit');
            assert.deepEqual(JSON.parse(calls[0].options.body), visit);
        });

        test('over 32768 bytes: throws before calling Jira, message has no content', async () => {
            const big = { notes: 'é'.repeat(17000) };   // 17000 chars, 34000+ bytes
            await assert.rejects(jira.saveVisit('PF-4', big), (err) => {
                assert.match(err.message, /too large/);
                assert.ok(!err.message.includes('é'));
                return true;
            });
            assert.equal(calls.length, 0);
        });

        test('error on save throws', async () => {
            reply(400);
            await assert.rejects(jira.saveVisit('PF-4', { a: 1 }),
                { message: 'Jira 400 on PUT /rest/api/3/issue/PF-4/properties/visit' });
        });
    });

    describe('getStatus', () => {
        test('returns fields.status.name', async () => {
            reply(200, { key: 'PF-4', fields: { status: { name: 'Triaged' }, summary: 's' } });
            assert.equal(await jira.getStatus('PF-4'), 'Triaged');
            assert.equal(plain(calls[0].path), '/rest/api/3/issue/PF-4?fields=status,summary');
        });
    });

    describe('getWorkItem', () => {
        test('one request for status and work type', async () => {
            reply(200, { key: 'PF-4', fields: { status: { name: 'Referred' }, issuetype: { name: 'Visit' } } });
            assert.deepEqual(await jira.getWorkItem('PF-4'), { status: 'Referred', issueType: 'Visit' });
            assert.equal(plain(calls[0].path), '/rest/api/3/issue/PF-4?fields=status,issuetype');
        });

        test('missing fields give null, not a crash', async () => {
            reply(200, { key: 'PF-4', fields: {} });
            assert.deepEqual(await jira.getWorkItem('PF-4'), { status: null, issueType: null });
        });
    });

    describe('transition', () => {
        test('looks up the id by name, then POSTs it (204 No Content)', async () => {
            reply(200, { transitions: [
                { id: '11', name: 'Registered-to-Triaged' },
                { id: '21', name: 'Triaged-to-Referred' },
            ] });
            reply(204);
            await jira.transition('PF-4', 'Triaged-to-Referred');
            assert.equal(calls[1].options.method, 'POST');
            assert.equal(calls[1].path, '/rest/api/3/issue/PF-4/transitions');
            assert.deepEqual(JSON.parse(calls[1].options.body), { transition: { id: '21' } });
        });

        test('unknown name: README hint, and no POST is sent', async () => {
            reply(200, { transitions: [{ id: '11', name: 'Registered-to-Triaged' }] });
            await assert.rejects(jira.transition('PF-4', 'Triaged-to-Done'), {
                message: 'Transition Triaged-to-Done not found: check the workflow setup in the README',
            });
            assert.equal(calls.length, 1);
        });

        test('match is exact (case matters)', async () => {
            reply(200, { transitions: [{ id: '11', name: 'registered-to-triaged' }] });
            await assert.rejects(jira.transition('PF-4', 'Registered-to-Triaged'), /not found/);
        });
    });

    describe('addComment', () => {
        test('POSTs { body: adf }', async () => {
            reply(201, { id: '10000' });
            const adf = { type: 'doc', version: 1, content: [] };
            await jira.addComment('PF-4', adf);
            assert.equal(calls[0].path, '/rest/api/3/issue/PF-4/comment');
            assert.deepEqual(JSON.parse(calls[0].options.body), { body: adf });
        });
    });

    describe('getVisitTypeId', () => {
        test('prefers Visit', async () => {
            reply(200, { issueTypes: [{ id: '1', name: 'Task' }, { id: '7', name: 'Visit' }] });
            assert.equal(await jira.getVisitTypeId('PF'), '7');
            assert.equal(calls[0].path, '/rest/api/3/issue/createmeta/PF/issuetypes');
        });

        test('no fallback to Task: a project with only Task/Bug throws the README message', async () => {
            reply(200, { issueTypes: [{ id: '1', name: 'Task' }, { id: '2', name: 'Bug' }] });
            await assert.rejects(jira.getVisitTypeId('PF'), {
                message: 'This project has no Visit work type. Add it first (README step 3).',
            });
        });

        test('name must match exactly ("visit" is not "Visit")', async () => {
            reply(200, { issueTypes: [{ id: '3', name: 'visit' }] });
            await assert.rejects(jira.getVisitTypeId('PF'), /no Visit work type/);
        });

        test('empty list (or missing field) throws the same message', async () => {
            reply(200, {});
            await assert.rejects(jira.getVisitTypeId('PF'), /Add it first \(README step 3\)/);
        });

        test('accepts the older `values` field name', async () => {
            reply(200, { values: [{ id: '7', name: 'Visit' }] });
            assert.equal(await jira.getVisitTypeId('PF'), '7');
        });

    });

    describe('createWorkItem', () => {
        test('POSTs project, type, summary and the synthetic label; returns { key }', async () => {
            reply(201, { id: '10001', key: 'PF-9', self: 'https://example/rest/api/3/issue/10001' });
            assert.deepEqual(await jira.createWorkItem('PF', '7', 'Test Patient Ravi M - chest pain'), { key: 'PF-9' });
            assert.deepEqual(JSON.parse(calls[0].options.body), {
                fields: {
                    project: { key: 'PF' },
                    issuetype: { id: '7' },
                    summary: 'Test Patient Ravi M - chest pain',
                    labels: ['synthetic'],
                },
            });
        });
    });

    describe('searchVisits', () => {
        // Decode the jql parameter back out of the recorded path.
        const jqlOf = (path) => new URL(path, 'https://x').searchParams.get('jql');

        test('real queue: whole project, newest first, asks for the visit property', async () => {
            reply(200, { issues: [{ key: 'PF-2', fields: {}, properties: { visit: { schemaVersion: 1 } } }] });
            const issues = await jira.searchVisits('PF');
            assert.equal(issues[0].properties.visit.schemaVersion, 1);
            assert.equal(jqlOf(calls[0].path), 'project = "PF" ORDER BY created DESC');
            const params = new URL(calls[0].path, 'https://x').searchParams;
            assert.equal(params.get('fields'), 'summary,status');
            assert.equal(params.get('properties'), 'visit');
            assert.equal(params.get('maxResults'), '50');
        });

        test('syntheticOnly adds the label filter', async () => {
            reply(200, { issues: [] });
            await jira.searchVisits('PF', { syntheticOnly: true });
            assert.equal(jqlOf(calls[0].path), 'project = "PF" AND labels = synthetic ORDER BY created DESC');
        });

        test('quotes in the project key cannot break out of the JQL string', async () => {
            reply(200, { issues: [] });
            await jira.searchVisits('PF" OR project = "X');
            assert.equal(jqlOf(calls[0].path), 'project = "PF\\" OR project = \\"X" ORDER BY created DESC');
        });

        test('properties not returned: falls back to getVisit per issue, one at a time', async () => {
            reply(200, { issues: [{ key: 'PF-1', fields: {} }, { key: 'PF-2', fields: {} }] });
            reply(200, { key: 'visit', value: { schemaVersion: 1 } });   // PF-1
            reply(404);                                                   // PF-2: no property
            const issues = await jira.searchVisits('PF');
            assert.deepEqual(calls.slice(1).map(c => plain(c.path)), [
                '/rest/api/3/issue/PF-1/properties/visit',
                '/rest/api/3/issue/PF-2/properties/visit',
            ]);
            assert.deepEqual(issues[0].properties.visit, { schemaVersion: 1 });
            assert.equal(issues[1].properties.visit, undefined);
        });

        test('no issues key in the response: empty list', async () => {
            reply(200, {});
            assert.deepEqual(await jira.searchVisits('PF'), []);
        });
    });
});
