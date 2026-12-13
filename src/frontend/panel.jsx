// src/frontend/panel.jsx : the Visit issue panel   (SOP section 5.10)
//
// Manifest: jira:issuePanel "visit-panel" -> resource "panel-ui" -> this file.
//
// HOW IT WORKS
// The panel shows a different screen depending on two things it loads from
// Jira: the work item's STATUS and its "visit" PROPERTY. panelMode() in
// src/shared/workflow.js turns those two into a mode ('intake', 'triage', ...)
// and this file draws the matching screen:
//
//   Registered       no property    -> Intake form          [Save intake]
//   Triaged          intake+triage  -> score, route, flags  [Confirm referral]
//   Referred         referrals      -> brief                [Check in patient at X] [Re-triage]
//   In Consultation  any            -> brief, finding form  [Add finding] [Refer onward] [Close visit (patient discharged)]
//   Done             any            -> brief, read-only
//   anything else                   -> "This panel works on Visit work items"
//
// WHAT A BUTTON DOES (always in this order)
//   1. build the new visit with a function from src/shared/visitActions.js
//   2. saveVisit()  : write the property FIRST, so no data is lost
//   3. addComment() : post the brief (referrals only)
//   4. transition() : move the Jira status
//   5. reload the panel's data, and ask Jira to refresh the page
// If step 4 fails, the data is already saved; panelMode() spots this and the
// panel offers a "Retry" button for just the transition.
//
// PRIVACY: never console.log visit content. Log the work item key and the
// step name only. Error messages from jira.js and visitActions.js never
// contain patient data, so they are safe to show and log.
//
// UI Kit rule: only components from @forge/react. From 'react' we import
// React (so JSX compiles) and hooks (plain functions, not components).

import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
    Button, ErrorMessage, Form, FormFooter, Heading, Inline, Label, List, ListItem,
    RequiredAsterisk, SectionMessage, Select, Spinner, Stack, Text, TextArea, Textfield,
    useForm, useProductContext,
} from '@forge/react';
import { view } from '@forge/bridge';

import { getMe, getVisit, getWorkItem, saveVisit, addComment, transition } from './jira';
import { BriefView, FlagList, RouteLozenge, SyntheticBanner } from './ui';
import { buildBrief, renderAdf } from '../shared/brief.js';
import { ROUTES } from '../shared/rules.js';
import { label } from '../shared/labels.js';
import { currentRoute } from '../shared/visit.js';
import { TRANSITION, panelMode, backfillMessage } from '../shared/workflow.js';
import {
    MAX_FINDING_CHARS, MAX_NOTES_CHARS, MAX_OVERRIDE_REASON_CHARS, SEXES, needsOverrideReason, toIntake,
    withIntake, withRetriage, withReferral, withConsultationStarted, withFinding, withClosed,
    sameVisitVersion, STALE_VISIT_MESSAGE,
} from '../shared/visitActions.js';

// Options for the route pickers: one entry per route in ROUTES. People see
// the label; the value saved is the id.
const ROUTE_OPTIONS = ROUTES.map(route => ({ label: label(route), value: route }));
const optionFor = (route) => ROUTE_OPTIONS.find(o => o.value === route) ?? null;

