// Tests for src/shared/visitActions.js and src/shared/workflow.js
// (SOP 5.10: what the panel's buttons do, and which screen it shows).
//
// Run with:   npm test
//
// The panel itself is JSX and needs Forge to run, so these tests cover the
// logic it relies on: form conversion, each button's data change, the
// status -> screen table, and a full Gate walk-through without Jira.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
    toNumber, parseAllergies, toIntake,
    withIntake, withRetriage, withReferral, withConsultationStarted, withFinding, withClosed,
    MAX_NOTES_CHARS, MAX_FINDINGS,
} from '../src/shared/visitActions.js';
import { STATUS, TRANSITION, panelMode, pendingTransition } from '../src/shared/workflow.js';
import { ROUTES, RULES } from '../src/shared/rules.js';
import { emptyVisit, currentRoute } from '../src/shared/visit.js';
import { buildBrief } from '../src/shared/brief.js';

const RECEPTION = { accountId: 'acc-r', displayName: 'Reception desk' };
const NURSE = { accountId: 'acc-n', displayName: 'Nurse A' };
const DOCTOR = { accountId: 'acc-d', displayName: 'Dr B' };

// What the intake form hands over: every value is a string (Select: object).
const RAVI_FORM = {
    name: ' Test Patient Ravi M ', age: '58', sex: { label: 'M', value: 'M' },
    complaint: 'chest pain', hr: '118', sbp: '88', spo2: '93', temp: '36.8', rr: '24',
    allergies: 'Aspirin', notes: 'Pain started about 40 minutes ago.',
};

const events = (visit) => visit.history.map(h => h.event);

// ---------------------------------------------------------------------------
// Form conversion
// ---------------------------------------------------------------------------

describe('toNumber: Number(), but empty -> undefined', () => {
    const cases = [
        ['118', 118], ['36.8', 36.8], [' 93 ', 93], [72, 72], ['0', 0],
        ['', undefined], ['   ', undefined], [undefined, undefined], [null, undefined],
        ['abc', undefined], ['12abc', undefined], ['Infinity', undefined],
    ];
    for (const [input, expected] of cases) {
        test(`${JSON.stringify(input)} -> ${expected}`, () => assert.equal(toNumber(input), expected));
    }
});

describe('parseAllergies: lowercase, trimmed, no blanks or duplicates', () => {
    test('mixed input', () => {
        assert.deepEqual(parseAllergies(' Aspirin, CODEINE , ,aspirin'), ['aspirin', 'codeine']);
    });
    test('blank or missing -> []', () => {
        assert.deepEqual(parseAllergies(''), []);
        assert.deepEqual(parseAllergies(undefined), []);
    });
});

describe('toIntake', () => {
    test('converts the Ravi form exactly', () => {
        assert.deepEqual(toIntake(RAVI_FORM), {
            name: 'Test Patient Ravi M', age: 58, sex: 'M', complaint: 'chest pain',
            vitals: { hr: 118, sbp: 88, spo2: 93, temp: 36.8, rr: 24 },
            allergies: ['aspirin'], notes: 'Pain started about 40 minutes ago.',
        });
    });

    test('empty vitals are left out, never 0', () => {
        const intake = toIntake({ ...RAVI_FORM, hr: '', temp: '  ' });
        assert.equal('hr' in intake.vitals, false);
        assert.equal('temp' in intake.vitals, false);
        assert.equal(intake.vitals.sbp, 88);
    });

    test('vitals are numbers, never strings', () => {
        for (const v of Object.values(toIntake(RAVI_FORM).vitals)) assert.equal(typeof v, 'number');
    });

    test('notes are capped at 500 characters', () => {
        assert.equal(toIntake({ notes: 'x'.repeat(600) }).notes.length, MAX_NOTES_CHARS);
    });

    test('sex accepts a plain string too; unknown values are dropped', () => {
        assert.equal(toIntake({ sex: 'F' }).sex, 'F');
        assert.equal(toIntake({ sex: 'x' }).sex, undefined);
    });

    test('empty form gives an intake with nothing filled in', () => {
        assert.deepEqual(toIntake({}), {
            name: undefined, age: undefined, sex: undefined, complaint: undefined,
            vitals: {}, allergies: [], notes: undefined,
        });
    });
});

