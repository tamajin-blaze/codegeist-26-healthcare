# Patient Context Relay — Devpost submission text

**Category:** Apps for Specialized Industries (healthcare)
**Bonus prize:** Best Agents
**Tagline:** Capture a patient's visit once at reception, and relay it as a source-tagged brief to every clinician before the patient arrives.

---

## Inspiration
In a hospital visit, patients tell the same story again and again: at reception, to the triage nurse, and at every department they are sent to. Each retelling drifts. Clinicians start from scratch, and an urgent sign seen at reception may not reach the next clinician first. Many hospital teams already plan and track work in Jira, so we asked: what if the visit itself were a Jira work item that carries its context forward, stop by stop?

## What it does
Each patient visit is a Jira work item of type **Visit**, moving through a five-status workflow: Registered → Triaged → Referred → In Consultation → Done, with loops for re-triage and referring onward.

- **Reception** fills in the intake once, in an issue panel: complaint, vital signs, allergies and notes.
- **Triage rules** run straight away. They are based on the NEWS2 early-warning score (Royal College of Physicians, 2017) plus complaint and allergy checks. They suggest a route and raise red flags, and every flag shows the rule and reason behind it.
- **The nurse confirms or overrides** the route. Choosing a less urgent route while red flags are present requires a written reason. The app suggests; it never diagnoses.
- On confirmation, the app **posts a pre-arrival brief** as a Jira comment and moves the visit to Referred, so the receiving clinician reads it before the patient walks in.
- **Clinicians** check the patient in, add findings, and refer onward. Each brief has a **"New since last stop"** section, so the next clinician sees exactly what changed.
- **Every fact is source-tagged** with where, who and when, for example `[R8 · triage · 09:14 UTC]`.
- A **Patient Flow** space page shows a live queue, with emergencies first and then urgent reviews. A Rules tab shows every rule and its source, so anyone can see how the app decides. A one-click demo-data seeder creates six synthetic visits at different stages.
- The **Patient Context Relay Rovo agent** answers questions about a visit from its stored brief only, copying the source tag of each fact. If something isn't recorded, it says "Not recorded in this visit." It can also add a finding from chat after the user confirms it, and it reports the new finding count only after the app has read the save back.

All patient data in the app is synthetic.

## How we built it
- **Forge, UI Kit:** a `jira:issuePanel` for the per-status visit screens and a `jira:projectPage` for the queue, rules and seeder.
- **Rovo:** a `rovo:agent` with two actions, `get-visit-brief` and `add-visit-finding`, running on the Forge backend with `api.asUser()`. The agent can only see and change what the asking user can see and change in Jira.
- **Storage:** the visit lives in a Jira **issue property** on the work item itself. No external database, no egress, no Forge Remote. The app is eligible for **Runs on Atlassian**.
- **Shared logic:** the rules, the NEWS2 scoring, the brief and the workflow state machine are plain JavaScript modules shared by the panel, the space page and the Rovo actions. The brief renders three ways from one builder: as UI, as a Jira comment (ADF), and as text for Rovo.
- **Tests:** over 600 automated tests with Node's built-in test runner. They cover scoring, every rule, the brief, the workflow table and the Rovo actions' failure paths.
- Three scopes only: `read:jira-work`, `write:jira-work` and `read:jira-user`.

## Challenges we ran into
- **Two writers, one record.** The panel and the Rovo agent both save the visit. A stale panel could silently erase a finding the agent had just added. The panel now re-reads the visit before every save and refuses to overwrite a newer version. The Rovo action reads its own save back before reporting success.
- **Stale reads in the browser.** Read responses could be served from a cache, and the Forge bridge doesn't forward fetch's cache options. We make every changing read uniquely addressed so it always reaches Jira.
- **Boards move faster than forms.** Staff can drag a card ahead before the data is recorded. The panel detects which step is missing and lets staff fill the gap without moving the status again.
- **Saves that succeed halfway.** Each step saves the data first and changes the status second. If the status change fails, the panel offers a one-click retry of just that change.

## Accomplishments that we're proud of
- A full visit, from reception to discharge, runs inside Jira with no external services.
- Every fact a clinician or the agent sees is traceable to who recorded it, where and when.
- The agent never invents facts: it answers from the record or says the fact isn't recorded.
- Routing stays a human decision. The rules explain themselves, and overrides are recorded with a reason.

## What we learned
- How to model a real-world process as a Jira workflow, and keep UI, data and status consistent when any of them can change on its own.
- How to keep an AI agent grounded: one shared brief, strict prompt rules, and actions that verify their own effects.
- How UI Kit, the Forge bridge and the backend divide responsibilities, and where each one's limits are.

## What's next
- Per-clinician permissions, so each department sees only the visits referred to it.
- A link-out to the hospital's records system, instead of copying data into Jira.
- Rule sets maintained by clinical governance, with versioning and review.

## Built with
Atlassian Forge · Forge UI Kit · Jira Cloud REST API · Rovo agents and actions · JavaScript · Node.js
