// src/frontend/jira.js : every Jira call from the browser   (SOP section 5.8)
//
// Pattern: one wrapper (`call`) that throws on errors, then one small function
// per Jira request. The panel and the space page import these functions and
// never call requestJira themselves, so error handling lives in one place.
//
// requestJira (from @forge/bridge) runs in the browser AS THE CURRENT USER:
// Jira applies that user's permissions, and the app's manifest scopes must
// cover each endpoint.
//
// PRIVACY RULES
//   - Never put a response body in an error message or a log: it may echo
//     visit content (patient data) into logs.
//   - Only log work item keys and event names, never visit fields.
//
// PATHS: every value placed into a URL goes through encodeURIComponent(), so
// a key like "PF-4" stays as-is but anything with spaces, '/', '?' or '&'
// can't change which endpoint is called.

import { requestJira } from '@forge/bridge';
import { PROPERTY_KEY } from '../shared/visit.js';
import { VISIT_TYPE, NO_VISIT_TYPE_MESSAGE } from '../shared/workflow.js';

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

// Jira's limit for one issue property value (bytes of JSON).
const MAX_PROPERTY_BYTES = 32768;

// Shorthand: encode one value for use inside a URL path or query string.
const enc = encodeURIComponent;

// Path to the visit property on a work item.
const visitPath = (key) => `/rest/api/3/issue/${enc(key)}/properties/${enc(PROPERTY_KEY)}`;

// ---------------------------------------------------------------------------
// fresh(path): make a read URL unique so no cache can answer it.
//
// The browser (or something between it and Jira) may keep a copy of a GET
// response and hand it back later, even after a hard reload: a hard reload
// only bypasses the cache for the page's own files, not for requests the app
// makes afterwards. The usual fix, fetch's `cache: 'no-store'` option, does
// not work here: @forge/bridge forwards only method, headers and body to
// Jira and drops everything else.
//
// So we add a query parameter `_` whose value is never repeated (time + a
// counter). A cache stores responses by full URL, so a URL it has never seen
// always goes to Jira. Jira ignores query parameters it does not know.
// Use it for reads whose answer changes: the visit, status, transitions,
// the queue. Writes (PUT/POST) are never cached, so they don't need it.
// ---------------------------------------------------------------------------
let freshCounter = 0;
export function fresh(path) {
    freshCounter += 1;
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}_=${Date.now()}-${freshCounter}`;
}

// ---------------------------------------------------------------------------
// call(path, options): the one wrapper.
// Throws "Jira <status> on <METHOD> <path>" when the response isn't 2xx. The
// message names the request, never the response body.
// Returns the parsed JSON body, or null when there is no body. Some successful
// calls (204 No Content, and the property PUT's 200/201) can come back empty,
// and res.json() throws on an empty body, so read text first.
//
// options.fresh = true sends the request to fresh(path) (see above). The
// error message still shows the plain path, which is easier to read.
// `{ fresh = false, ...options }` takes `fresh` out so it isn't passed on.
// ---------------------------------------------------------------------------
async function call(path, { fresh: noCache = false, ...options } = {}) {
    const res = await requestJira(noCache ? fresh(path) : path, { headers: JSON_HEADERS, ...options });
    if (!res.ok) {
        throw new Error(`Jira ${res.status} on ${options.method ?? 'GET'} ${path}`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------------------
// Current user
// ---------------------------------------------------------------------------

// getMe() -> { accountId, displayName }. Call once when the UI loads.
// Needs the read:jira-user scope.
export async function getMe() {
    const me = await call('/rest/api/3/myself');
    // Return only what the app uses (stamp() reads exactly these two).
    return { accountId: me.accountId, displayName: me.displayName };
}

// ---------------------------------------------------------------------------
// The visit property
// ---------------------------------------------------------------------------

// getVisit(key) -> the stored visit object, or null if the work item has no
// visit property yet. 404 is a normal answer here (a Registered visit has no
// property), so this calls requestJira directly instead of going through
// call(), which would throw on 404.
export async function getVisit(key) {
    const path = visitPath(key);
    // fresh(): always the current visit, never a cached copy (see above).
    const res = await requestJira(fresh(path), { headers: JSON_HEADERS });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Jira ${res.status} on GET ${path}`);
    const body = await res.json();
    // Jira wraps the stored value: { key: 'visit', value: { ...our visit... } }
    return body.value ?? null;
}

// saveVisit(key, visit) -> nothing. Creates (201) or replaces (200) the whole
// visit property. Build the new visit with spread copies before calling this.
export async function saveVisit(key, visit) {
    const body = JSON.stringify(visit);
    // Check Jira's size limit first so the user gets a clear message instead
    // of a bare 400. new Blob([s]).size counts bytes, not characters (an
    // accented letter is one character but two bytes).
    if (new Blob([body]).size > MAX_PROPERTY_BYTES) {
        throw new Error(`Visit on ${key} is too large to save (Jira limit ${MAX_PROPERTY_BYTES} bytes)`);
    }
    await call(visitPath(key), { method: 'PUT', body });
}

// ---------------------------------------------------------------------------
// Status and workflow
// ---------------------------------------------------------------------------