// ---------------------------------------------------------------------------
// Each button
// ---------------------------------------------------------------------------

describe('withIntake', () => {
    const visit = withIntake(null, toIntake(RAVI_FORM), RECEPTION);

    test('starts from an empty visit when there is no property yet', () => {
        assert.equal(visit.schemaVersion, 1);
        assert.deepEqual(visit.referrals, []);
    });

    test('stamps the intake with who and when', () => {
        assert.deepEqual(visit.intake.by, { accountId: 'acc-r', name: 'Reception desk' });
        assert.match(visit.intake.at, /^\d{4}-\d\d-\d\dT/);
    });

    test('runs the rules: Ravi -> emergency, NEWS2 9, with a timestamp', () => {
        assert.equal(visit.triage.route, 'emergency');
        assert.equal(visit.triage.news2.total, 9);
        assert.equal(visit.triage.at, visit.intake.at);
    });

    test('logs intake_saved', () => assert.deepEqual(events(visit), ['intake_saved']));

    test('keeps the synthetic flag of an existing visit', () => {
        const seeded = { ...emptyVisit(), synthetic: true };
        assert.equal(withIntake(seeded, toIntake(RAVI_FORM), RECEPTION).synthetic, true);
    });

    test('missing user throws (no unattributed intake)', () => {
        assert.throws(() => withIntake(null, toIntake(RAVI_FORM), undefined), TypeError);
    });
});

describe('withReferral', () => {
    const triaged = withIntake(null, toIntake(RAVI_FORM), RECEPTION);

    test('accepting the suggestion: overridden false', () => {
        const v = withReferral(triaged, 'emergency', NURSE);
        assert.deepEqual(
            { route: v.referrals[0].route, suggested: v.referrals[0].suggested, overridden: v.referrals[0].overridden },
            { route: 'emergency', suggested: 'emergency', overridden: false });
        assert.equal(v.referrals[0].by.name, 'Nurse A');
        assert.equal(events(v).at(-1), 'referral_confirmed');
    });

    test('choosing another route: overridden true', () => {
        const v = withReferral(triaged, 'radiology', NURSE);
        assert.equal(v.referrals[0].overridden, true);
        assert.equal(currentRoute(v), 'radiology');
    });

    test('route must come from ROUTES', () => {
        assert.throws(() => withReferral(triaged, 'nowhere', NURSE), /Choose a route/);
    });

    test('does not change the visit passed in', () => {
        const before = structuredClone(triaged);
        withReferral(triaged, 'emergency', NURSE);
        assert.deepEqual(triaged, before);
    });
});

describe('withFinding', () => {
    const referred = withReferral(withIntake(null, toIntake(RAVI_FORM), RECEPTION), 'emergency', NURSE);

    test('afterReferral = referrals.length when written', () => {
        const v = withFinding(referred, { stop: 'emergency', text: 'ECG shows ST elevation' }, DOCTOR);
        assert.equal(v.findings[0].afterReferral, 1);
        assert.equal(v.findings[0].by.name, 'Dr B');
        assert.equal(events(v).at(-1), 'finding_added');
    });

    test('text and stop are trimmed; blank is rejected', () => {
        assert.equal(withFinding(referred, { stop: ' emergency ', text: ' ok ' }, DOCTOR).findings[0].text, 'ok');
        assert.throws(() => withFinding(referred, { stop: 'emergency', text: '   ' }, DOCTOR), /needs some text/);
        assert.throws(() => withFinding(referred, { stop: '', text: 'x' }, DOCTOR), /needs a stop/);
    });

    test(`limit of ${MAX_FINDINGS} findings`, () => {
        let v = referred;
        for (let i = 0; i < MAX_FINDINGS; i++) v = withFinding(v, { stop: 'emergency', text: `f${i}` }, DOCTOR);
        assert.throws(() => withFinding(v, { stop: 'emergency', text: 'one more' }, DOCTOR), /limit/);
    });

    test('error messages never contain the finding text', () => {
        let v = referred;
        for (let i = 0; i < MAX_FINDINGS; i++) v = withFinding(v, { stop: 'emergency', text: `f${i}` }, DOCTOR);
        assert.throws(() => withFinding(v, { stop: 'emergency', text: 'SECRET' }, DOCTOR),
            (err) => !err.message.includes('SECRET'));
    });
});

