import api, { route } from '@forge/api';
import { PROPERTY_KEY } from './shared/visit.js';
import { withFinding } from './shared/visitActions.js';
import {
  normaliseIssueKey, INVALID_KEY_MESSAGE, jiraErrorMessage, UNEXPECTED_MESSAGE, briefReply,
  writeErrorMessage, readBackMissingMessage, readBackFailedMessage, findingSaved, findingAddedReply,
} from './shared/rovoActions.js';

const addJiraCommentInternal = async (issueId, commentText) => {
  try {
    const bodyData = {
      body: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{
              text: commentText,
              type: "text"
            }]
          }
        ]
      }
    };
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueId}/comment`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyData)
    });

    if(response.ok){
      console.log(`Added comment (${commentText.length} chars) to issueId: ${issueId}`);
    }
    else{
      // PRIVACY: status only. Jira's response body can echo what was sent,
      // so it is never put in an error message or a log.
      throw new JiraError(response.status, 'POST');
    }
  }
  catch(error){
    // Log the status (or just the error type), never the error object: its
    // message or stack could carry content.
    console.error(error instanceof JiraError
      ? `addComment ${issueId}: POST failed, Jira ${error.status}`
      : `addComment ${issueId}: unexpected ${error?.name ?? 'error'}`);
    throw error;
  }
};

export async function addComment(payload) {
  const issueId = payload.issueId;
  const comment = payload.comment;

  await addJiraCommentInternal(issueId, comment);

  return {success: true, issueId};
}

// ===========================================================================
// Rovo actions for patient visits   (SOP section 5.11)
//
//   get-visit-brief   -> getVisitBrief({ issueKey })
//   add-visit-finding -> addVisitFinding({ issueKey, stop, text })
//
// Both run on the Forge backend and call Jira with api.asUser(), so Jira
// checks the CURRENT USER's permissions: Rovo can only read or change visits
// that person could open themselves.
//
// The logic is shared with the panel, not copied:
//   - buildBrief/renderText (via briefReply) make the same brief as the panel
//     and the Jira comment
//   - withFinding stamps the finding, sets afterReferral, logs finding_added,
//     and enforces the limits (text 1-500 characters, 50 findings)
//   - key checks and error wording live in src/shared/rovoActions.js
//
// Every failure is RETURNED as { error: '<readable message>' } (prompt rule
// 3b), never thrown. Logs and messages hold the work item key, the action
// name and a Jira status number only: never visit content.
// ===========================================================================

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

// An error that remembers only the Jira status and which call failed
// ('GET' or 'PUT'), so nothing else (such as a response body) can end up in a
// message or a log by accident.
class JiraError extends Error {
  constructor(status, method = 'GET') {
    super(`Jira ${status} on ${method}`);
    this.status = status;
    this.method = method;
  }
}

// Read the stored visit. A 404 means "no visit property" (or no access).
// `method` labels the call in errors: 'GET' normally, 'READBACK' for the
// check after a save (a failure there means "may or may not be saved").
async function readVisit(key, method = 'GET') {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${key}/properties/${PROPERTY_KEY}`,
    { headers: JSON_HEADERS },
  );
  if (!res.ok) throw new JiraError(res.status, method);
  const body = await res.json();
  // Jira wraps the value: { key: 'visit', value: { ...visit } }.
  if (body?.value == null) throw new JiraError(404, method);
  return body.value;
}

// Write the whole visit back (200 updated / 201 created; body not needed).
async function writeVisit(key, visit) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${key}/properties/${PROPERTY_KEY}`,
    { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(visit) },
  );
  // res.ok is true for 200-299 only. Anything else: the finding is NOT saved.
  if (!res.ok) throw new JiraError(res.status, 'PUT');
}

// Who is asking? Needed to stamp the finding (read:jira-user scope).
async function readMe() {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`, { headers: JSON_HEADERS });
  if (!res.ok) throw new JiraError(res.status);
  const me = await res.json();
  return { accountId: me.accountId, displayName: me.displayName };
}

// Turn any caught error into { error } and one safe log line.
function failure(action, key, err) {
  if (err instanceof JiraError) {
    console.error(`${action} ${key}: ${err.method} failed, Jira ${err.status}`);
    if (err.method === 'PUT') return { error: writeErrorMessage(err.status, key) };
    if (err.method === 'READBACK') return { error: readBackFailedMessage(err.status, key) };
    return { error: jiraErrorMessage(err.status, key) };
  }
  // Unknown errors: log only the error's type. Its message could quote data
  // (JSON.parse errors do), so it is neither logged nor returned.
  console.error(`${action} ${key}: unexpected ${err?.name ?? 'error'}`);
  return { error: UNEXPECTED_MESSAGE };
}

// Action get-visit-brief. payload.issueKey: the Visit work item key, e.g. 'PF-4'.
// Returns { found: true, issueKey, brief } or { error }.
export async function getVisitBrief(payload) {
  const key = normaliseIssueKey(payload?.issueKey);
  if (!key) return { error: INVALID_KEY_MESSAGE };

  try {
    const visit = await readVisit(key);
    console.log(`getVisitBrief ${key}: ok`);
    return briefReply(key, visit);
  } catch (err) {
    return failure('getVisitBrief', key, err);
  }
}

// Action add-visit-finding. payload: { issueKey, stop, text }.
// Returns { added: true, issueKey, findings: <count> } or { error }.
//
// Steps: read -> build -> PUT -> READ BACK -> only then report success.
// The read-back catches a save that Jira accepted but that was replaced at
// the same moment (e.g. the panel saving an older copy of the whole visit).
export async function addVisitFinding(payload) {
  const key = normaliseIssueKey(payload?.issueKey);
  if (!key) return { error: INVALID_KEY_MESSAGE };

  try {
    // 1. Read the visit and the user at the same time.
    const [visit, me] = await Promise.all([readVisit(key), readMe()]);

    // 2. Build the NEW visit. withFinding checks stop and text (1-500
    //    characters, max 50 findings) and throws a readable, content-free
    //    message if they're wrong.
    let next;
    try {
      next = withFinding(visit, { stop: payload?.stop, text: payload?.text }, me);
    } catch (err) {
      console.log(`addVisitFinding ${key}: input rejected`);
      return { error: err.message };
    }
    const finding = next.findings.at(-1);   // the one withFinding just added

    // 3. Save it. Throws JiraError(status, 'PUT') unless Jira says 2xx.
    await writeVisit(key, next);

    // 4. Read it back and check the finding is really there.
    const saved = await readVisit(key, 'READBACK');
    if (!findingSaved(visit, saved, finding)) {
      console.error(`addVisitFinding ${key}: read-back missing finding`);
      return { error: readBackMissingMessage(key) };
    }

    // 5. Only now is it safe to say it worked.
    console.log(`addVisitFinding ${key}: finding_added`);
    return findingAddedReply(key, saved);
  } catch (err) {
    return failure('addVisitFinding', key, err);
  }
}
