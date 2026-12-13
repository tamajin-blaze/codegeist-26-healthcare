// src/shared/seedData.js : demo visits   (SOP section 5.6)
//
// ALL DATA IS SYNTHETIC. No real patient records were used.
//
// This file is the single source of truth for demo data. Both the tests and
// the seeder (src/frontend/spacePage.jsx) import it, which avoids JSON-import
// syntax entirely. Like everything in src/shared/, it never imports Forge.
//
// Each visit = the teammate's fields (copied from data/synthetic_visits.json)
//            + expected  what evaluate() must return (checked by rules.test.js)
//            + demo      where the seeder leaves the visit
//
// Teammate's two data fixes, applied here:
//   - Ravi M:  expected.redFlags gains 'single_parameter_red' (SBP 88 scores 3,
//              so R3 fires).
//   - Meera S: expected.redFlags drops 'onset_within_hours' (no rule makes it).
//
// The demo block
//   targetStatus  Jira status the visit ends in. Must match the README exactly:
//                 'Registered' | 'Triaged' | 'Referred' | 'In Consultation' | 'Done'
//   path          transition NAMES to walk, in order, starting from Registered.
//                 The app looks transitions up by name (ids differ per site),
//                 so these must match the README exactly too.
//   referrals     route of each referral, oldest first. The seeder stamps each
//                 one and works out `suggested` / `overridden` from the triage
//                 route. One referral per '...-to-Referred' transition in path.
//   findingAfterReferral
//                 one number per entry in `findings` (same order): the
//                 visit's referrals.length when that finding was written.
//                 0 = written at triage, before any referral. The brief's "New
//                 since last stop" shows findings where
//                 afterReferral === referrals.length - 1.
//
// A visit left in 'Registered' gets no property at all: reception fills in the
// intake live during the demo video, so its referrals and findings are empty.

export const SEED_VISITS = [
    {
        name: 'Test Patient Ravi M',
        age: 58,
        sex: 'M',
        complaint: 'chest pain',
        vitals: { hr: 118, sbp: 88, spo2: 93, temp: 36.8, rr: 24 },
        allergies: ['aspirin'],
        notes: 'Pain started about 40 minutes ago and has not eased. Patient feels light-headed.',
        findings: [
            { stop: 'triage', text: 'Pale and clammy. Reports pain spreading to left arm. Alert and answering questions.' },
        ],
        expected: {
            route: 'emergency',
            redFlags: ['news2_high_risk', 'single_parameter_red', 'chest_pain_with_low_sbp', 'drug_allergy_aspirin'],
        },
        // Intake + triage; waiting for the nurse to confirm the route.
        demo: {
            targetStatus: 'Triaged',
            path: ['Registered-to-Triaged'],
            referrals: [],
            findingAfterReferral: [0],
        },
    },
    {
        name: 'Test Patient Meera S',
        age: 72,
        sex: 'F',
        complaint: 'sudden speech difficulty',
        vitals: { hr: 96, sbp: 182, spo2: 95, temp: 37.1, rr: 18 },
        allergies: [],
        notes: 'Family says symptoms began about one hour ago. She was well this morning.',
        findings: [
            { stop: 'triage', text: 'Right-sided facial droop. Speech slurred. Right arm drifts down when raised.' },
        ],
        expected: {
            route: 'emergency',
            redFlags: ['stroke_signs_fast_positive'],
        },
        // One referral to emergency; the seeder posts the brief as a comment.
        demo: {
            targetStatus: 'Referred',
            path: ['Registered-to-Triaged', 'Triaged-to-Referred'],
            referrals: ['emergency'],
            findingAfterReferral: [0],
        },
    },
    {
        name: 'Test Patient Kabir D',
        age: 6,
        sex: 'M',
        complaint: 'itchy rash on arms',
        vitals: { hr: 96, sbp: 98, spo2: 99, temp: 37.2, rr: 22 },
        allergies: [],
        notes: 'Rash appeared two days ago after playing outdoors. He is eating and playing normally.',
        findings: [
            { stop: 'triage', text: 'Red, dry patches on both forearms. No blistering. No facial or lip swelling.' },
        ],
        expected: {
            route: 'dermatology',
            redFlags: [],
        },
        // No property: reception fills in the intake live in the video.
        demo: {
            targetStatus: 'Registered',
            path: [],
            referrals: [],
            findingAfterReferral: [],     // nothing seeded
        },
    },
    {
        name: 'Test Patient Asha K',
        age: 34,
        sex: 'F',
        complaint: 'twisted ankle',
        vitals: { hr: 78, sbp: 122, spo2: 98, temp: 36.6, rr: 15 },
        allergies: [],
        notes: 'Twisted her left ankle on stairs this morning. Able to walk a few steps with discomfort.',
        findings: [
            { stop: 'triage', text: 'Mild swelling over outer left ankle. Tender over soft tissue. Foot warm with good colour.' },
        ],
        expected: {
            route: 'orthopedics',
            redFlags: [],
        },
        // Full history, closed.
        demo: {
            targetStatus: 'Done',
            path: ['Registered-to-Triaged', 'Triaged-to-Referred', 'Referred-to-InConsultation', 'InConsultation-to-Done'],
            referrals: ['orthopedics'],
            findingAfterReferral: [0],
        },
    },
    {
        name: 'Test Patient Imran T',
        age: 45,
        sex: 'M',
        complaint: 'cough and mild fever',
        vitals: { hr: 91, sbp: 112, spo2: 94, temp: 38.0, rr: 21 },
        allergies: [],
        notes: 'Cough for three days with tiredness. Speaking in full sentences.',
        findings: [
            { stop: 'triage', text: 'Breathing slightly quicker than normal at rest. Chest sounds to be checked by clinician.' },
        ],
        expected: {
            route: 'general_medicine',
            redFlags: ['repeat_vitals_due'],
        },
        // Intake + triage.
        demo: {
            targetStatus: 'Triaged',
            path: ['Registered-to-Triaged'],
            referrals: [],
            findingAfterReferral: [0],
        },
    },
    {
        name: 'Test Patient Lakshmi R',
        age: 67,
        sex: 'F',
        complaint: 'fall with wrist pain',
        vitals: { hr: 84, sbp: 138, spo2: 97, temp: 36.7, rr: 16 },
        allergies: ['codeine'],
        notes: 'Slipped in the bathroom and landed on her right hand. No head strike reported.',
        findings: [
            { stop: 'triage', text: 'Right wrist swollen and tender. Fingers warm, movement limited by pain.' },
            { stop: 'radiology', text: 'Possible break line near the wrist on the X-ray. Radiologist report pending.' },
            { stop: 'pharmacy', text: 'Codeine recorded as allergy. Pain relief options need clinician review.' },
        ],
        expected: {
            route: 'orthopedics',
            redFlags: ['drug_allergy_codeine'],
        },
        // Two referrals, three findings. Story: the nurse sends her to
        // radiology first (overriding the orthopedics suggestion), radiology
        // and pharmacy add notes, then she is referred onward to orthopedics.
        // The orthopedics clinician's "New since last stop" shows the X-ray
        // and codeine notes (afterReferral 1).
        demo: {
            targetStatus: 'In Consultation',
            path: [
                'Registered-to-Triaged',
                'Triaged-to-Referred',
                'Referred-to-InConsultation',
                'InConsultation-to-Referred',
                'Referred-to-InConsultation',
            ],
            referrals: ['radiology', 'orthopedics'],
            findingAfterReferral: [0, 1, 1],
        },
    },
];