describe('withRetriage / withConsultationStarted / withClosed', () => {
    const referred = withReferral(withIntake(null, toIntake(RAVI_FORM), RECEPTION), 'emergency', NURSE);

    test('re-triage recomputes the rules and logs retriaged', () => {
        const v = withRetriage({ ...referred, triage: { route: 'stale' } }, NURSE);
        assert.equal(v.triage.route, 'emergency');
        assert.equal(events(v).at(-1), 'retriaged');
    });

    test('start consultation and close only log events', () => {
        const started = withConsultationStarted(referred, DOCTOR);
        assert.equal(events(started).at(-1), 'consultation_started');
        assert.deepEqual({ ...started, history: [] }, { ...referred, history: [] });
        assert.equal(events(withClosed(started, DOCTOR)).at(-1), 'closed');
    });
});

// ---------------------------------------------------------------------------
// ROUTES
// ---------------------------------------------------------------------------

describe('ROUTES', () => {
    test('includes radiology and pharmacy for the nurse picker', () => {
        assert.ok(ROUTES.includes('radiology'));
        assert.ok(ROUTES.includes('pharmacy'));
    });
    test('includes the default route', () => assert.ok(ROUTES.includes('general_medicine')));
    test('includes every route a rule can suggest', () => {
        for (const rule of RULES.filter(r => r.route)) assert.ok(ROUTES.includes(rule.route), rule.id);
    });
    test('cannot be changed at runtime', () => assert.ok(Object.isFrozen(ROUTES)));
});

// ---------------------------------------------------------------------------
// workflow.js: status -> screen
// ---------------------------------------------------------------------------

describe('panelMode (SOP 5.10 state machine)', () => {
    const triaged = withIntake(null, toIntake(RAVI_FORM), RECEPTION);
    const referred = withReferral(triaged, 'emergency', NURSE);
    const consulting = withConsultationStarted(referred, DOCTOR);

    const cases = [
        ['Registered, no property', STATUS.REGISTERED, null, 'intake'],
        ['Triaged with triage', STATUS.TRIAGED, triaged, 'triage'],
        ['Referred with referrals', STATUS.REFERRED, referred, 'referred'],
        ['In Consultation', STATUS.IN_CONSULTATION, consulting, 'consultation'],
        ['Done', STATUS.DONE, withClosed(consulting, DOCTOR), 'done'],
        ['unknown status (e.g. "To Do")', 'To Do', null, 'notVisit'],
        ['Done but no property (a Task, not a Visit)', STATUS.DONE, null, 'notVisit'],
        ['Triaged but no triage data', STATUS.TRIAGED, { ...emptyVisit(), history: [] }, 'incomplete'],
        ['Referred but no referrals', STATUS.REFERRED, { ...triaged, history: [] }, 'incomplete'],
    ];
    for (const [label, status, visit, mode] of cases) {
        test(`${label} -> ${mode}`, () => assert.equal(panelMode(status, visit).mode, mode));
    }
});

