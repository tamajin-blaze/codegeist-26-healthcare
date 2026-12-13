// src/shared/brief.js : the pre-arrival brief   (SOP section 5.5)
//
// Design: build the brief ONCE as plain data (buildBrief), then render it
// three ways:
//   - the panel reads the data directly (BriefView in the frontend)
//   - renderAdf()  -> Atlassian Document Format, posted as a Jira comment
//   - renderText() -> one plain string, returned to the Rovo agent
// One builder means the panel, the comment and Rovo always say the same thing.
//
// Every item carries a source tag, "<where> · <who> · <HH:MM> UTC", built from
// the `by` and `at` already stored on the visit. That tag is what lets a
// clinician (or Rovo) say where each fact came from.
//
// Like everything in src/shared/, this file never imports Forge packages, so
// `node --test` can run it.

import { currentRoute } from './visit.js';
import { RULES } from './rules.js';
import { label } from './labels.js';
import { rrPoints, spo2Points, sbpPoints, hrPoints, tempPoints } from './news2.js';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

// "HH:MM UTC" from an ISO timestamp like '2026-12-12T09:12:00.000Z'.
// slice(11, 16) cuts out characters 11 to 15 ("09:12"). The ISO string is
// already in UTC, so no timezone maths is needed and tests are deterministic.
// Anything that doesn't look like an ISO timestamp becomes 'time unknown'.
function timeOf(at) {
    return typeof at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at)
        ? `${at.slice(11, 16)} UTC`
        : 'time unknown';
}

// The display name from a stamp's `by`. stamp() allows a missing displayName
// (stored as null), so fall back to 'unknown' and keep the tag non-empty.
function nameOf(by) {
    return (typeof by?.name === 'string' && by.name.trim()) || 'unknown';
}

// Build one source tag: "<where> · <who> · <HH:MM> UTC".
function sourceTag(where, who, at) {
    return `${where} · ${who} · ${timeOf(at)}`;
}

// Build one item, or null if there is no text to show. ADF rejects empty text
// nodes, so empty items are dropped here, at the one place items are made.
function makeItem(text, source) {
    const clean = text == null ? '' : String(text).trim();   // == null: null or undefined
    return clean ? { text: clean, source } : null;
}

// Which rule produced a red flag, for its source tag ('R1 · triage · ...').
// Most rules have one fixed `flag`, so look it up in RULES (one source of
// truth). R8 builds 'drug_allergy_<drug>' names, so match it by prefix.
function ruleForFlag(flag) {
    const rule = RULES.find(r => r.flag === flag);
    if (rule) return rule.id;
    if (String(flag).startsWith('drug_allergy_')) return 'R8';
    return 'rules';
}

// Vitals in NEWS2 table order. `points` is the matching news2.js function.
const VITALS = [
    { key: 'rr',   label: 'RR',   unit: ' breaths/min', points: rrPoints },
    { key: 'spo2', label: 'SpO2', unit: '%',            points: spo2Points },
    { key: 'sbp',  label: 'SBP',  unit: ' mmHg',        points: sbpPoints },
    { key: 'hr',   label: 'HR',   unit: ' beats/min',   points: hrPoints },
    { key: 'temp', label: 'Temp', unit: ' °C',          points: tempPoints, decimals: 1 },
];

