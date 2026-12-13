# Privacy — Patient Context Relay

Patient Context Relay is an Atlassian Forge app for Jira. This page explains what data it handles and where that data goes.

## Not for real patient data
The app is a demonstration built for Codegeist 2026. It ships with **synthetic demo data only**. It is **not certified** for real patient or health data (for example under HIPAA or GDPR health-data rules), and you should not enter real patient information into it.

## What the app stores, and where
Everything stays in **your own Jira site**:
- **Visit data** (intake, triage result, referrals, findings and a history of who did what and when) is saved on each Visit work item, in a Jira issue property named **`visit`**.
- **Pre-arrival briefs** are posted as ordinary Jira **comments** on the work item when a referral is confirmed.
- **Demo data:** the "Load demo data" button creates six Visit work items labelled **`synthetic`**.

The app has no database and no storage of its own outside Jira.

## No data leaves Atlassian
The app declares **no egress**: it calls no external servers or third-party services, and it uses no Forge Remote. It runs entirely on Atlassian's platform (eligible for the *Runs on Atlassian* program). The app's developers receive no copy of your data.

## Your permissions apply
Every Jira request the app makes runs **as the signed-in user**, from the browser or with `asUser()` on the backend. The app can only read or change what that user can already read or change in Jira.

## Permissions (scopes) requested
- `read:jira-work`: read Visit work items, their status and the stored visit data.
- `write:jira-work`: save visit data, post the brief as a comment, create demo work items, and move visits through the workflow.
- `read:jira-user`: read the current user's own account ID and display name, to record who added each fact.

## Logs
The app's logs contain only work item keys, step or event names, and Jira status codes. They **never contain visit content**: no patient details, findings, comments or Jira response bodies.

## Rovo agent
The Patient Context Relay agent reads a visit only through the app's **source-tagged brief**, built from the `visit` property, and it answers only from that brief. With the user's confirmation it can add a finding to a visit or post a comment. It runs with the asking user's Jira permissions.

## Deleting data
- **Delete a visit:** delete the Jira work item. Its `visit` property and comments are deleted with it.
- **Delete demo data:** delete the work items found by `labels = synthetic`.
- **Uninstall:** uninstalling stops the app from reading or writing anything. Data already saved stays in your Jira site, on the work items, until you delete those work items. A Jira admin can also remove the `visit` property through Jira's issue properties REST API.

## Contact
Questions or requests: `jdeor2001@gmail.com`
