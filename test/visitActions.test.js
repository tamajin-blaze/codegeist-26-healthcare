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
    needsOverrideReason, MAX_NOTES_CHARS, MAX_FINDINGS, MAX_OVERRIDE_REASON_CHARS,
    sameVisitVersion, STALE_VISIT_MESSAGE,
} from '../src/shared/visitActions.js';
import {
    STATUS, TRANSITION, VISIT_TYPE, panelMode, pendingTransition, backfillMessage,
} from '../src/shared/workflow.js';
import { ROUTES, RULES, routePriority, DEPARTMENT_PRIORITY } from '../src/shared/rules.js';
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
        const v = withReferral(triaged, 'radiology', NURSE, 'X-ray first, then emergency review');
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

// ---------------------------------------------------------------------------
// Override reason: a less urgent route than suggested, with red flags.
// ---------------------------------------------------------------------------

describe('override reason', () => {
    // Ravi: rules say emergency (300), with red flags.
    const ravi = withIntake(null, toIntake(RAVI_FORM), RECEPTION);
    // NEWS2 total 5, no single 3: R2 says urgent_review (200), NO red flags.
    const noFlags = withIntake(null, toIntake({
        name: 'Test Patient Y', age: '40', complaint: 'tired',
        hr: '91', sbp: '120', spo2: '94', temp: '38.1', rr: '21',
    }), RECEPTION);
    // Lakshmi-like: orthopedics (100), with an allergy flag.
    const lakshmi = withIntake(null, toIntake({
        name: 'Test Patient Z', age: '67', complaint: 'fall with wrist pain', allergies: 'codeine',
        hr: '84', sbp: '138', spo2: '97', temp: '36.7', rr: '16',
    }), RECEPTION);

    test('fixtures are what the cases below assume', () => {
        assert.equal(ravi.triage.route, 'emergency');
        assert.ok(ravi.triage.redFlags.length > 0);
        assert.equal(noFlags.triage.route, 'urgent_review');
        assert.deepEqual(noFlags.triage.redFlags, []);
        assert.equal(lakshmi.triage.route, 'orthopedics');
        assert.deepEqual(lakshmi.triage.redFlags, ['drug_allergy_codeine']);
    });

    describe('needsOverrideReason', () => {
        const cases = [
            ['lower priority + red flags (emergency -> urgent_review)', ravi, 'urgent_review', true],
            ['lower priority + red flags (emergency -> orthopedics)', ravi, 'orthopedics', true],
            ['same route as suggested', ravi, 'emergency', false],
            ['lower priority but NO red flags', noFlags, 'orthopedics', false],
            ['same priority with red flags (orthopedics -> radiology)', lakshmi, 'radiology', false],
            ['higher priority with red flags (orthopedics -> emergency)', lakshmi, 'emergency', false],
            ['no triage yet', { ...emptyVisit() }, 'orthopedics', false],
        ];
        for (const [name, visit, route, expected] of cases) {
            test(`${name} -> ${expected}`, () => assert.equal(needsOverrideReason(visit, route), expected));
        }
    });

    test('Confirm without a reason is refused', () => {
        assert.throws(() => withReferral(ravi, 'orthopedics', NURSE), /give a reason/);
        assert.throws(() => withReferral(ravi, 'orthopedics', NURSE, '   '), /give a reason/);
    });

    test('with a reason: stored (trimmed) as referral.overrideReason', () => {
        const v = withReferral(ravi, 'orthopedics', NURSE, '  Cardiology reviewed; stable for ortho  ');
        assert.equal(v.referrals[0].overrideReason, 'Cardiology reviewed; stable for ortho');
        assert.equal(v.referrals[0].overridden, true);
    });

    test(`reason up to ${MAX_OVERRIDE_REASON_CHARS} characters is fine; one more is refused`, () => {
        assert.doesNotThrow(() => withReferral(ravi, 'orthopedics', NURSE, 'x'.repeat(MAX_OVERRIDE_REASON_CHARS)));
        assert.throws(() => withReferral(ravi, 'orthopedics', NURSE, 'x'.repeat(MAX_OVERRIDE_REASON_CHARS + 1)),
            /200 characters/);
    });

    test('no reason needed and none given: no overrideReason key at all', () => {
        const v = withReferral(noFlags, 'orthopedics', NURSE);
        assert.equal('overrideReason' in v.referrals[0], false);
    });

    test('refer onward is checked against the triage suggestion too', () => {
        const atEmergency = withConsultationStarted(withReferral(ravi, 'emergency', NURSE), DOCTOR);
        assert.throws(() => withReferral(atEmergency, 'pharmacy', DOCTOR), /give a reason/);
        const v = withReferral(atEmergency, 'pharmacy', DOCTOR, 'Discharge medicines review');
        assert.equal(v.referrals[1].overrideReason, 'Discharge medicines review');
    });

    test('error messages never contain the reason text', () => {
        assert.throws(() => withReferral(ravi, 'orthopedics', NURSE, 'SECRET'.repeat(40)),
            (err) => !err.message.includes('SECRET'));
    });

    test('brief shows the reason in the referral line, with labels', () => {
        const v = withReferral(ravi, 'orthopedics', NURSE, 'Cardiology reviewed; stable');
        const referrals = buildBrief(v).sections.find(s => s.title === 'Referrals');
        assert.equal(referrals.items[0].text,
            'Referred to Orthopedics (override; rules suggested Emergency; reason: Cardiology reviewed; stable)');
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

    test('text is 1 to 500 characters (after trimming)', () => {
        assert.doesNotThrow(() => withFinding(referred, { stop: 'emergency', text: 'x'.repeat(500) }, DOCTOR));
        assert.doesNotThrow(() => withFinding(referred, { stop: 'emergency', text: `  ${'x'.repeat(500)}  ` }, DOCTOR));
        assert.throws(() => withFinding(referred, { stop: 'emergency', text: 'x'.repeat(501) }, DOCTOR),
            /500 characters or fewer \(this one has 501\)/);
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

    test('routePriority: emergency 300 > urgent_review 200 > departments 100', () => {
        assert.equal(routePriority('emergency'), 300);
        assert.equal(routePriority('urgent_review'), 200);
        for (const r of ['general_medicine', 'orthopedics', 'dermatology', 'radiology', 'pharmacy']) {
            assert.equal(routePriority(r), DEPARTMENT_PRIORITY, r);
        }
        assert.equal(routePriority('nowhere'), 0);
    });
});

// ---------------------------------------------------------------------------
// workflow.js: status -> screen
// ---------------------------------------------------------------------------

describe('panelMode: status x data matrix (Visit work items)', () => {
    const triaged = withIntake(null, toIntake(RAVI_FORM), RECEPTION);
    const referred = withReferral(triaged, 'emergency', NURSE);

    // Each fixture has an EMPTY history, so no "retry" gets in the way: these
    // rows test only "which data is there" against "which status".
    const DATA = {
        'no property':        null,
        'empty visit':        { ...emptyVisit(), history: [] },
        'intake, no triage':  { ...emptyVisit(), intake: triaged.intake, history: [] },
        'triaged, no referral': { ...triaged, history: [] },
        'referred':           { ...referred, history: [] },
    };

    // Expected result per [data][status]. bf(x) = backfill form for missing x.
    const bf = (mode, missing) => ({ mode, backfill: true, missing });
    const INTAKE = { mode: 'intake', backfill: false };
    const R = STATUS.REGISTERED, T = STATUS.TRIAGED, F = STATUS.REFERRED;
    const C = STATUS.IN_CONSULTATION, D = STATUS.DONE;
    const EXPECTED = {
        'no property':          { [R]: INTAKE, [T]: bf('intake', 'intake'), [F]: bf('intake', 'intake'), [C]: bf('intake', 'intake'), [D]: { mode: 'closedNoIntake' } },
        'empty visit':          { [R]: INTAKE, [T]: bf('intake', 'intake'), [F]: bf('intake', 'intake'), [C]: bf('intake', 'intake'), [D]: { mode: 'closedNoIntake' } },
        'intake, no triage':    { [R]: INTAKE, [T]: bf('runTriage', 'triage'), [F]: bf('runTriage', 'triage'), [C]: bf('runTriage', 'triage'), [D]: { mode: 'done' } },
        'triaged, no referral': { [R]: INTAKE, [T]: { mode: 'triage' }, [F]: bf('triage', 'referral'), [C]: bf('triage', 'referral'), [D]: { mode: 'done' } },
        'referred':             { [R]: INTAKE, [T]: { mode: 'triage' }, [F]: { mode: 'referred' }, [C]: { mode: 'consultation' }, [D]: { mode: 'done' } },
    };

    for (const [dataName, visit] of Object.entries(DATA)) {
        for (const [status, expected] of Object.entries(EXPECTED[dataName])) {
            test(`${status} + ${dataName} -> ${expected.mode}${expected.backfill ? ' (backfill ' + expected.missing + ')' : ''}`, () => {
                assert.deepEqual(panelMode(status, visit, VISIT_TYPE), expected);
            });
        }
        test(`unknown status ("To Do") + ${dataName} -> unknownStatus`, () => {
            assert.deepEqual(panelMode('To Do', visit, VISIT_TYPE), { mode: 'unknownStatus' });
        });
    }
});

describe('panelMode: non-Visit work items', () => {
    const triaged = withIntake(null, toIntake(RAVI_FORM), RECEPTION);
    for (const issueType of ['Task', 'Bug', 'visit', undefined, null]) {
        for (const status of [...Object.values(STATUS), 'To Do']) {
            for (const visit of [null, triaged]) {
                test(`${String(issueType)} in ${status}, ${visit ? 'with' : 'no'} property -> notVisit`, () => {
                    assert.deepEqual(panelMode(status, visit, issueType), { mode: 'notVisit' });
                });
            }
        }
    }
});

describe('backfill: recording a missing step without moving the status', () => {
    const form = toIntake(RAVI_FORM);
    const BF = { backfill: true };

    test('builders mark the history entry only when asked', () => {
        const plain = withIntake(null, form, RECEPTION);
        assert.equal('backfill' in plain.history.at(-1), false);

        const v1 = withIntake(null, form, RECEPTION, BF);
        assert.equal(v1.history.at(-1).event, 'intake_saved');
        assert.equal(v1.history.at(-1).backfill, true);

        const v2 = withRetriage(v1, NURSE, BF);
        assert.equal(v2.history.at(-1).event, 'retriaged');
        assert.equal(v2.history.at(-1).backfill, true);

        const v3 = withReferral(v2, v2.triage.route, NURSE, undefined, BF);
        assert.equal(v3.history.at(-1).event, 'referral_confirmed');
        assert.equal(v3.history.at(-1).backfill, true);
        // The stamp is still there.
        assert.equal(v3.history.at(-1).by.accountId, NURSE.accountId);
    });

    test('Triaged with no property: intake backfill -> normal triage screen', () => {
        const v = withIntake(null, form, RECEPTION, BF);
        assert.deepEqual(panelMode(STATUS.TRIAGED, v, VISIT_TYPE), { mode: 'triage' });
    });

    test('Referred with no property: intake -> referral backfill -> referred', () => {
        let v = withIntake(null, form, RECEPTION, BF);
        assert.deepEqual(panelMode(STATUS.REFERRED, v, VISIT_TYPE), { mode: 'triage', backfill: true, missing: 'referral' });
        v = withReferral(v, v.triage.route, NURSE, undefined, BF);
        assert.deepEqual(panelMode(STATUS.REFERRED, v, VISIT_TYPE), { mode: 'referred' });
    });

    test('In Consultation with no property: intake -> referral backfill -> consultation, never retry', () => {
        let v = withIntake(null, form, RECEPTION, BF);
        v = withReferral(v, v.triage.route, NURSE, undefined, BF);
        assert.equal(pendingTransition(STATUS.IN_CONSULTATION, v), null);
        assert.deepEqual(panelMode(STATUS.IN_CONSULTATION, v, VISIT_TYPE), { mode: 'consultation' });

        // Why the flag matters: the same entry WITHOUT it looks like a failed
        // "refer onward" and would wrongly offer a retry.
        const unflagged = withReferral(withIntake(null, form, RECEPTION, BF), 'emergency', NURSE);
        assert.equal(pendingTransition(STATUS.IN_CONSULTATION, unflagged), TRANSITION.REFER_ONWARD);
    });

    test('Referred with intake but no triage: run triage backfill is not a retry', () => {
        let v = { ...emptyVisit(), intake: withIntake(null, form, RECEPTION).intake, history: [] };
        v = withRetriage(v, NURSE, BF);
        assert.equal(pendingTransition(STATUS.REFERRED, v), null);
        assert.deepEqual(panelMode(STATUS.REFERRED, v, VISIT_TYPE), { mode: 'triage', backfill: true, missing: 'referral' });

        const unflagged = withRetriage({ ...v, history: [] }, NURSE);
        assert.equal(pendingTransition(STATUS.REFERRED, unflagged), TRANSITION.RETRIAGE);
    });

    test('a normal intake save in Registered still gets a retry if its transition failed', () => {
        const v = withIntake(null, form, RECEPTION);
        assert.deepEqual(panelMode(STATUS.REGISTERED, v, VISIT_TYPE), { mode: 'retry', transition: TRANSITION.SAVE_INTAKE });
    });

    test('backfillMessage wording', () => {
        assert.equal(backfillMessage('intake', STATUS.REFERRED),
            'No intake recorded for this visit yet. It was moved to Referred on the board; record the intake to continue.');
        assert.equal(backfillMessage('triage', STATUS.IN_CONSULTATION),
            'No triage result recorded for this visit yet. It was moved to In Consultation on the board; run triage to continue.');
        assert.equal(backfillMessage('referral', STATUS.REFERRED),
            'No referral recorded for this visit yet. It was moved to Referred on the board; confirm the referral to continue.');
    });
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
        ['refer onward saved, still In Consultation', STATUS.IN_CONSULTATION, withReferral(consulting, 'radiology', DOCTOR, 'Chest X-ray needed'), TRANSITION.REFER_ONWARD],
        ['close saved, still In Consultation', STATUS.IN_CONSULTATION, withClosed(consulting, DOCTOR), TRANSITION.CLOSE],
    ];
    for (const [label, status, visit, transition] of cases) {
        test(`${label} -> retry ${transition}`, () => {
            assert.equal(pendingTransition(status, visit), transition);
            assert.deepEqual(panelMode(status, visit, VISIT_TYPE), { mode: 'retry', transition });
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
        assert.equal(panelMode(STATUS.TRIAGED, v, VISIT_TYPE).mode, 'triage');

        v = withReferral(v, v.triage.route, NURSE);
        assert.equal(panelMode(STATUS.REFERRED, v, VISIT_TYPE).mode, 'referred');

        v = withConsultationStarted(v, DOCTOR);
        assert.equal(panelMode(STATUS.IN_CONSULTATION, v, VISIT_TYPE).mode, 'consultation');

        v = withFinding(v, { stop: currentRoute(v), text: 'ECG shows ST elevation' }, DOCTOR);
        assert.equal(panelMode(STATUS.IN_CONSULTATION, v, VISIT_TYPE).mode, 'consultation');

        v = withReferral(v, 'radiology', DOCTOR, 'Chest X-ray needed');
        assert.equal(panelMode(STATUS.REFERRED, v, VISIT_TYPE).mode, 'referred');

        // At radiology, "New since last stop" shows what emergency added.
        const brief = buildBrief(v);
        const newSince = brief.sections.find(s => s.title === 'New since last stop');
        assert.deepEqual(newSince.items.map(i => i.text), ['ECG shows ST elevation']);

        v = withConsultationStarted(v, DOCTOR);
        v = withClosed(v, DOCTOR);
        assert.equal(panelMode(STATUS.DONE, v, VISIT_TYPE).mode, 'done');

        assert.deepEqual(events(v), [
            'intake_saved', 'referral_confirmed', 'consultation_started', 'finding_added',
            'referral_confirmed', 'consultation_started', 'closed',
        ]);
    });
});

// ---------------------------------------------------------------------------
// Lost-update guard (panel re-reads before saving)
// ---------------------------------------------------------------------------

describe('sameVisitVersion', () => {
    const loaded = withConsultationStarted(withReferral(withIntake(null, toIntake(RAVI_FORM), RECEPTION), 'emergency', NURSE), DOCTOR);

    test('unchanged (a fresh copy of the same data) -> same', () => {
        assert.equal(sameVisitVersion(loaded, structuredClone(loaded)), true);
    });
    test('Rovo added a finding after the panel loaded -> changed', () => {
        const byRovo = withFinding(loaded, { stop: 'emergency', text: 'Cast applied' }, NURSE);
        assert.equal(sameVisitVersion(loaded, byRovo), false);
    });
    test('same number of entries but a different last entry -> changed', () => {
        const other = { ...loaded, history: [...loaded.history.slice(0, -1), { ...loaded.history.at(-1), at: '2000-01-01T00:00:00.000Z' }] };
        assert.equal(sameVisitVersion(loaded, other), false);
    });
    test('both missing (no property yet) -> same; one missing -> changed', () => {
        assert.equal(sameVisitVersion(null, null), true);
        assert.equal(sameVisitVersion(undefined, null), true);
        assert.equal(sameVisitVersion(null, loaded), false);
        assert.equal(sameVisitVersion(loaded, null), false);
    });
    test('message says nothing was saved', () => {
        assert.match(STALE_VISIT_MESSAGE, /Nothing was saved/);
    });
});