// '1 point' / '3 points'
const pointsText = (n) => `${n} point${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------------------
// buildBrief(visit) -> { title, route, synthetic, sections: [{ title, items }] }
// Sections with no items are left out. Red flags come first because they
// matter most to the next clinician.
// ---------------------------------------------------------------------------
export function buildBrief(visit) {
    // Read with fallbacks so a partial visit still gives a usable brief.
    const intake = visit?.intake ?? {};
    const triage = visit?.triage ?? null;
    const referrals = Array.isArray(visit?.referrals) ? visit.referrals : [];
    const findings = Array.isArray(visit?.findings) ? visit.findings : [];

    // Facts typed at intake share one source tag.
    const intakeSource = sourceTag('intake', nameOf(intake.by), intake.at);

    // A finding's tag says which stop wrote it.
    const findingItem = (f) =>
        makeItem(f?.text, sourceTag(f?.stop || 'finding', nameOf(f?.by), f?.at));

    // --- Red flags (from triage; rule id is the "where") ---
    const redFlags = (Array.isArray(triage?.redFlags) ? triage.redFlags : [])
        // Text is the label people read; the rule lookup still uses the id.
        .map(flag => makeItem(label(flag), sourceTag(ruleForFlag(flag), 'triage', triage.at)));

    // --- New since last stop ---
    // afterReferral is referrals.length when the finding was written, so the
    // previous stop's findings have afterReferral === referrals.length - 1.
    // With no referrals that is -1, which matches nothing: section left out.
    const lastStop = referrals.length - 1;
    const newSinceLastStop = findings
        .filter(f => f?.afterReferral === lastStop)
        .map(findingItem);

    // --- Presenting complaint (complaint, then notes) ---
    const complaint = [
        makeItem(intake.complaint, intakeSource),
        makeItem(intake.notes, intakeSource),
    ];

    // --- Vitals ---
    // Points are shown only when NEWS2 was scored (adults with full vitals).
    const scored = triage?.news2 != null && typeof triage.news2.total === 'number';
    const vitals = VITALS.map(({ key, label, unit, points, decimals }) => {
        const value = intake.vitals?.[key];
        if (typeof value !== 'number' || Number.isNaN(value)) return null;
        const shown = decimals ? value.toFixed(decimals) : String(value);
        const suffix = scored ? ` (${pointsText(points(value))})` : '';
        return makeItem(`${label} ${shown}${unit}${suffix}`, intakeSource);
    });
    const vitalsTitle = scored ? `Vitals (NEWS2 ${triage.news2.total})` : 'Vitals (NEWS2 not scored)';

    // --- Allergies ---
    // [] means "asked, none" (see the data contract), which is worth saying.
    // A missing list means "not recorded", so the section is left out.
    let allergies = [];
    if (Array.isArray(intake.allergies)) {
        allergies = intake.allergies.length
            ? intake.allergies.map(a => makeItem(a, intakeSource))
            : [makeItem('No known allergies', intakeSource)];
    }

    // --- Why this route (triage reasons, "R7: ..." split into id + text) ---
    const why = (Array.isArray(triage?.reasons) ? triage.reasons : []).map(reason => {
        const match = /^(R\w+): (.*)$/s.exec(String(reason));
        return match
            ? makeItem(match[2], sourceTag(match[1], 'triage', triage.at))
            : makeItem(reason, sourceTag('rules', 'triage', triage.at));
    });

    // --- All findings, oldest first ---
    const allFindings = findings.map(findingItem);

    // --- Referrals, oldest first; say when the nurse overrode the rules ---
    // e.g. "Referred to Radiology (override; rules suggested Emergency; reason: ...)"
    const referralItems = referrals.map((r, i) => {
        const notes = [];
        if (r?.overridden && r?.suggested) notes.push(`override; rules suggested ${label(r.suggested)}`);
        const reason = typeof r?.overrideReason === 'string' ? r.overrideReason.trim() : '';
        if (reason) notes.push(`reason: ${reason}`);
        const extra = notes.length ? ` (${notes.join('; ')})` : '';
        return makeItem(
            r?.route ? `Referred to ${label(r.route)}${extra}` : null,
            sourceTag(`referral ${i + 1}`, nameOf(r?.by), r?.at),
        );
    });

    const sections = [
        { title: 'Red flags', items: redFlags },
        { title: 'New since last stop', items: newSinceLastStop },
        { title: 'Presenting complaint', items: complaint },
        { title: vitalsTitle, items: vitals },
        { title: 'Allergies', items: allergies },
        { title: 'Why this route', items: why },
        { title: 'All findings', items: allFindings },
        { title: 'Referrals', items: referralItems },
    ]
        // Drop the nulls from makeItem, then drop sections left with nothing.
        // filter(Boolean) keeps only "truthy" values, so null is removed.
        .map(s => ({ ...s, items: s.items.filter(Boolean) }))
        .filter(s => s.items.length > 0);

    // Title: "Test Patient Ravi M, 58 M". Missing parts are skipped.
    const who = [intake.age, intake.sex].filter(x => x != null && x !== '').join(' ');
    const name = (typeof intake.name === 'string' && intake.name.trim()) || 'Unnamed patient';
    const title = who ? `${name}, ${who}` : name;

    return {
        title,
        route: currentRoute(visit),
        synthetic: visit?.synthetic === true,
        sections,
    };
}

// ---------------------------------------------------------------------------
// renderText(brief) -> one string, for Rovo.
// Title, route, then each section as a heading line and "- text [source]".
// Rovo is told to keep the [source] tag after every fact it repeats.
// ---------------------------------------------------------------------------
export function renderText(brief) {
    const lines = [brief.title, `Route: ${brief.route ? label(brief.route) : 'not set'}`];
    if (brief.synthetic) lines.push('Synthetic demo data. Not a real patient.');

    for (const section of brief.sections) {
        lines.push('', section.title);     // '' gives a blank line before each heading
        for (const item of section.items) {
            lines.push(`- ${item.text} [${item.source}]`);
        }
    }
    return lines.join('\n');
}

// ---------------------------------------------------------------------------
// renderAdf(brief) -> Atlassian Document Format document for a Jira comment.
// ADF is JSON describing rich text: a doc holds block nodes (paragraph,
// heading, bulletList), which hold inline text nodes. Jira rejects empty text
// nodes and empty lists, so we never pass '' or [] (buildBrief already drops
// empty items and sections; textNode adds a last safety net).
// ---------------------------------------------------------------------------
const textNode = (text, marks) => ({
    type: 'text',
    text: String(text).trim() || '-',
    ...(marks ? { marks } : {}),      // only add `marks` when there are some
});
const para = (text) => ({ type: 'paragraph', content: [textNode(text)] });
const bold = (text) => ({ type: 'paragraph', content: [textNode(text, [{ type: 'strong' }])] });
const bullets = (lines) => ({
    type: 'bulletList',
    content: lines.map((t) => ({ type: 'listItem', content: [para(t)] })),
});

export function renderAdf(brief) {
    const content = [
        { type: 'heading', attrs: { level: 3 }, content: [textNode(brief.title)] },
        para(`Route: ${brief.route ? label(brief.route) : 'not set'}`),
    ];
    if (brief.synthetic) content.push(para('Synthetic demo data. Not a real patient.'));

    for (const section of brief.sections) {
        if (section.items.length === 0) continue;    // never emit an empty list
        content.push(
            bold(section.title),
            bullets(section.items.map(item => `${item.text} [${item.source}]`)),
        );
    }

    return { type: 'doc', version: 1, content };
}
