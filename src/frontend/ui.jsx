// src/frontend/ui.jsx : shared display pieces   (SOP section 5.9)
//
// Small components used by the issue panel (panel.jsx) and the Patient Flow
// page (spacePage.jsx). They only DISPLAY data passed in as props: no Jira
// calls, no state. That keeps them simple and the same everywhere.
//
// A "component" is a function that takes one object of inputs ("props") and
// returns what to draw. <RouteLozenge route="emergency" /> calls
// RouteLozenge({ route: 'emergency' }).
//
// UI Kit rule: only components from @forge/react. Never HTML tags such as
// <div> or <span>, and never "Table" (UI Kit has DynamicTable instead).

import React from 'react';
import {
    Em, Heading, Inline, List, ListItem, Lozenge, SectionMessage, Stack, Text,
} from '@forge/react';
import { label } from '../shared/labels.js';

// ---------------------------------------------------------------------------
// RouteLozenge({ route }): the route as a coloured label.
//   emergency     -> red     ('removed')
//   urgent_review -> yellow  ('moved')
//   anything else -> blue    ('inprogress')
// No route yet (null) -> grey "no route". Text uses label(): 'Urgent review'.
// ---------------------------------------------------------------------------
export const RouteLozenge = ({ route }) => {
    if (!route) return <Lozenge>no route</Lozenge>;
    const appearance =
        route === 'emergency' ? 'removed'
            : route === 'urgent_review' ? 'moved'
                : 'inprogress';
    // Colour is picked from the id; the text shown is the label.
    return <Lozenge appearance={appearance} isBold>{label(route)}</Lozenge>;
};

// ---------------------------------------------------------------------------
// FlagList({ flags }): red flags in a red box, or "No red flags".
// ---------------------------------------------------------------------------
export const FlagList = ({ flags }) => {
    if (!Array.isArray(flags) || flags.length === 0) {
        return <Text>No red flags</Text>;
    }
    return (
        <SectionMessage appearance="error" title="Red flags">
            <List type="unordered">
                {/* `key` lets React tell list items apart when the list
                    changes. Flags are unique, so the flag itself works. */}
                {flags.map(flag => <ListItem key={flag}>{label(flag)}</ListItem>)}
            </List>
        </SectionMessage>
    );
};

// ---------------------------------------------------------------------------
// SyntheticBanner(): shown on seeded demo visits.
// ---------------------------------------------------------------------------
export const SyntheticBanner = () => (
    <SectionMessage appearance="information">
        <Text>Synthetic demo data. Not a real patient.</Text>
    </SectionMessage>
);

// ---------------------------------------------------------------------------
// BriefView({ brief }): the brief from buildBrief(visit) (src/shared/brief.js).
// Title and route on top, then each section as a heading with its items.
// Every item ends with its source tag in italics, e.g.
//   SBP 88 mmHg (3 points) [intake · Reception desk · 09:12 UTC]
// buildBrief already leaves out empty sections and empty items.
// ---------------------------------------------------------------------------
export const BriefView = ({ brief }) => {
    if (!brief) return null;   // null means "draw nothing"
    return (
        <Stack space="space.200">
            <Inline space="space.100" alignBlock="center" shouldWrap>
                <Heading size="small">{brief.title}</Heading>
                <RouteLozenge route={brief.route} />
            </Inline>
            {brief.sections.map(section => (
                <Stack key={section.title} space="space.050">
                    <Heading size="xsmall">{section.title}</Heading>
                    {/* Two items can share the same text, so the key adds
                        the position (i) to keep it unique. */}
                    {section.items.map((item, i) => (
                        <Text key={`${i}-${item.text}`}>
                            {item.text} <Em>[{item.source}]</Em>
                        </Text>
                    ))}
                </Stack>
            ))}
        </Stack>
    );
};