// =========================================================================
// App: loads the data, owns all the state, runs the buttons.
// =========================================================================
const App = () => {
    // Which work item are we on? undefined until Jira sends the context.
    const context = useProductContext();
    const issueKey = context?.extension?.issue?.key;

    // ---- State: everything the panel knows lives here, in App. ----------
    const [me, setMe] = useState(null);                 // { accountId, displayName }
    const [visit, setVisit] = useState(undefined);      // undefined = loading, null = none yet
    const [status, setStatus] = useState(null);         // Jira status name
    const [issueType, setIssueType] = useState(null);   // work item type name, e.g. 'Visit'
    const [loadError, setLoadError] = useState(null);   // couldn't load at all
    const [actionError, setActionError] = useState(null); // a button failed
    const [busy, setBusy] = useState(false);            // a button is running
    const [findingFormKey, setFindingFormKey] = useState(0); // bump to clear the finding form

    // A ref is a box whose value changes IMMEDIATELY (state updates wait for
    // the next render). Two fast clicks both see `busy === false`, but the
    // second sees lock.current === true and stops. `busy` then disables the
    // buttons on screen.
    const lock = useRef(false);

    // ---- Load (or reload) status, visit and current user from Jira. -----
    const load = async () => {
        setLoadError(null);
        try {
            // Promise.all runs the three requests at the same time and waits
            // for all of them.
            const [user, v, item] = await Promise.all([getMe(), getVisit(issueKey), getWorkItem(issueKey)]);
            setMe(user);
            setVisit(v);
            setStatus(item.status);
            setIssueType(item.issueType);
        } catch (e) {
            setLoadError(e.message);
            console.error(`visit-panel ${issueKey}: load failed: ${e.message}`);
        }
    };

    // Load once the work item key is known, and again if it changes.
    useEffect(() => { if (issueKey) load(); }, [issueKey]);

    // ---- run(step, fn): the wrapper every button goes through. ----------
    // try / catch / finally: busy on at the start, error shown on failure,
    // busy off at the end, and always reload so the screen matches Jira.
    const run = async (step, fn) => {
        if (lock.current) return;          // double click: ignore the second one
        lock.current = true;
        setBusy(true);
        setActionError(null);
        try {
            await fn();
            console.log(`visit-panel ${issueKey}: ${step} ok`);
        } catch (e) {
            setActionError(e.message);
            console.error(`visit-panel ${issueKey}: ${step} failed: ${e.message}`);
        } finally {
            await load();
            lock.current = false;
            setBusy(false);
        }
    };

    // Check nobody else saved -> save -> (comment) -> transition -> refresh the Jira page.
    const commit = async (next, transitionName, { comment = false } = {}) => {
        // Re-read first: if the visit changed since we loaded it (e.g. Rovo
        // added a finding), saving `next` would erase that change. Stop
        // instead; run() reloads the panel in its `finally`.
        const current = await getVisit(issueKey);
        if (!sameVisitVersion(visit, current)) throw new Error(STALE_VISIT_MESSAGE);

        await saveVisit(issueKey, next);
        if (comment) await addComment(issueKey, renderAdf(buildBrief(next)));
        if (transitionName) {
            await transition(issueKey, transitionName);
            // view.refresh() asks Jira to reload the page around the panel so
            // the status at the top updates. Supported in issue panels; if it
            // fails, nothing is lost: the panel already reloads itself.
            try { await view.refresh(); } catch { /* not refreshable here */ }
        }
    };

    // ---- Which screen? (workflow.js decides; see the table there.) -------
    // Worked out before the handlers because they need `backfill`: when the
    // card was moved on the board before this step was recorded, we save the
    // data but do NOT transition (the status is already past this step).
    // Destructuring with a default: `backfill = false` when it's not returned.
    const { mode, transition: pending, backfill = false, missing } = panelMode(status, visit, issueType);
    const BACKFILL = { backfill: true };

    // ---- One handler per button. ----------------------------------------
    const onSaveIntake = (data) => run(backfill ? 'save intake (backfill)' : 'save intake', () =>
        backfill
            ? commit(withIntake(visit, toIntake(data), me, BACKFILL), null)
            : commit(withIntake(visit, toIntake(data), me), TRANSITION.SAVE_INTAKE));

    // Backfill only: the intake is there but the rules never ran.
    const onRunTriage = () => run('run triage (backfill)', () =>
        commit(withRetriage(visit, me, BACKFILL), null));

    const onConfirm = (route, reason) => run(backfill ? 'confirm referral (backfill)' : 'confirm referral', () =>
        backfill
            ? commit(withReferral(visit, route, me, reason, BACKFILL), null, { comment: true })
            : commit(withReferral(visit, route, me, reason), TRANSITION.CONFIRM_REFERRAL, { comment: true }));

    const onRetriage = () => run('re-triage', () =>
        commit(withRetriage(visit, me), TRANSITION.RETRIAGE));

    const onStartConsultation = () => run('start consultation', () =>
        commit(withConsultationStarted(visit, me), TRANSITION.START_CONSULTATION));

    const onAddFinding = (text) => run('add finding', async () => {
        await commit(withFinding(visit, { stop: currentRoute(visit), text }, me), null);
        setFindingFormKey(k => k + 1);   // new key = fresh, empty form
    });

    const onReferOnward = (route, reason) => run('refer onward', () =>
        commit(withReferral(visit, route, me, reason), TRANSITION.REFER_ONWARD, { comment: true }));

    const onClose = () => run('close visit', () =>
        commit(withClosed(visit, me), TRANSITION.CLOSE));

    const onRetry = (transitionName) => run(`retry ${transitionName}`, async () => {
        await transition(issueKey, transitionName);
        try { await view.refresh(); } catch { /* not refreshable here */ }
    });

    // ---- What to draw. ---------------------------------------------------
    if (loadError) {
        return (
            <SectionMessage appearance="error" title="Could not load this visit from Jira">
                <Text>{loadError}</Text>
                <Button onClick={load}>Try again</Button>
            </SectionMessage>
        );
    }
    if (!context || visit === undefined || status === null) return <Spinner label="Loading visit" />;

    if (mode === 'notVisit') return <Text>This panel works on Visit work items.</Text>;
    if (mode === 'unknownStatus') {
        return (
            <SectionMessage appearance="warning" title="Unknown status">
                <Text>This Visit is in status "{status}", which the patient workflow does not use. Move it to one of: Registered, Triaged, Referred, In Consultation, Done.</Text>
            </SectionMessage>
        );
    }

    return (
        <Stack space="space.200">
            {visit?.synthetic && <SyntheticBanner />}
            {actionError && (
                <SectionMessage appearance="error" title="That step did not finish">
                    <Text>{actionError}</Text>
                </SectionMessage>
            )}

            {backfill && (
                <SectionMessage appearance="warning" title="Step missing">
                    <Text>{backfillMessage(missing, status)}</Text>
                </SectionMessage>
            )}

            {mode === 'retry' && <RetryView transitionName={pending} onRetry={onRetry} busy={busy} />}
            {mode === 'intake' && <IntakeForm onSave={onSaveIntake} busy={busy} />}
            {mode === 'triage' && <TriageView visit={visit} onConfirm={onConfirm} busy={busy} />}
            {mode === 'referred' && (
                <ReferredView visit={visit} onRetriage={onRetriage} onStart={onStartConsultation} busy={busy} />
            )}
            {mode === 'consultation' && (
                <ConsultationView
                    visit={visit}
                    findingFormKey={findingFormKey}
                    onAddFinding={onAddFinding}
                    onReferOnward={onReferOnward}
                    onClose={onClose}
                    busy={busy}
                />
            )}
            {mode === 'done' && <DoneView visit={visit} />}
            {mode === 'runTriage' && (
                <Inline>
                    <Button appearance="primary" isDisabled={busy} onClick={onRunTriage}>Run triage</Button>
                </Inline>
            )}
            {mode === 'closedNoIntake' && (
                <SectionMessage appearance="information" title="Visit closed">
                    <Text>Closed without an intake record.</Text>
                </SectionMessage>
            )}
        </Stack>
    );
};