describe('pendingTransition: saved, but the transition failed', () => {
    const triaged = withIntake(null, toIntake(RAVI_FORM), RECEPTION);
    const referred = withReferral(triaged, 'emergency', NURSE);
    const consulting = withConsultationStarted(referred, DOCTOR);

    const cases = [
        ['intake saved, still Registered', STATUS.REGISTERED, triaged, TRANSITION.SAVE_INTAKE],
        ['referral saved, still Triaged', STATUS.TRIAGED, referred, TRANSITION.CONFIRM_REFERRAL],
        ['retriage saved, still Referred', STATUS.REFERRED, withRetriage(referred, NURSE), TRANSITION.RETRIAGE],
        ['consultation started, still Referred', STATUS.REFERRED, consulting, TRANSITION.START_CONSULTATION],
        ['refer onward saved, still In Consultation', STATUS.IN_CONSULTATION, withReferral(consulting, 'radiology', DOCTOR), TRANSITION.REFER_ONWARD],
        ['close saved, still In Consultation', STATUS.IN_CONSULTATION, withClosed(consulting, DOCTOR), TRANSITION.CLOSE],
    ];
    for (const [label, status, visit, transition] of cases) {
        test(`${label} -> retry ${transition}`, () => {
            assert.equal(pendingTransition(status, visit), transition);
            assert.deepEqual(panelMode(status, visit), { mode: 'retry', transition });
        });
    }

    test('transition succeeded: nothing pending', () => {
        assert.equal(pendingTransition(STATUS.TRIAGED, triaged), null);
        assert.equal(pendingTransition(STATUS.REFERRED, referred), null);
        assert.equal(pendingTransition(STATUS.IN_CONSULTATION, consulting), null);
    });

    test('a finding (no transition) never asks for a retry', () => {
        const v = withFinding(consulting, { stop: 'emergency', text: 'x' }, DOCTOR);
        assert.equal(pendingTransition(STATUS.IN_CONSULTATION, v), null);
    });

    test('every transition name matches the README workflow', () => {
        assert.deepEqual(Object.values(TRANSITION).sort(), [
            'InConsultation-to-Done', 'InConsultation-to-Referred', 'Referred-to-InConsultation',
            'Referred-to-Triaged', 'Registered-to-Triaged', 'Triaged-to-Referred',
        ]);
    });
});

// ---------------------------------------------------------------------------
// The SOP 5.10 Gate, without Jira: each step's data and screen, and the
// brief's "New since last stop" after referring onward.
// ---------------------------------------------------------------------------

describe('Gate walk-through (data only)', () => {
    test('intake -> confirm -> start -> finding -> refer onward -> close', () => {
        let v = withIntake(null, toIntake(RAVI_FORM), RECEPTION);
        assert.equal(panelMode(STATUS.TRIAGED, v).mode, 'triage');

        v = withReferral(v, v.triage.route, NURSE);
        assert.equal(panelMode(STATUS.REFERRED, v).mode, 'referred');

        v = withConsultationStarted(v, DOCTOR);
        assert.equal(panelMode(STATUS.IN_CONSULTATION, v).mode, 'consultation');

        v = withFinding(v, { stop: currentRoute(v), text: 'ECG shows ST elevation' }, DOCTOR);
        assert.equal(panelMode(STATUS.IN_CONSULTATION, v).mode, 'consultation');

        v = withReferral(v, 'radiology', DOCTOR);
        assert.equal(panelMode(STATUS.REFERRED, v).mode, 'referred');

        // At radiology, "New since last stop" shows what emergency added.
        const brief = buildBrief(v);
        const newSince = brief.sections.find(s => s.title === 'New since last stop');
        assert.deepEqual(newSince.items.map(i => i.text), ['ECG shows ST elevation']);

        v = withConsultationStarted(v, DOCTOR);
        v = withClosed(v, DOCTOR);
        assert.equal(panelMode(STATUS.DONE, v).mode, 'done');

        assert.deepEqual(events(v), [
            'intake_saved', 'referral_confirmed', 'consultation_started', 'finding_added',
            'referral_confirmed', 'consultation_started', 'closed',
        ]);
    });
});
