// Tests for src/shared/brief.js (SOP section 5.5: the brief).
//
// Run with:   node --test
//
// Covers:
//   1. Gate: Lakshmi (two referrals) - "New since last stop" holds only the
//      previous stop's findings; every item has a non-empty source; renderAdf
//      has no empty text.
//   2. buildBrief details: title, section order, source tags, vitals points,
//      allergies, reasons, referrals, child (no NEWS2).
//   3. renderText / renderAdf format.
//   4. Missing data never throws and never produces empty text.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { buildBrief, renderText, renderAdf } from '../src/shared/brief.js';
import { evaluate } from '../src/shared/rules.js';
import { emptyVisit } from '../src/shared/visit.js';
import { SEED_VISITS } from '../src/shared/seedData.js';

// ---------------------------------------------------------------------------
// Fixture: turn a seed into a stored visit, the way the seeder will
// (intake -> evaluate() -> demo referrals and findings). Times are fixed so
// source tags are predictable.
// ---------------------------------------------------------------------------

const RECEPTION = { accountId: 'acc-reception', name: 'Reception desk' };
const NURSE = { accountId: 'acc-nurse', name: 'Nurse A' };

function visitFromSeed(seed) {
    const { demo } = seed;
    const intake = {
        name: seed.name, age: seed.age, sex: seed.sex, complaint: seed.complaint,
        vitals: seed.vitals, allergies: seed.allergies, notes: seed.notes,
        by: RECEPTION, at: '2026-12-12T09:12:00.000Z',
    };
    const triage = { ...evaluate(intake), at: '2026-12-12T09:12:01.000Z' };

    const referrals = demo.referrals.map((route, i) => ({
        route,
        suggested: triage.route,
        overridden: route !== triage.route,
        by: NURSE,
        at: `2026-12-12T1${i}:00:00.000Z`,          // 10:00, 11:00, ...
    }));

    // Registered visits have no seeded findings (findingAfterReferral is []).
    const findings = demo.findingAfterReferral.map((afterReferral, i) => ({
        ...seed.findings[i],
        afterReferral,
        by: { accountId: `acc-${seed.findings[i].stop}`, name: `${seed.findings[i].stop} staff` },
        // Written after referral number `afterReferral`: 0 -> 09:3x (triage),
        // 1 -> 10:3x (after the 10:00 referral), and so on.
        at: `2026-12-12T${String(9 + afterReferral).padStart(2, '0')}:3${i}:00.000Z`,
    }));

    return { ...emptyVisit(), synthetic: true, intake, triage, referrals, findings };
}

const seed = (first) => SEED_VISITS.find(v => v.name.includes(` ${first} `));
const section = (brief, title) => brief.sections.find(s => s.title === title);

// Walk every node of an ADF document and return the problems found:
// empty / non-string text nodes, and containers with no content.
function adfProblems(node, path = 'doc') {
    const problems = [];
    if (node.type === 'text') {
        if (typeof node.text !== 'string' || node.text.trim() === '') problems.push(`${path}: empty text`);
        return problems;
    }
    if ('content' in node) {
        if (!Array.isArray(node.content) || node.content.length === 0) {
            problems.push(`${path} (${node.type}): empty content`);
        } else {
            node.content.forEach((child, i) => problems.push(...adfProblems(child, `${path}.${i}`)));
        }
    }
    return problems;
}

// ---------------------------------------------------------------------------
// 1. Gate
// ---------------------------------------------------------------------------

describe('Gate: Lakshmi with two referrals', () => {
    const visit = visitFromSeed(seed('Lakshmi'));
    const brief = buildBrief(visit);

    test('fixture really has two referrals', () => {
        assert.equal(visit.referrals.length, 2);
    });

    test('"New since last stop" holds only findings with afterReferral === referrals.length - 1', () => {
        const expected = visit.findings
            .filter(f => f.afterReferral === visit.referrals.length - 1)
            .map(f => f.text);
        assert.equal(expected.length, 2);       // radiology + pharmacy, not triage
        assert.deepEqual(section(brief, 'New since last stop').items.map(i => i.text), expected);
    });

    test('every item has a non-empty source', () => {
        for (const s of brief.sections) {
            for (const item of s.items) {
                assert.equal(typeof item.source, 'string');
                assert.ok(item.source.trim().length > 0, `${s.title}: "${item.text}"`);
            }
        }
    });

    test('renderAdf output has no empty text (and no empty lists)', () => {
        assert.deepEqual(adfProblems(renderAdf(brief)), []);
    });
});

