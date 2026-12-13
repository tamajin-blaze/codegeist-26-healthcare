# Patient Context Relay — Setup Guide for Judges

> All patient data in this app is **synthetic**. No real patient information is used or stored.

## Requirements
- An Atlassian Cloud site with **Jira**.
- **Rovo** enabled on the site (needed only for the agent feature; the rest of the app works without it).
- Site admin rights (to install the app and configure the space).

## 1. Install the app
1. Open the [installation link](https://developer.atlassian.com/console/install/4f3b9110-2f30-47b4-bcd9-9d5efe8fa262?signature=AYABeLb0tFSpv9hFj8Ood%2FpdmRcAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBkN6DW5gvP9g5Xn6h%2BYTuwAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGwg3f7Yjc0UD%2BL72QIBEIA7qOw11fcsonRm6Aq%2B%2F%2FNc5nu7NJAIh7zXvNQJSd%2B0abeFERUUdPc1IQGApwPIxDc8Ib7Av9qOhMZK%2FaIAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH%2FWH0TDpSShd7xb7eWFVJTAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMKNClUxaB0s8oKAXUAgEQgDudrKaupHBYBsvlaCjyyQxOZrqF6TWxpaGXTPxLpG26K6%2FW2Ff2%2FNrFDuA28%2FY9FKx9Ui3kYtRy3ukGvgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAd2yy1PkTl%2BCCsllR6srJcYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxBd9cuad4BoTXyXwECARCAO%2Bu%2FoAQAN92wl8aLeNXu7CA833KAKz%2B7kd2wocN39Sf%2BZP2wE6iW2tkxEIqH6v%2ByezHRGCh%2BE3MGtVOoAgAAAAAMAAAQAAAAAAAAAAAAAAAAABabwDqttZFfwmI8zEQjX9v%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIrG8lcpV2diKGe8P%2FKcaU7cSsHD3oDqZIDmFfOH4tnLs6urAqzIJQ7iGyywJ5SVsZhS5NKDhtA%2FfcFCOcN5sgzFY0%3D&product=jira).
2. Choose your site and select **Jira**.
3. Approve the requested permissions:
   - `read:jira-work` — read Visit work items, their status and the stored visit data.
   - `write:jira-work` — save visit data, post the pre-arrival brief as a comment, and move the visit through the workflow.
   - `read:jira-user` — read your own name, so every fact in the brief shows who recorded it.

The app has no egress and no external servers: visit data is stored only in Jira, on the work item itself (an issue property), and every request runs with **your** Jira permissions.

## 2. Create the space
1. In Jira, open the sidebar and click **+** next to **Spaces**.
2. Choose the **Kanban** template, then **Use template**.
3. If asked, choose **Team-managed**.
4. Name the space **Patient Flow** with key **PF**.

## 3. Add the Visit work type
1. Open **Space settings → Work types**.
2. Add a new work type named exactly **Visit**.

## 4. Configure the Visit workflow
Open the workflow for the **Visit** work type and set it up as below.
Status and transition names must match **exactly** (the app looks them up by name).

**Statuses (in order):**

| # | Status |
|---|---|
| 1 | Registered (initial) |
| 2 | Triaged |
| 3 | Referred |
| 4 | In Consultation |
| 5 | Done |

**Transitions:**

| Transition name | From | To | Purpose |
|---|---|---|---|
| Create | — | Registered | Visit registered at reception |
| Registered-to-Triaged | Registered | Triaged | Intake captured, rules applied |
| Triaged-to-Referred | Triaged | Referred | Nurse confirms the route |
| Referred-to-Triaged | Referred | Triaged | Nurse corrects the route |
| Referred-to-InConsultation | Referred | In Consultation | Clinician starts consultation |
| InConsultation-to-Referred | In Consultation | Referred | Refer onward to the next stop |
| InConsultation-to-Done | In Consultation | Done | Visit closed |

Click **Update workflow**, then **Save** with **Visit** selected.

## 5. Check the setup
1. Click **+ Create**, choose work type **Visit**, summary "Test visit".
2. Move it across the board through all statuses. Every move above should be allowed.

## 6. Load demo data
1. In the **Patient Flow** space sidebar, open **Patient Flow** (the app's page; on some sites it is under **Apps**).
2. Open the **Demo data** tab and click **Load demo data**.
3. Wait for **6 of 6 loaded**. The app creates six synthetic Visit work items, labelled `synthetic`, and walks each one to its demo status:

| Patient | Status | What you will see |
|---|---|---|
| Test Patient Kabir D | Registered | No data yet: use it to try the intake form |
| Test Patient Ravi M | Triaged | NEWS2 9, four red flags, waiting for the nurse |
| Test Patient Imran T | Triaged | Waiting for the nurse |
| Test Patient Meera S | Referred | Referred to Emergency, brief posted as a comment |
| Test Patient Lakshmi R | In Consultation | Two stops (Radiology, then Orthopedics), three findings |
| Test Patient Asha K | Done | Full history, closed |

4. Open the **Queue** tab and click **Refresh** to see them, most urgent first.

Running it again shows **Demo data already loaded** and creates nothing. To start over, delete the work items found by the JQL `project = PF AND labels = synthetic`, then load again.

## 7. Using the app

### Open the panel on a visit
Open any Visit work item. Click the **Apps** icon (under the summary) and choose **Patient Context Relay**. The panel stays on the work item after that. It shows a different screen for each status:

| Status | Who | What the panel shows |
|---|---|---|
| Registered | Reception | **Intake form**: name, age, sex, complaint, vital signs, allergies, notes. **Save intake** runs the triage rules and moves the visit to Triaged. |
| Triaged | Nurse | NEWS2 score, **suggested route**, **red flags** and the reason for each. Pick the route (preset to the suggestion) and click **Confirm referral**. Choosing a less urgent route while there are red flags requires a short reason. The pre-arrival brief is posted as a comment and the visit moves to Referred. |
| Referred | Clinician | The **brief**. **Check in patient at <stop>** starts the consultation; **Re-triage** sends it back to the nurse. |
| In Consultation | Clinician | The brief, including **New since last stop**. **Add finding**; choose the next stop under **Send patient to next stop** and click **Refer onward** (a new brief comment is posted); or **Close visit (patient discharged)**. |
| Done | Anyone | The brief, read-only. |

Every fact in the brief carries a source tag: where, who, and when (UTC).

If a visit was dragged on the board before its data was recorded, the panel says which step is missing (for example "No intake recorded for this visit yet…") and lets you record it **without** moving the status again.

### Patient Flow page
- **Queue**: every work item in the space with patient, status, route, red-flag count and NEWS2. Emergencies first, then urgent review, then everyone else. Click a key to open the visit; **Refresh** reloads.
- **Rules**: every triage rule (when it applies, route, red flag, why), with the NEWS2 source: Royal College of Physicians 2017; adults 16+, assumes alert and on room air.
- **Demo data**: see section 6.

### Rovo agent (optional)
Requires Rovo on the site; everything above works without it.
1. Open **Rovo** chat and choose the **Patient Context Relay** agent.
2. Ask about a visit by key, for example: "What are the red flags for PF-2?", "Summarise PF-5", "What's new since the last stop on PF-5?"
3. The agent answers only from the visit's stored brief and copies each fact's source tag. If something is not recorded (for example blood type), it says **Not recorded in this visit.**
4. To add a finding: "Add a finding to PF-5 at radiology: cast applied." The agent repeats it back and waits for **yes**, then replies, for example, **Finding added to PF-5 (4 findings now)**.

The app suggests routes; it does not diagnose. A person always confirms the route.

### Troubleshooting
| You see | Cause and fix |
|---|---|
| The panel or page shows two grey loading bars and never loads (browser console: "Handshake timeout") | A network or browser problem, not the app. Switch networks (for example from a mobile hotspot or VPN to Wi-Fi), or turn off the ad blocker / try a private window without extensions, then reload. |
| **This project has no Visit work type. Add it first (README step 3).** | The seeder found no work type named exactly **Visit**. Do step 3, then load demo data again. Nothing was created. |
| **This visit was changed somewhere else … Nothing was saved.** | Someone (or the Rovo agent) saved this visit after your panel loaded it. The panel has reloaded the latest version: do the step again. |
| **Transition … not found: check the workflow setup in the README** | A transition name differs from the table in step 4. Fix the name in the workflow (exact spelling and capitals). |
| **This panel works on Visit work items.** | The work item is not of type Visit. |
| **Unknown status** | The visit is in a status the workflow table does not list. Move it to one of the five statuses. |
| **Retry status change** button | The data was saved but the status did not move. Click **Retry status change**. |
| The Rovo agent is not listed | Rovo is not enabled on the site. The panel and the Patient Flow page work without it. |