// getStatus(key) -> the work item's status name, e.g. 'Triaged'.
// The panel decides what to show from this plus the visit property.
export async function getStatus(key) {
    const issue = await call(`/rest/api/3/issue/${enc(key)}?fields=status,summary`, { fresh: true });
    return issue.fields.status.name;
}

// getWorkItem(key) -> { status, issueType }, e.g. { status: 'Triaged',
// issueType: 'Visit' }. One request for both, so the panel can tell a Visit
// with missing data apart from a Task or Bug that isn't a visit at all.
export async function getWorkItem(key) {
    const issue = await call(`/rest/api/3/issue/${enc(key)}?fields=status,issuetype`, { fresh: true });
    return {
        status: issue.fields?.status?.name ?? null,
        issueType: issue.fields?.issuetype?.name ?? null,
    };
}

// transition(key, name) -> nothing. Moves the work item through the workflow
// transition with this exact name. Transition ids differ on every Jira site,
// so we look the id up by name each time.
export async function transition(key, name) {
    const path = `/rest/api/3/issue/${enc(key)}/transitions`;
    // Only those allowed from the CURRENT status, so this must not be cached.
    const { transitions = [] } = await call(path, { fresh: true });
    const match = transitions.find(t => t.name === name);
    if (!match) {
        throw new Error(`Transition ${name} not found: check the workflow setup in the README`);
    }
    await call(path, { method: 'POST', body: JSON.stringify({ transition: { id: match.id } }) });
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

// addComment(key, adf) -> nothing. `adf` is an Atlassian Document Format doc,
// e.g. renderAdf(buildBrief(visit)) from src/shared/brief.js.
export async function addComment(key, adf) {
    await call(`/rest/api/3/issue/${enc(key)}/comment`, {
        method: 'POST',
        body: JSON.stringify({ body: adf }),
    });
}

// ---------------------------------------------------------------------------
// Creating work items (used by the seeder)
// ---------------------------------------------------------------------------

// Remember that we've logged the createmeta response shape (SOP: log it once).
let loggedCreatemetaShape = false;

// getVisitTypeId(projectKey) -> id of the "Visit" work type. Throws
// NO_VISIT_TYPE_MESSAGE if the project has none: there is deliberately no
// fallback to Task, because the panel only works on Visit work items.
// Throws if the project has neither (the README setup was skipped).
export async function getVisitTypeId(projectKey) {
    const data = await call(`/rest/api/3/issue/createmeta/${enc(projectKey)}/issuetypes`);
    if (!loggedCreatemetaShape) {
        // Field NAMES only (e.g. issueTypes,maxResults,startAt,total), no values.
        console.log(`createmeta response fields: ${Object.keys(data ?? {}).join(',')}`);
        loggedCreatemetaShape = true;
    }
    // The current API returns `issueTypes`; older responses used `values`.
    const types = data?.issueTypes ?? data?.values ?? [];
    const visitType = types.find(t => t.name === VISIT_TYPE);
    if (!visitType) throw new Error(NO_VISIT_TYPE_MESSAGE);
    return visitType.id;
}

// createWorkItem(projectKey, typeId, summary) -> { key }. Every work item made
// here is demo data, so it is labelled 'synthetic'.
export async function createWorkItem(projectKey, typeId, summary) {
    const created = await call('/rest/api/3/issue', {
        method: 'POST',
        body: JSON.stringify({
            fields: {
                project: { key: projectKey },
                issuetype: { id: typeId },
                summary,
                labels: ['synthetic'],
            },
        }),
    });
    return { key: created.key };
}

// ---------------------------------------------------------------------------
// Queue search
// ---------------------------------------------------------------------------

// searchVisits(projectKey, { syntheticOnly }) -> issues[], newest first, up to
// 50. Each issue has `key`, `fields.summary`, `fields.status`, and
// `properties.visit` (the visit object, or undefined if none).
//   syntheticOnly: true  -> only demo work items (the seeder's "already
//                           loaded?" check)
//   syntheticOnly: false -> every work item in the project (the real queue)
export async function searchVisits(projectKey, { syntheticOnly = false } = {}) {
    // JQL string values go in double quotes. A double quote or backslash in
    // the key would break out of them, so escape both before quoting.
    const quoted = `"${String(projectKey).replace(/["\\]/g, '\\$&')}"`;
    const jql = syntheticOnly
        ? `project = ${quoted} AND labels = synthetic ORDER BY created DESC`
        : `project = ${quoted} ORDER BY created DESC`;

    const { issues = [] } = await call(
        `/rest/api/3/search/jql?jql=${enc(jql)}&fields=summary,status&properties=${enc(PROPERTY_KEY)}&maxResults=50`,
        { fresh: true },   // the queue must show current data after Refresh
    );

    // Normally Jira includes the requested property on each issue. If it
    // didn't (`properties` missing entirely), fetch each visit one at a time.
    // for...of with await runs the calls in order, not all at once, which
    // keeps us clear of Jira rate limits.
    if (issues.some(issue => issue.properties === undefined)) {
        for (const issue of issues) {
            if (issue.properties === undefined) {
                issue.properties = { [PROPERTY_KEY]: (await getVisit(issue.key)) ?? undefined };
            }
        }
    }
    return issues;
}