describe('Gate checks hold for every seed visit', () => {
    for (const s of SEED_VISITS) {
        test(s.name, () => {
            const brief = buildBrief(visitFromSeed(s));
            for (const sec of brief.sections) {
                assert.ok(sec.items.length > 0, `${sec.title} is empty`);
                for (const item of sec.items) {
                    assert.ok(item.text.trim(), `${sec.title}: empty text`);
                    assert.ok(item.source.trim(), `${sec.title}: empty source`);
                }
            }
            assert.deepEqual(adfProblems(renderAdf(brief)), []);
        });
    }
});

// ---------------------------------------------------------------------------
// 2. buildBrief details (Ravi matches the SOP example)
// ---------------------------------------------------------------------------

describe('buildBrief: Ravi (SOP example)', () => {
    const brief = buildBrief(visitFromSeed(seed('Ravi')));

    test('title, route, synthetic', () => {
        assert.equal(brief.title, 'Test Patient Ravi M, 58 M');
        assert.equal(brief.route, 'emergency');
        assert.equal(brief.synthetic, true);
    });

    test('red flags come first: label as text, rule id in the source', () => {
        assert.equal(brief.sections[0].title, 'Red flags');
        assert.deepEqual(brief.sections[0].items[0],
            { text: 'NEWS2 high risk (7 or more)', source: 'R1 · triage · 09:12 UTC' });
    });

    test('each red flag is tagged with the rule that raised it', () => {
        const sources = Object.fromEntries(
            section(brief, 'Red flags').items.map(i => [i.text, i.source.split(' · ')[0]]),
        );
        assert.deepEqual(sources, {
            'NEWS2 high risk (7 or more)': 'R1',
            'Single vital sign scoring 3': 'R3',
            'Chest pain with low blood pressure': 'R7',
            'Drug allergy: aspirin': 'R8',
        });
    });

    test('vitals title carries the NEWS2 total; items show points', () => {
        const vitals = section(brief, 'Vitals (NEWS2 9)');
        assert.ok(vitals, 'Vitals (NEWS2 9) section missing');
        assert.deepEqual(vitals.items.find(i => i.text.startsWith('SBP')),
            { text: 'SBP 88 mmHg (3 points)', source: 'intake · Reception desk · 09:12 UTC' });
        assert.deepEqual(vitals.items.map(i => i.text), [
            'RR 24 breaths/min (2 points)',
            'SpO2 93% (2 points)',
            'SBP 88 mmHg (3 points)',
            'HR 118 beats/min (2 points)',
            'Temp 36.8 °C (0 points)',
        ]);
    });

    test('no referrals yet: "New since last stop" and "Referrals" are left out', () => {
        assert.equal(section(brief, 'New since last stop'), undefined);
        assert.equal(section(brief, 'Referrals'), undefined);
    });

    test('sections appear in the SOP order', () => {
        assert.deepEqual(brief.sections.map(s => s.title), [
            'Red flags', 'Presenting complaint', 'Vitals (NEWS2 9)',
            'Allergies', 'Why this route', 'All findings',
        ]);
    });

    test('"Why this route" splits "R1: ..." into text and a rule source', () => {
        const first = section(brief, 'Why this route').items[0];
        assert.match(first.text, /^NEWS2 7 or more/);
        assert.equal(first.source, 'R1 · triage · 09:12 UTC');
    });

    test('presenting complaint lists complaint then notes', () => {
        assert.deepEqual(section(brief, 'Presenting complaint').items.map(i => i.text),
            ['chest pain', seed('Ravi').notes]);
    });
});

