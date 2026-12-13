// src/frontend/spacePage.jsx : "Patient Flow" project page   (SOP 5.12)
//
// Manifest: jira:projectPage "patient-flow-page" -> resource "space-ui" -> this file.
//
// Three tabs:
//   Queue      every work item in the project, most urgent first
//   Rules      the triage rules, so anyone can see "how does it decide?"
//   Demo data  the seeder (logic in src/shared/seeder.js)
//
// The rows for both tables come from src/shared/queue.js (tested in Node).
// This file only turns those rows into DynamicTable cells.
//
// UI Kit rule: only components from @forge/react (never HTML tags, never
// "Table"); `React` is imported only so JSX can be compiled.

import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
    Button, DynamicTable, Heading, Inline, Link, SectionMessage, Stack,
    Tab, TabList, TabPanel, Tabs, Text, useProductContext,
} from '@forge/react';

import * as jira from './jira';
import { RouteLozenge } from './ui';
import { seedDemoVisits } from '../shared/seeder.js';
import { NONE, NEWS2_CITATION, queueRows, rulesRows } from '../shared/queue.js';

// =========================================================================
// App: reads the project key and lays out the tabs.
// =========================================================================
const App = () => {
    const context = useProductContext();
    // `?.` at every step: context is undefined until Jira sends it.
    const projectKey = context?.extension?.project?.key;

    return (
        <Tabs id="patient-flow-tabs">
            <TabList>
                <Tab>Queue</Tab>
                <Tab>Rules</Tab>
                <Tab>Demo data</Tab>
            </TabList>
            <TabPanel><QueueTab projectKey={projectKey} /></TabPanel>
            <TabPanel><RulesTab /></TabPanel>
            <TabPanel><DemoDataTab projectKey={projectKey} /></TabPanel>
        </Tabs>
    );
};

// =========================================================================
// Queue tab
// =========================================================================

// DynamicTable `head`: one cell per column. `key` names the column.
const QUEUE_HEAD = {
    cells: [
        { key: 'key', content: 'Key' },
        { key: 'patient', content: 'Patient' },
        { key: 'status', content: 'Status' },
        { key: 'route', content: 'Route' },
        { key: 'redFlags', content: 'Red flags' },
        { key: 'news2', content: 'NEWS2' },
    ],
};

// One queueRows() row -> one DynamicTable row. Each cell needs its own key.
const toQueueTableRow = (row) => ({
    key: row.key,
    cells: [
        // Link sits inside Text, as the UI Kit docs recommend for inline links.
        { key: 'key', content: <Text><Link href={row.href}>{row.key}</Link></Text> },
        { key: 'patient', content: row.patient },
        { key: 'status', content: row.status },
        { key: 'route', content: row.route ? <RouteLozenge route={row.route} /> : NONE },
        { key: 'redFlags', content: String(row.redFlags) },
        { key: 'news2', content: String(row.news2) },
    ],
});

const QueueTab = ({ projectKey }) => {
    // State: the rows on screen, whether we're loading, and any error.
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    const load = async () => {
        if (!projectKey) return;
        setLoading(true);
        setError(null);
        try {
            setRows(queueRows(await jira.searchVisits(projectKey)));
        } catch (e) {
            setError(e.message);
            // Key and message only; the message never contains visit content.
            console.error(`patient-flow ${projectKey}: queue load failed: ${e.message}`);
        } finally {
            setLoading(false);
        }
    };

    // Load as soon as the project key is known (and again if it changes).
    useEffect(() => { load(); }, [projectKey]);

    return (
        <Stack space="space.200">
            <Inline space="space.100" alignBlock="center" spread="space-between">
                <Heading size="medium">Queue</Heading>
                <Button isDisabled={loading || !projectKey} onClick={load}>Refresh</Button>
            </Inline>
            <Text>Emergencies first, then urgent review, then everyone else (newest first within each group).</Text>
            {error && (
                <SectionMessage appearance="error" title="Could not load the queue">
                    <Text>{error}</Text>
                </SectionMessage>
            )}
            <DynamicTable
                label="Patient queue"
                head={QUEUE_HEAD}
                rows={rows.map(toQueueTableRow)}
                isLoading={loading}
                rowsPerPage={20}
                emptyView={<Text>No visits in this space yet. Load demo data, or create a Visit work item.</Text>}
            />
        </Stack>
    );
};

// =========================================================================
// Rules tab (no Jira calls: RULES is part of the app)
// =========================================================================

const RULES_HEAD = {
    cells: [
        { key: 'id', content: 'Rule' },
        { key: 'condition', content: 'When' },
        { key: 'route', content: 'Route' },
        { key: 'flag', content: 'Red flag' },
        { key: 'reason', content: 'Why' },
    ],
};

// Worked out once when the file loads; the rules never change at run time.
const RULES_TABLE_ROWS = rulesRows().map((r) => ({
    key: r.id,
    cells: ['id', 'condition', 'route', 'flag', 'reason'].map((col) => ({ key: col, content: r[col] })),
}));

const RulesTab = () => (
    <Stack space="space.200">
        <Heading size="medium">Triage rules</Heading>
        <Text>Every rule that matches adds its flag; the most urgent matching route wins.</Text>
        <DynamicTable label="Triage rules" head={RULES_HEAD} rows={RULES_TABLE_ROWS} />
        <Text size="small">Source: {NEWS2_CITATION}.</Text>
    </Stack>
);

// =========================================================================
// Demo data tab: the seeder, unchanged (only moved into its own component).
// =========================================================================
const DemoDataTab = ({ projectKey }) => {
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
