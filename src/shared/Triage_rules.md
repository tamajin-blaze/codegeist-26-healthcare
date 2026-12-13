# Triage Rules for Synthetic Test Visits

**Source for all thresholds:** NEWS2 (National Early Warning Score 2), Royal College of Physicians, 2017.
NEWS2 applies to adults aged 16 and over, uses SpO2 Scale 1, and assumes the patient is alert.
All data in this project is synthetic. No real patient records were used.

## NEWS2 point bands used

| Parameter | 3 points | 2 points | 1 point | 0 points |
|---|---|---|---|---|
| RR (breaths/min) | <=8 or >=25 | 21-24 | 9-11 | 12-20 |
| SpO2 (%) | <=91 | 92-93 | 94-95 | >=96 |
| SBP (mmHg) | <=90 or >=220 | 91-100 | 101-110 | 111-219 |
| HR (beats/min) | <=40 or >=131 | 111-130 | 41-50 or 91-110 | 51-90 |
| Temp (C) | <=35.0 | >=39.1 | 35.1-36.0 or 38.1-39.0 | 36.1-38.0 |

## Rules

| ID | Condition | Route or flag | Reason |
|---|---|---|---|
| R1 | Adult NEWS2 aggregate >= 7 | Route `emergency`; flag `news2_high_risk` | NEWS2 classes 7 or more as high clinical risk needing an emergency response. |
| R2 | Adult NEWS2 aggregate 5-6 | Route `urgent_review` | NEWS2 classes 5-6 as medium risk needing urgent clinician assessment. |
| R3 | Any single NEWS2 parameter scoring 3 | Route at least `urgent_review`; flag `single_parameter_red` | NEWS2 treats one extreme value as a trigger even if the total is low. |
| R4 | Adult NEWS2 aggregate 0-4 with no red-score parameter | Route by complaint (`dermatology`, `orthopedics`, `general_medicine`) | NEWS2 classes this as low risk, so the complaint decides the department. |
| R5 | Adult NEWS2 aggregate exactly 4 | Keep the complaint route; flag `repeat_vitals_due` | One more point reaches the medium-risk band at 5, so the trend matters. |
| R6 | Stroke signs (facial droop, arm weakness, or speech disturbance) at any score | Route `emergency`; flag `stroke_signs_fast_positive` | NEWS2 does not capture focal neurological signs, and clinical concern overrides the score. |
| R7 | Chest pain with SBP <= 100 | Route `emergency`; flag `chest_pain_with_low_sbp` | SBP in the 91-100 band or lower scores 2 or more on NEWS2, and low pressure with chest pain suggests circulatory compromise. |
| R8 | Documented allergy to a drug class likely to be used for the complaint | Flag `drug_allergy_<drug>`; route unchanged | Surfaces the conflict before prescribing, so harm is prevented. |
| R9 | Age under 16 | No NEWS2 score; route by complaint plus clinician review | NEWS2 is not validated for children, so age-appropriate paediatric ranges are needed. |

**Precedence:** the highest-severity route wins when several rules fire (`emergency` > `urgent_review` > complaint route). Flags from all matching rules are kept.

## Expected scores for the six test visits

| Visit | NEWS2 | Rules fired |
|---|---|---|
| Ravi M | 9 (RR 2, SpO2 2, SBP 3, HR 2) | R1, R3, R7, R8 |
| Meera S | 2 | R6 |
| Kabir D | not scored (child) | R9 |
| Asha K | 0 | R4 |
| Imran T | 4 (RR 2, SpO2 1, HR 1) | R4, R5 |
| Lakshmi R | 0 | R4, R8 |