describe('buildBrief: other visits', () => {
    test('Meera: one referral -> new since last stop shows the triage finding', () => {
        const brief = buildBrief(visitFromSeed(seed('Meera')));
        assert.deepEqual(section(brief, 'New since last stop').items.map(i => i.text),
            [seed('Meera').findings[0].text]);
        assert.equal(section(brief, 'New since last stop').items[0].source,
            'triage · triage staff · 09:30 UTC');
    });

    test('Lakshmi: referrals list says when the nurse overrode the rules', () => {
        const brief = buildBrief(visitFromSeed(seed('Lakshmi')));
        assert.deepEqual(section(brief, 'Referrals').items, [
            { text: 'Referred to Radiology (override; rules suggested Orthopedics)', source: 'referral 1 · Nurse A · 10:00 UTC' },
            { text: 'Referred to Orthopedics', source: 'referral 2 · Nurse A · 11:00 UTC' },
        ]);
        assert.equal(brief.route, 'orthopedics');
    });

    test('Lakshmi: all three findings, oldest first, tagged by stop', () => {
        const brief = buildBrief(visitFromSeed(seed('Lakshmi')));
        assert.deepEqual(section(brief, 'All findings').items.map(i => i.source.split(' · ')[0]),
            ['triage', 'radiology', 'pharmacy']);
    });

    test('Kabir (child): vitals not scored, no points shown', () => {
        const brief = buildBrief(visitFromSeed(seed('Kabir')));
        const vitals = section(brief, 'Vitals (NEWS2 not scored)');
        assert.ok(vitals);
        assert.ok(vitals.items.every(i => !/point/.test(i.text)));
        assert.equal(section(brief, 'Red flags'), undefined);
    });

    test('empty allergy list says "No known allergies"', () => {
        const brief = buildBrief(visitFromSeed(seed('Asha')));
        assert.deepEqual(section(brief, 'Allergies').items.map(i => i.text), ['No known allergies']);
    });

    test('temperature always shows one decimal (38 -> 38.0)', () => {
        const brief = buildBrief(visitFromSeed(seed('Imran')));
        const vitals = brief.sections.find(s => s.title.startsWith('Vitals'));
        assert.ok(vitals.items.some(i => i.text === 'Temp 38.0 °C (0 points)'));
    });
});

// ---------------------------------------------------------------------------
// 3. Renderers
// ---------------------------------------------------------------------------

describe('renderText', () => {
    test('title, route, banner, then "heading" and "- text [source]" lines', () => {
        const text = renderText(buildBrief(visitFromSeed(seed('Ravi'))));
        const lines = text.split('\n');
        assert.equal(lines[0], 'Test Patient Ravi M, 58 M');
        assert.equal(lines[1], 'Route: Emergency');
        assert.equal(lines[2], 'Synthetic demo data. Not a real patient.');
        assert.equal(lines[3], '');
        assert.equal(lines[4], 'Red flags');
        assert.equal(lines[5], '- NEWS2 high risk (7 or more) [R1 · triage · 09:12 UTC]');
        assert.ok(lines.includes('- Drug allergy: aspirin [R8 · triage · 09:12 UTC]'));
    });

    test('every bullet line ends with a [source] tag', () => {
        const text = renderText(buildBrief(visitFromSeed(seed('Lakshmi'))));
        for (const line of text.split('\n').filter(l => l.startsWith('- '))) {
            assert.match(line, / \[[^\]]+ · [^\]]+ · [^\]]+\]$/);
        }
    });

    test('non-synthetic visit has no banner line', () => {
        const visit = { ...visitFromSeed(seed('Asha')), synthetic: false };
        assert.ok(!renderText(buildBrief(visit)).includes('Synthetic'));
    });
});

describe('renderAdf', () => {
    const doc = renderAdf(buildBrief(visitFromSeed(seed('Lakshmi'))));

    test('is an ADF doc, version 1, starting with a heading', () => {
        assert.equal(doc.type, 'doc');
        assert.equal(doc.version, 1);
        assert.equal(doc.content[0].type, 'heading');
        assert.equal(doc.content[0].content[0].text, 'Test Patient Lakshmi R, 67 F');
    });

    test('each section is a bold title paragraph followed by a bullet list', () => {
        const titleIndex = doc.content.findIndex(n =>
            n.content?.[0]?.text === 'Red flags' && n.content[0].marks?.[0]?.type === 'strong');
        assert.ok(titleIndex > 0);
        const list = doc.content[titleIndex + 1];
        assert.equal(list.type, 'bulletList');
        assert.equal(list.content[0].type, 'listItem');
        assert.equal(list.content[0].content[0].content[0].text,
            'Drug allergy: codeine [R8 · triage · 09:12 UTC]');
    });

    test('plain text nodes have no `marks` key at all', () => {
        assert.equal('marks' in doc.content[1].content[0], false);
    });

    test('hand-built brief with blank text or an empty section still gives valid ADF', () => {
        // buildBrief never produces these, but renderAdf is exported, so it
        // must not send Jira something it will reject.
        const odd = {
            title: ' ', route: null, synthetic: false,
            sections: [
                { title: 'Empty', items: [] },
                { title: '', items: [{ text: '', source: '' }] },
            ],
        };
        assert.deepEqual(adfProblems(renderAdf(odd)), []);
    });

    test('survives a JSON round trip unchanged (it is sent as JSON)', () => {
        assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
    });
});

