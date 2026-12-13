// src/frontend/panel.jsx : Visit issue panel   (PLACEHOLDER, SOP 5.7 + 5.8 gate)
//
// Manifest: jira:issuePanel "visit-panel" -> resource "panel-ui" -> this file.
// The real panel (state machine, intake form, brief view) comes in SOP 5.9/5.10.
// For now it proves, once deployed:
//   1. the panel module renders on a work item,
//   2. useProductContext() gives us the work item key,
//   3. the frontend can import shared code from src/shared/ (rules.js),
//   4. (SOP 5.8 gate) getMe() and getVisit() from jira.js work from the
//      browser. Open the browser console (F12) to see the result lines.
//
// UI Kit rule: only components from @forge/react (Text, Stack, ...). Never
// HTML tags like <div>, and never components from other React libraries.
// From 'react' we import React (so JSX compiles) and the hooks, which are
// plain functions, not components.
//
// PRIVACY: never console.log visit content. Log the work item key and an
// event name only.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, { SectionMessage, Stack, Text, useProductContext } from '@forge/react';
import { evaluate } from '../shared/rules.js';
import { getMe, getVisit } from './jira.js';

const App = () => {
    // useProductContext() is a hook: it returns undefined on the first render
    // and then re-renders with the context once Jira has sent it. Optional
    // chaining (?.) keeps that first render from crashing.
    const context = useProductContext();
    const issueKey = context?.extension?.issue?.key;

    // State for the two Jira calls. undefined = still loading.
    const [me, setMe] = useState(undefined);
    const [visit, setVisit] = useState(undefined);   // null = no property yet
    const [error, setError] = useState(null);

    // useEffect runs after render. The [issueKey] list means "run again only
    // when issueKey changes", so this fires once the key arrives, not on
    // every re-render.
    useEffect(() => {
        if (!issueKey) return;   // context not loaded yet

        // `cancelled` stops a slow reply from updating the panel after the
        // user has moved to a different work item.
        let cancelled = false;

        // An effect function can't be async itself, so define one and call it.
        const load = async () => {
            try {
                const [user, stored] = await Promise.all([getMe(), getVisit(issueKey)]);
                if (cancelled) return;
                setMe(user);
                setVisit(stored);
                console.log(`visit-panel ${issueKey}: getMe ok, getVisit ok (${stored ? 'property found' : 'no property'})`);
            } catch (err) {
                if (cancelled) return;
                // err.message from jira.js is "Jira <status> on <METHOD> <path>":
                // safe to show and log, it never contains visit content.
                setError(err.message);
                console.error(`visit-panel ${issueKey}: load failed: ${err.message}`);
            }
        };
        load();

        // Cleanup: runs when issueKey changes or the panel closes.
        return () => { cancelled = true; };
    }, [issueKey]);

    // evaluate({}) runs the shared rules engine on an empty intake. With no
    // rule matching, it returns the default route, 'general_medicine'.
    const defaultRoute = evaluate({}).route;

    let visitText = 'loading...';
    if (visit === null) visitText = 'no visit property yet';
    else if (visit) visitText = `found (schemaVersion ${visit.schemaVersion ?? '?'})`;

    return (
        <Stack space="space.100">
            <Text>Patient Visit panel (placeholder)</Text>
            <Text>Work item: {issueKey ?? 'loading...'}</Text>
            <Text>Shared rules loaded, default route: {defaultRoute}</Text>
            {error ? (
                <SectionMessage appearance="error" title="Could not load from Jira">
                    <Text>{error}</Text>
                </SectionMessage>
            ) : (
                <>
                    <Text>Signed in as: {me ? me.displayName : 'loading...'}</Text>
                    <Text>Visit property: {visitText}</Text>
                </>
            )}
        </Stack>
    );
};

// ForgeReconciler.render mounts the UI Kit app. StrictMode only adds extra
// checks in development; it renders nothing itself.
ForgeReconciler.render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
