// src/frontend/spacePage.jsx : "Patient Flow" project page
//
// Manifest: jira:projectPage "patient-flow-page" -> resource "space-ui" -> this file.
//
// So far only the Demo data part of SOP 5.12 is here. The Queue and Rules
// tabs come with the rest of 5.12.
//
// The seeding steps live in src/shared/seeder.js (tested in Node). This file
// only passes it the real Jira functions and shows what happened.
//
// UI Kit rule: only components from @forge/react; `React` is imported only so
// JSX can be compiled.

import React, { useRef, useState } from 'react';
import ForgeReconciler, {
    Button, Heading, Inline, SectionMessage, Stack, Text, useProductContext,
} from '@forge/react';

import * as jira from './jira';
import { seedDemoVisits } from '../shared/seeder.js';

const App = () => {
    const context = useProductContext();
    const projectKey = context?.extension?.project?.key;

    // State: what the Demo data section shows.
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(null);   // e.g. "3 of 6 loaded"
    const [result, setResult] = useState(null);       // { appearance, title, text }
    const lock = useRef(false);                       // blocks a double click at once

    const onSeed = async () => {
        if (lock.current || !projectKey) return;
        lock.current = true;
        setBusy(true);
        setResult(null);
        setProgress(null);
        try {
            const me = await jira.getMe();
            const out = await seedDemoVisits({
                projectKey,
                user: me,
                jira,   // the real Jira functions; tests pass fakes instead
                onProgress: (done, total) => setProgress(`${done} of ${total} loaded`),
            });
            setResult(out.status === 'alreadyLoaded'
                ? { appearance: 'information', title: 'Demo data already loaded', text: 'This space already has synthetic demo visits.' }
                : { appearance: 'success', title: 'Demo data loaded', text: `Created ${out.keys.join(', ')}.` });
            console.log(`patient-flow ${projectKey}: seed ${out.status}`);
        } catch (e) {
            // e.message is safe to show and log: it never contains visit
            // content (e.g. the "no Visit work type" message, or "Jira 403 on ...").
            setResult({ appearance: 'error', title: 'Could not load demo data', text: e.message });
            console.error(`patient-flow ${projectKey}: seed failed: ${e.message}`);
        } finally {
            lock.current = false;
            setBusy(false);
        }
    };

    return (
        <Stack space="space.200">
            <Heading size="medium">Demo data</Heading>
            <Text>Creates six synthetic visits in different stages. No real patient data.</Text>
            <Inline>
                <Button appearance="primary" isDisabled={busy || !projectKey} onClick={onSeed}>
                    Load demo data
                </Button>
            </Inline>
            {progress && <Text>{progress}</Text>}
            {result && (
                <SectionMessage appearance={result.appearance} title={result.title}>
                    <Text>{result.text}</Text>
                </SectionMessage>
            )}
        </Stack>
    );
};

ForgeReconciler.render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
