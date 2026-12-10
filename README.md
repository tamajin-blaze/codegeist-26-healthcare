# Patient Context Relay — Setup Guide for Judges

> All patient data in this app is **synthetic**. No real patient information is used or stored.

## Requirements
- An Atlassian Cloud site with **Jira**.
- **Rovo** enabled on the site (needed only for the agent feature; the rest of the app works without it).
- Site admin rights (to install the app and configure the space).

## 1. Install the app
1. Open the installation link: `<INSTALL LINK — added at submission>`
2. Choose your site and select **Jira**.
3. Approve the requested permissions:
   - `read:jira-work` — read visit work items
   - `write:jira-work` — save visit data and post briefs as comments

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
_To be added._

## 7. Using the app
_To be added: intake panel, triage and red flags, nurse confirmation, pre-arrival brief, Rovo agent._