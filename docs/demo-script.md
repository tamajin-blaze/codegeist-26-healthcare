# Patient Context Relay — demo video script

**Target length:** 4:30 (hard limit 5:00), following the SOP §7 outline.
**Narration:** about 130 words per minute. Read it word for word.
**Recording:** record each scene separately and cut them together.

## Before recording
- [ ] Fresh **Patient Flow** space, set up from the README. Delete any work items labelled `synthetic`.
- [ ] Use the deployed build (forge tunnel stopped) on a stable network (Wi-Fi, ad blocker off).
- [ ] Browser zoom 110–125%, notifications off, no personal tabs or bookmarks visible.
- [ ] Write down the keys the seeder gives each patient, and fill them in below: Ravi `<RAVI>`, Lakshmi `<LAKSHMI>`, Kabir `<KABIR>`.
- [ ] Rovo chat open with the **Patient Context Relay** agent selected.
- [ ] Show synthetic patients only. Never show a real name or email address.

---

## 1. The problem · 0:00–0:25
**On screen:** a title card, then three short frames: reception desk → triage → department. The same patient line repeats on each.

> "Every hospital visit has a hidden cost: the patient tells the same story again and again. At reception, to the triage nurse, at every department they're sent to. Each retelling drifts. And the urgent detail spotted at the front desk might not reach the next clinician first."

## 2. The idea · 0:25–0:45
**On screen:** the app name and one line: *Captured once. Relayed before arrival.*

> "Patient Context Relay captures the visit once and relays it, as a source-tagged brief, to every clinician before the patient arrives. It runs entirely inside Jira, on synthetic data, and a human always confirms the route."

## 3. Space page · 0:45–1:10
**On screen:** Patient Flow → **Demo data** → **Load demo data**, then the progress reaching "6 of 6 loaded". Switch to **Queue**, click **Refresh**, and hover the first rows.

> "Here's the Patient Flow space. One click loads six synthetic visits at different stages. The queue puts emergencies first, then urgent reviews, with red-flag counts and NEWS2 scores at a glance."

## 4. Reception · 1:10–1:50
**On screen:** open Kabir's visit. Apps icon → **Patient Context Relay**. Type the intake live:
- age 6, sex M, complaint "itchy rash on arms";
- HR 96, SBP 98, SpO2 99, temperature 37.2, RR 22.

Click **Save intake**. Show the triage screen: the Dermatology route and the reason line about NEWS2 not being used under 16.

> "Reception enters the intake once, right in the work item. Kabir is six. The rules run immediately and route him to dermatology. Notice the reason: NEWS2 is an adult score, so for children the app routes by complaint and asks for clinician review, and it says so."

## 5. Nurse · 1:50–2:30
**On screen:** open Ravi's visit (Triaged). Point to NEWS2 9 and the four red flags with their reasons. Leave the route on Emergency and click **Confirm referral**. Scroll to the new brief comment; show that the status is now Referred.

> "Ravi is fifty-eight with chest pain. NEWS2 is nine, and there are four red flags: high NEWS2 risk, a single red parameter, chest pain with low blood pressure, and an aspirin allergy. Each flag shows the rule behind it. The nurse confirms emergency. The app posts the pre-arrival brief as a comment and moves the visit to Referred. The emergency team reads it before Ravi walks in."

## 6. Clinicians · 2:30–3:15
**On screen:**
1. Open Lakshmi's visit (In Consultation, at Orthopedics). Point to **New since last stop**: the X-ray note and the codeine note.
2. Add the finding "Wrist splinted, fracture clinic follow-up" → **Add finding**.
3. Choose Pharmacy under **Send patient to next stop** → **Refer onward**. Show the new comment.

> "Lakshmi fell on her wrist. Radiology and pharmacy have already seen her. Orthopedics doesn't read her whole history: New since last stop shows exactly what changed, the possible fracture and the codeine allergy. The clinician adds a finding and refers her onward, and the next stop gets a fresh brief."

## 7. Rovo · 3:15–4:00
**On screen (Rovo chat, Patient Context Relay agent):**
1. "What are the red flags for `<RAVI>`?" Show the answer with its source tags.
2. "What is Ravi's blood type?" The answer is "Not recorded in this visit."
3. "Add a finding to `<LAKSHMI>` at pharmacy: paracetamol given, no reaction." When the agent repeats it back, reply "yes". Show "Finding added to `<LAKSHMI>` (n findings now)", then reload the panel to show the finding.

> "The Patient Context Relay agent answers from the visit's own record, with the source of every fact. Ask for something that was never recorded, and it says so instead of guessing. It can also add a finding: it repeats it back, waits for a yes, saves it, checks the save, and reports the new count. The panel shows it straight away."

## 8. How it decides · 4:00–4:20
**On screen:** Patient Flow → **Rules** tab, slow scroll, ending on the NEWS2 source line. Optionally flash the scopes in the README.

> "No black box. Every rule is listed with its route, flag and reason, citing the Royal College of Physicians NEWS2 standard. Visit data lives on the Jira work item itself, every request runs with the user's own permissions, and nothing leaves Atlassian."

## 9. Impact and roadmap · 4:20–4:30
**On screen:** a closing card with the app name and the roadmap in two lines.

> "Next: per-clinician permissions and a link-out to the hospital's records system. Patient Context Relay: tell it once, and the whole hospital knows."

---

## Timing check
| Scene | Narration words | Slot |
|---|---|---|
| 1–2 | ~95 | 0:45 |
| 3–4 | ~110 | 1:05 |
| 5–6 | ~140 | 1:25 |
| 7 | ~70 | 0:45 |
| 8–9 | ~65 | 0:30 |

If you run long, cut the optional README flash in scene 8 first, then the second Rovo question.
