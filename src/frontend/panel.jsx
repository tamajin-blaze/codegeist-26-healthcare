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
//   Referred         referrals      -> brief                [Re-triage] [Start consultation]
//   In Consultation  any            -> brief, finding form  [Add finding] [Refer onward] [Close visit]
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

import { getMe, getVisit, getStatus, saveVisit, addComment, transition } from './jira';
import { BriefView, FlagList, RouteLozenge, SyntheticBanner } from './ui';
import { buildBrief, renderAdf } from '../shared/brief.js';
import { ROUTES } from '../shared/rules.js';
import { currentRoute } from '../shared/visit.js';
import { TRANSITION, panelMode } from '../shared/workflow.js';
import {
    MAX_NOTES_CHARS, SEXES, toIntake, withIntake, withRetriage, withReferral,
    withConsultationStarted, withFinding, withClosed,
} from '../shared/visitActions.js';

// Options for the route pickers: one entry per route in ROUTES.
const ROUTE_OPTIONS = ROUTES.map(route => ({ label: route, value: route }));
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
            const [user, v, s] = await Promise.all([getMe(), getVisit(issueKey), getStatus(issueKey)]);
            setMe(user);
            setVisit(v);
            setStatus(s);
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

    // Save -> (comment) -> transition -> refresh the Jira page.
    const commit = async (next, transitionName, { comment = false } = {}) => {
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

    // ---- One handler per button. ----------------------------------------
    const onSaveIntake = (data) => run('save intake', () =>
        commit(withIntake(visit, toIntake(data), me), TRANSITION.SAVE_INTAKE));

    const onConfirm = (route) => run('confirm referral', () =>
        commit(withReferral(visit, route, me), TRANSITION.CONFIRM_REFERRAL, { comment: true }));

    const onRetriage = () => run('re-triage', () =>
        commit(withRetriage(visit, me), TRANSITION.RETRIAGE));

    const onStartConsultation = () => run('start consultation', () =>
        commit(withConsultationStarted(visit, me), TRANSITION.START_CONSULTATION));

    const onAddFinding = (text) => run('add finding', async () => {
        await commit(withFinding(visit, { stop: currentRoute(visit), text }, me), null);
        setFindingFormKey(k => k + 1);   // new key = fresh, empty form
    });

    const onReferOnward = (route) => run('refer onward', () =>
        commit(withReferral(visit, route, me), TRANSITION.REFER_ONWARD, { comment: true }));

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

    const { mode, transition: pending } = panelMode(status, visit);
    if (mode === 'notVisit') return <Text>This panel works on Visit work items.</Text>;

    return (
        <Stack space="space.200">
            {visit?.synthetic && <SyntheticBanner />}
            {actionError && (
                <SectionMessage appearance="error" title="That step did not finish">
                    <Text>{actionError}</Text>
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
            {mode === 'incomplete' && (
                <SectionMessage appearance="warning" title="Visit data is incomplete">
                    <Text>The status is {status}, but the data for that step is missing. Ask an admin to check this work item.</Text>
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

const TriageView = ({ visit, onConfirm, busy }) => {
    const { triage } = visit;
    // The picker starts on the rules' suggestion. This state belongs to this
    // screen only; it is thrown away when the status changes.
    const [choice, setChoice] = useState(optionFor(triage.route));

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
            <Inline>
                <Button appearance="primary" isDisabled={busy || !choice} onClick={() => onConfirm(choice.value)}>
                    Confirm referral
                </Button>
            </Inline>
        </Stack>
    );
};

// ---- Referred: brief, then re-triage or start consultation --------------

const ReferredView = ({ visit, onRetriage, onStart, busy }) => (
    <Stack space="space.200">
        <BriefView brief={buildBrief(visit)} />
        <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy} onClick={onStart}>Start consultation</Button>
            <Button isDisabled={busy} onClick={onRetriage}>Re-triage</Button>
        </Inline>
    </Stack>
);

// ---- In Consultation: brief, add finding, refer onward, close -----------

const FindingForm = ({ stop, onAddFinding, busy }) => {
    const { handleSubmit, register, getFieldId, formState } = useForm();
    return (
        <Form onSubmit={handleSubmit((data) => onAddFinding(data.text))}>
            <Stack space="space.050">
                <Heading size="xsmall">Add finding</Heading>
                <Text>Recorded at: {stop ?? 'unknown stop'}</Text>
                <Label labelFor={getFieldId('text')}>Finding<RequiredAsterisk /></Label>
                <TextArea {...register('text', { required: 'Write the finding first' })} />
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
    return (
        <Stack space="space.300">
            <BriefView brief={buildBrief(visit)} />
            {/* Changing `key` makes React throw the old form away and draw a
                new, empty one: that's how the form clears after a save. */}
            <FindingForm key={findingFormKey} stop={currentRoute(visit)} onAddFinding={onAddFinding} busy={busy} />
            <Stack space="space.050">
                <Heading size="xsmall">Next step</Heading>
                <Label labelFor="next-route">Refer onward to</Label>
                <Select inputId="next-route" options={ROUTE_OPTIONS} value={next} onChange={setNext}
                    placeholder="Choose the next stop" isDisabled={busy} />
                <Inline space="space.100">
                    <Button appearance="primary" isDisabled={busy || !next} onClick={() => onReferOnward(next.value)}>
                        Refer onward
                    </Button>
                    <Button appearance="warning" isDisabled={busy} onClick={onClose}>Close visit</Button>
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