// =========================================================================
// Screens. Each one only draws what it is given and calls the handler
// passed in; none of them talks to Jira directly.
// =========================================================================

// ---- Registered: the intake form ----------------------------------------

// Digits with an optional decimal part, e.g. 72 or 36.8. Plain text boxes
// (not type="number") so the browser never blocks a decimal like 36.8.
const NUMBER = { value: /^\s*\d+(\.\d+)?\s*$/, message: 'Enter a number, e.g. 72 or 36.8' };

const VITALS = [
    { name: 'hr', label: 'Heart rate (beats/min)' },
    { name: 'sbp', label: 'Systolic BP (mmHg)' },
    { name: 'spo2', label: 'SpO2 (%)' },
    { name: 'temp', label: 'Temperature (°C)' },
    { name: 'rr', label: 'Respiration rate (breaths/min)' },
];

const IntakeForm = ({ onSave, busy }) => {
    // useForm (from @forge/react) tracks the form's fields for us.
    //   register(name, rules) connects a field and its validation rules
    //   handleSubmit(fn) checks the rules, then calls fn(data) with all values
    //   getFieldId(name) links a Label to its field
    //   formState.errors holds the rule each field broke, if any
    const { handleSubmit, register, getFieldId, formState } = useForm();
    const errors = formState.errors;

    // A small helper so each text field has the same label + box + error.
    const field = (name, label, rules = {}, required = false) => (
        <Stack space="space.050" key={name}>
            <Label labelFor={getFieldId(name)}>
                {label}{required && <RequiredAsterisk />}
            </Label>
            <Textfield {...register(name, rules)} />
            {errors[name] && <ErrorMessage>{errors[name].message || 'Required'}</ErrorMessage>}
        </Stack>
    );

    return (
        <Form onSubmit={handleSubmit(onSave)}>
            <Stack space="space.150">
                <Heading size="small">Intake</Heading>
                {field('name', 'Patient name', { required: 'Required' }, true)}
                {field('age', 'Age (years)', { required: 'Required', pattern: { value: /^\s*\d{1,3}\s*$/, message: 'Enter whole years, e.g. 58' } }, true)}

                <Stack space="space.050">
                    <Label labelFor={getFieldId('sex')}>Sex</Label>
                    <Select
                        {...register('sex')}
                        inputId={getFieldId('sex')}
                        options={SEXES.map(s => ({ label: s, value: s }))}
                    />
                </Stack>

                {field('complaint', 'Presenting complaint', { required: 'Required' }, true)}
                {VITALS.map(v => field(v.name, v.label, { pattern: NUMBER }))}
                {field('allergies', 'Allergies (comma-separated, e.g. aspirin, codeine)')}

                <Stack space="space.050">
                    <Label labelFor={getFieldId('notes')}>Notes</Label>
                    <TextArea {...register('notes')} maxLength={MAX_NOTES_CHARS} />
                </Stack>
            </Stack>
            <FormFooter>
                <Button type="submit" appearance="primary" isDisabled={busy}>Save intake</Button>
            </FormFooter>
        </Form>
    );
};

