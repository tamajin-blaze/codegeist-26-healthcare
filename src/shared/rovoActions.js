// src/shared/rovoActions.js : the plain-JS parts of the Rovo actions (SOP 5.11)
//
// src/index.js holds the two action handlers (getVisitBrief, addVisitFinding).
// They need @forge/api to talk to Jira, which only runs inside Forge. Every
// decision that does NOT need Jira lives here instead, so it can be tested in
// Node:
//   - is the work item key well formed?
//   - what readable message goes with a Jira error status?
//   - what does a successful reply look like?
//
// The agent prompt's rule 3b says: if get-visit-brief returns an error, say
// the visit could not be loaded and show the message. So every failure is
// returned as { error: '<readable message>' }, never thrown, and messages
// never contain patient content.
//
// Like everything in src/shared/, no Forge imports here.

import { buildBrief, renderText } from './brief.js';

// A Jira work item key: project key (a letter, then letters, digits or _),
// a dash, then a number with no leading zero. E.g. PF-4, CARE_2-120.
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-[1-9][0-9]*$/;

// normaliseIssueKey(' pf-4 ') -> 'PF-4', or null if it isn't a valid key.
// Rovo may pass the key in lower case or with spaces, so trim and upper-case
// first. Anything else (a URL, a summary, '') is rejected.
export function normaliseIssueKey(raw) {
    if (typeof raw !== 'string') return null;
    const key = raw.trim().toUpperCase();
    return ISSUE_KEY.test(key) ? key : null;
}

// The message for a key that failed normaliseIssueKey. The bad value is not
// repeated back: it could be anything the user typed.
export const INVALID_KEY_MESSAGE =
    'That is not a valid work item key. Use the key shown on the Visit, for example PF-4.';

// jiraErrorMessage(status, key) -> readable text for a failed Jira call.
// Only the key and the status number go in: never a response body, which
// could echo visit content.
export function jiraErrorMessage(status, key) {
    if (status === 401 || status === 403) {
        return `You do not have permission to see ${key} (Jira ${status}).`;
    }
    if (status === 404) {
        // The property endpoint gives 404 both when the work item is missing
        // (or hidden from this user) and when it has no visit data yet.
        return `No visit data found on ${key}. The work item may not exist, you may not have access to it, or no intake has been saved yet (Jira 404).`;
    }
    return `Jira returned an error for ${key} (Jira ${status}). Try again in a moment.`;
}

// Fallback for anything unexpected (network failure, bad JSON, ...). The
// original error message is not shown or logged: some built-in messages
// (e.g. from JSON.parse) quote part of the data they failed on.
export const UNEXPECTED_MESSAGE =
    'Something went wrong while talking to Jira. Try again in a moment.';

// briefReply(key, visit) -> the successful get-visit-brief result.
// One builder (buildBrief) and one renderer (renderText), shared with the
// panel and the Jira comment, so Rovo says exactly what they say.
export function briefReply(key, visit) {
    return { found: true, issueKey: key, brief: renderText(buildBrief(visit)) };
}
