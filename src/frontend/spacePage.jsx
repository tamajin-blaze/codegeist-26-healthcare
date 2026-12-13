// src/frontend/spacePage.jsx : "Patient Flow" project page   (PLACEHOLDER for SOP 5.7)
//
// Manifest: jira:projectPage "patient-flow-page" -> resource "space-ui" -> this file.
// The real page (Queue, Demo data seeder, Rules tabs) comes in SOP 5.12.
// For now it only proves the page is wired up and shows in the space sidebar.
//
// UI Kit rule: only components from @forge/react; `React` is imported only so
// JSX can be compiled.

import React from 'react';
import ForgeReconciler, { Text } from '@forge/react';

const App = () => <Text>Patient Flow (placeholder)</Text>;

ForgeReconciler.render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