// ---------------------------------------------------------------------------
// 4. Missing data
// ---------------------------------------------------------------------------

describe('missing data', () => {
    const cases = {
        'null visit': null,
        'undefined visit': undefined,
        'empty visit (Registered, no intake yet)': emptyVisit(),
        'intake with no stamps': { ...emptyVisit(), intake: { name: 'Test Patient X', complaint: 'cough' } },
        'triage without reasons or flags': { ...emptyVisit(), intake: { name: 'X' }, triage: { route: 'general_medicine' } },
    };

    for (const [label, visit] of Object.entries(cases)) {
        test(`${label}: builds, renders, no empty text or sections`, () => {
            const brief = buildBrief(visit);
            assert.equal(typeof brief.title, 'string');
            assert.ok(brief.title.length > 0);
            for (const s of brief.sections) assert.ok(s.items.length > 0);
            assert.equal(typeof renderText(brief), 'string');
            assert.deepEqual(adfProblems(renderAdf(brief)), []);
        });
    }

    test('missing name/age/sex: title falls back to "Unnamed patient"', () => {
        assert.equal(buildBrief(emptyVisit()).title, 'Unnamed patient');
    });

    test('no triage and no referrals: route is null, rendered as "not set"', () => {
        const brief = buildBrief(emptyVisit());
        assert.equal(brief.route, null);
        assert.ok(renderText(brief).includes('Route: not set'));
    });

    test('missing stamp: source says "unknown" and "time unknown"', () => {
        const brief = buildBrief({ ...emptyVisit(), intake: { complaint: 'cough' } });
        assert.equal(section(brief, 'Presenting complaint').items[0].source,
            'intake · unknown · time unknown');
    });

    test('stamp with name: null (allowed by stamp()) still gives a non-empty who', () => {
        const brief = buildBrief({
            ...emptyVisit(),
            intake: { complaint: 'cough', by: { accountId: 'a', name: null }, at: '2026-12-12T08:05:00.000Z' },
        });
        assert.equal(section(brief, 'Presenting complaint').items[0].source,
            'intake · unknown · 08:05 UTC');
    });

    test('blank finding text and blank notes are dropped, not shown empty', () => {
        const brief = buildBrief({
            ...emptyVisit(),
            intake: { complaint: 'cough', notes: '   ' },
            findings: [{ stop: 'triage', text: '', afterReferral: 0 }],
        });
        assert.equal(section(brief, 'All findings'), undefined);
        assert.equal(section(brief, 'Presenting complaint').items.length, 1);
    });

    test('allergies field missing: section left out (not recorded)', () => {
        const brief = buildBrief({ ...emptyVisit(), intake: { complaint: 'x' } });
        assert.equal(section(brief, 'Allergies'), undefined);
    });

    test('does not change the visit it reads', () => {
        const visit = visitFromSeed(seed('Lakshmi'));
        const before = structuredClone(visit);
        renderAdf(buildBrief(visit));
        renderText(buildBrief(visit));
        assert.deepEqual(visit, before);
    });
});

describe('labels in the brief, ids in the data', () => {
    test('brief text uses labels but brief.route and the visit keep ids', () => {
        const visit = visitFromSeed(seed('Ravi'));
        const brief = buildBrief(visit);
        assert.equal(brief.route, 'emergency');
        assert.ok(visit.triage.redFlags.includes('news2_high_risk'));
        const all = brief.sections.flatMap(s => s.items.map(i => i.text)).join('\n');
        assert.ok(!/news2_high_risk|drug_allergy_|urgent_review|chest_pain_with_low_sbp/.test(all));
    });
});
