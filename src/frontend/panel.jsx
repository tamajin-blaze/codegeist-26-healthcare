// src/frontend/panel.jsx : Visit issue panel   (PLACEHOLDER for SOP 5.7)
//
// Manifest: jira:issuePanel "visit-panel" -> resource "panel-ui" -> this file.
// The real panel (state machine, intake form, brief view) comes in SOP 5.9/5.10.
// For now it proves three things once deployed:
//   1. the panel module is wired up and renders on a work item,
//   2. useProductContext() gives us the work item key,
//   3. the frontend can import shared code from src/shared/ (rules.js).
//
// UI Kit rule: only components from @forge/react (Text, Stack, ...). Never
// HTML tags like <div>, and never components from other React libraries.
// `React` itself is imported only so JSX (<Text>...) can be compiled.

import React from 'react';
import ForgeReconciler, { Stack, Text, useProductContext } from '@forge/react';
import { evaluate } from '../shared/rules.js';

const App = () => {
    // useProductContext() is a hook: it returns undefined on the first render
    // and then re-renders with the context once Jira has sent it. Optional
    // chaining (?.) keeps that first render from crashing.
    const context = useProductContext();
    const issueKey = context?.extension?.issue?.key;

    // evaluate({}) runs the shared rules engine on an empty intake. With no
    // rule matching, it returns the default route, 'general_medicine'.
    const defaultRoute = evaluate({}).route;

    return (
        <Stack space="space.100">
            <Text>Patient Visit panel (placeholder)</Text>
            <Text>Work item: {issueKey ?? 'loading...'}</Text>
            <Text>Shared rules loaded, default route: {defaultRoute}</Text>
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