// ---- Triaged: rules' result, nurse confirms or changes the route --------

// Shown under a route picker when the chosen route is less urgent than the
// rules' suggestion and there are red flags (needsOverrideReason). The text is
// kept in the parent's state; defaultValue refills the box if it reappears.
const OverrideReasonField = ({ id, suggested, value, onChange }) => (
    <Stack space="space.050">
        <Label labelFor={id}>
            Reason for choosing a less urgent route<RequiredAsterisk />
        </Label>
        <Text size="small">
            The rules suggested {label(suggested)} and raised red flags. Say why this route is right (max {MAX_OVERRIDE_REASON_CHARS} characters).
        </Text>
        <TextArea id={id} defaultValue={value} maxLength={MAX_OVERRIDE_REASON_CHARS}
            onChange={(e) => onChange(e.target.value)} />
    </Stack>
);

// true when the Confirm / Refer button may be pressed: a route is chosen and,
// if a reason is required, one has been written.
const canSubmitRoute = (visit, option, reason) =>
    Boolean(option) && (!needsOverrideReason(visit, option.value) || reason.trim() !== '');

const TriageView = ({ visit, onConfirm, busy }) => {
    const { triage } = visit;
    // The picker starts on the rules' suggestion. This state belongs to this
    // screen only; it is thrown away when the status changes.
    const [choice, setChoice] = useState(optionFor(triage.route));
    const [reason, setReason] = useState('');
    const needsReason = Boolean(choice) && needsOverrideReason(visit, choice.value);

    const score = triage.news2
        ? `NEWS2 ${triage.news2.total}`
        : 'NEWS2 not scored';

    return (
        <Stack space="space.200">
            <Heading size="small">Triage</Heading>
            <Inline space="space.100" alignBlock="center">
                <Text>{score}. Suggested route:</Text>
                <RouteLozenge route={triage.route} />
            </Inline>
            <FlagList flags={triage.redFlags} />
            {triage.reasons?.length > 0 && (
                <Stack space="space.050">
                    <Heading size="xsmall">Why this route</Heading>
                    <List type="unordered">
                        {triage.reasons.map(r => <ListItem key={r}>{r}</ListItem>)}
                    </List>
                </Stack>
            )}
            <Stack space="space.050">
                <Label labelFor="confirm-route">Route to confirm</Label>
                <Select inputId="confirm-route" options={ROUTE_OPTIONS} value={choice} onChange={setChoice} isDisabled={busy} />
            </Stack>
            {needsReason && (
                <OverrideReasonField id="confirm-reason" suggested={triage.route} value={reason} onChange={setReason} />
            )}
            <Inline>
                {/* Send the reason only when it is required, so text typed for
                    a route the nurse then switched away from is not saved. */}
                <Button appearance="primary" isDisabled={busy || !canSubmitRoute(visit, choice, reason)}
                    onClick={() => onConfirm(choice.value, needsReason ? reason : undefined)}>
                    Confirm referral
                </Button>
            </Inline>
        </Stack>
    );
};

// ---- Referred: brief, then re-triage or start consultation --------------

const ReferredView = ({ visit, onRetriage, onStart, busy }) => {
    const where = label(currentRoute(visit));   // e.g. 'Radiology'
    return (
        <Stack space="space.200">
            <BriefView brief={buildBrief(visit)} />
            <Text>Waiting for the patient at {where}. Check in the patient to add findings, send them to the next stop, or close the visit.</Text>
            <Inline space="space.100">
                {/* Still the Referred-to-InConsultation transition underneath. */}
                <Button appearance="primary" isDisabled={busy} onClick={onStart}>Check in patient at {where}</Button>
                <Button isDisabled={busy} onClick={onRetriage}>Re-triage</Button>
            </Inline>
        </Stack>
    );
};

// ---- In Consultation: brief, add finding, refer onward, close -----------

const FindingForm = ({ stop, onAddFinding, busy }) => {
    const { handleSubmit, register, getFieldId, formState } = useForm();
    return (
        <Form onSubmit={handleSubmit((data) => onAddFinding(data.text))}>
            <Stack space="space.050">
                <Heading size="xsmall">Add finding</Heading>
                <Text>Recorded at: {label(stop)}</Text>
                <Label labelFor={getFieldId('text')}>Finding<RequiredAsterisk /></Label>
                <TextArea {...register('text', { required: 'Write the finding first' })} maxLength={MAX_FINDING_CHARS} />
                {formState.errors.text && <ErrorMessage>{formState.errors.text.message}</ErrorMessage>}
            </Stack>
            <FormFooter align="start">
                <Button type="submit" isDisabled={busy}>Add finding</Button>
            </FormFooter>
        </Form>
    );
};

const ConsultationView = ({ visit, findingFormKey, onAddFinding, onReferOnward, onClose, busy }) => {
    const [next, setNext] = useState(null);   // route picked for "Refer onward"
    const [reason, setReason] = useState('');
    const needsReason = Boolean(next) && needsOverrideReason(visit, next.value);
    const where = label(currentRoute(visit));   // e.g. 'Radiology'
    return (
        <Stack space="space.300">
            {/* Stop number = how many referrals so far (1st referral = stop 1). */}
            <Heading size="small">At {where} · stop {visit.referrals.length} of the visit</Heading>
            <BriefView brief={buildBrief(visit)} />
            {/* Changing `key` makes React throw the old form away and draw a
                new, empty one: that's how the form clears after a save. */}
            <FindingForm key={findingFormKey} stop={currentRoute(visit)} onAddFinding={onAddFinding} busy={busy} />
            <Stack space="space.050">
                <Heading size="xsmall">Next step</Heading>
                <Label labelFor="next-route">Send patient to next stop</Label>
                <Select inputId="next-route" options={ROUTE_OPTIONS} value={next} onChange={setNext}
                    placeholder="Choose the next stop" isDisabled={busy} />
                {needsReason && (
                    <OverrideReasonField id="next-reason" suggested={visit.triage.route} value={reason} onChange={setReason} />
                )}
                <Inline space="space.100">
                    <Button appearance="primary" isDisabled={busy || !canSubmitRoute(visit, next, reason)}
                        onClick={() => onReferOnward(next.value, needsReason ? reason : undefined)}>
                        Refer onward
                    </Button>
                    <Button appearance="warning" isDisabled={busy} onClick={onClose}>Close visit (patient discharged)</Button>
                </Inline>
            </Stack>
        </Stack>
    );
};

// ---- Done: brief only ----------------------------------------------------

const DoneView = ({ visit }) => (
    <Stack space="space.200">
        <Text>Visit closed. This brief is read-only.</Text>
        <BriefView brief={buildBrief(visit)} />
    </Stack>
);

// ---- Saved, but the Jira transition did not run --------------------------

const RetryView = ({ transitionName, onRetry, busy }) => (
    <SectionMessage appearance="warning" title="Saved, but the status did not change">
        <Text>Your last change is saved. Jira did not move the status ({transitionName}).</Text>
        <Button appearance="primary" isDisabled={busy} onClick={() => onRetry(transitionName)}>
            Retry status change
        </Button>
    </SectionMessage>
);

ForgeReconciler.render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
