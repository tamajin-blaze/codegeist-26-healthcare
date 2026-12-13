// Tests for src/shared/visit.js (SOP section 5.1: the data contract in code).
//
// Run with:   node --test
//
// visit.js is the one place that knows the Jira property name, the shape of an
// empty visit, and how to "stamp" who did something and when. Other modules
// build on it, so these tests pin down that contract:
//   1. Gate: the module imports and exports what the SOP lists.
//   2. emptyVisit / stamp / currentRoute / logEvent behave as the SOP says.
//   3. Edge cases and missing data: empty lists, absent triage, bad input.

import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

import {
    PROPERTY_KEY,
    emptyVisit,
    stamp,
    currentRoute,
    logEvent,
} from '../src/shared/visit.js';

// A fake Forge user. Only accountId and displayName are read by stamp().
const NURSE = { accountId: 'acc-123', displayName: 'Nurse Priya' };

// ---------------------------------------------------------------------------
// 1. Gate: the module loads and exposes the agreed names.
// ---------------------------------------------------------------------------

describe('Gate: exports', () => {
    test('PROPERTY_KEY is "visit"', () => {
        assert.equal(PROPERTY_KEY, 'visit');
    });

    test('all functions are exported', () => {
        for (const fn of [emptyVisit, stamp, currentRoute, logEvent]) {
            assert.equal(typeof fn, 'function');
        }
    });
});

// ---------------------------------------------------------------------------
// 2. emptyVisit
// ---------------------------------------------------------------------------

describe('emptyVisit', () => {
    test('returns the exact shape from the SOP', () => {
        assert.deepEqual(emptyVisit(), {
            schemaVersion: 1,
            synthetic: false,
            intake: null,
            triage: null,
            referrals: [],
            findings: [],
            history: [],
        });
    });

    test('returns a fresh object every call (no shared arrays)', () => {
        // If emptyVisit returned one shared object, pushing into one visit's
        // array would silently change every other "empty" visit too.
        const a = emptyVisit();
        const b = emptyVisit();
        assert.notEqual(a, b);
        assert.notEqual(a.referrals, b.referrals);
        assert.notEqual(a.findings, b.findings);
        assert.notEqual(a.history, b.history);
    });
});

// ---------------------------------------------------------------------------
// 3. stamp
// ---------------------------------------------------------------------------

describe('stamp', () => {
    test('records who (accountId + displayName as name) and when (ISO time)', (t) => {
        // Freeze the clock so the timestamp is predictable. t.mock is
        // undone automatically when this test finishes.
        t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 12, 9, 30) });

        assert.deepEqual(stamp(NURSE), {
            by: { accountId: 'acc-123', name: 'Nurse Priya' },
            at: '2026-12-12T09:30:00.000Z',
        });
    });

    test('ignores extra fields on the user object', () => {
        const result = stamp({ ...NURSE, emailAddress: 'x@example.com' });
        assert.deepEqual(Object.keys(result.by).sort(), ['accountId', 'name']);
    });

    test('takes a new time on each call (not cached)', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: 0 });
        const first = stamp(NURSE).at;
        t.mock.timers.tick(1000);          // move the fake clock 1 second on
        const second = stamp(NURSE).at;
        assert.notEqual(first, second);
    });

    // --- missing data. Writes are strict: an audit entry with no author is
    //     worse than a loud failure, so anything without a usable accountId
    //     throws a TypeError.

    test('missing user throws rather than writing an unattributed stamp', () => {
        assert.throws(() => stamp(undefined), TypeError);
        assert.throws(() => stamp(null), TypeError);
    });

    test('user with no accountId throws', () => {
        assert.throws(() => stamp({}), TypeError);
        assert.throws(() => stamp({ displayName: 'Nurse Priya' }), TypeError);
    });

    test('accountId that is empty or not a string throws', () => {
        for (const accountId of ['', null, undefined, 123, {}]) {
            assert.throws(() => stamp({ accountId, displayName: 'x' }), TypeError);
        }
    });

    test('missing displayName is allowed and stored as null, not undefined', () => {
        // displayName is only a label; Forge context gives accountId but not
        // the name. null (not undefined) keeps the key when saved as JSON.
        const result = stamp({ accountId: 'acc-123' });
        assert.deepEqual(result.by, { accountId: 'acc-123', name: null });
        assert.equal(JSON.parse(JSON.stringify(result)).by.name, null);
    });
});

// ---------------------------------------------------------------------------
// 4. currentRoute: last referral wins, else triage suggestion, else null.
// ---------------------------------------------------------------------------

describe('currentRoute', () => {
    test('brand-new visit has no route: null', () => {
        assert.equal(currentRoute(emptyVisit()), null);
    });

    test('only triage: returns the triage route', () => {
        const visit = { ...emptyVisit(), triage: { route: 'orthopedics' } };
        assert.equal(currentRoute(visit), 'orthopedics');
    });

    test('one referral: beats the triage route', () => {
        const visit = {
            ...emptyVisit(),
            triage: { route: 'general_medicine' },
            referrals: [{ route: 'emergency' }],
        };
        assert.equal(currentRoute(visit), 'emergency');
    });

    test('several referrals: the LAST one wins', () => {
        const visit = {
            ...emptyVisit(),
            triage: { route: 'general_medicine' },
            referrals: [{ route: 'emergency' }, { route: 'radiology' }, { route: 'orthopedics' }],
        };
        assert.equal(currentRoute(visit), 'orthopedics');
    });

    test('referral but no triage: returns the referral route', () => {
        const visit = { ...emptyVisit(), referrals: [{ route: 'dermatology' }] };
        assert.equal(currentRoute(visit), 'dermatology');
    });

    test('does not change the visit it reads', () => {
        const visit = { ...emptyVisit(), referrals: [{ route: 'a' }, { route: 'b' }] };
        const before = structuredClone(visit);   // deep copy for comparison
        currentRoute(visit);
        assert.deepEqual(visit, before);
    });

    // --- missing data: the answer is always null ("no route known"), never
    //     undefined and never a crash. Stored Jira properties can be partial
    //     (e.g. written before a field existed), so reads must be tolerant.

    test('triage object without a route: null, not undefined', () => {
        const visit = { ...emptyVisit(), triage: {} };
        assert.equal(currentRoute(visit), null);
    });

    test('last referral without a route: null, not undefined', () => {
        const visit = { ...emptyVisit(), referrals: [{}] };
        assert.equal(currentRoute(visit), null);
    });

    test('visit with no referrals array falls back to triage', () => {
        assert.equal(currentRoute({ triage: { route: 'emergency' } }), 'emergency');
    });

    test('visit is an empty object: null', () => {
        assert.equal(currentRoute({}), null);
    });

    test('visit is undefined or null: null', () => {
        assert.equal(currentRoute(undefined), null);
        assert.equal(currentRoute(null), null);
    });
});

// ---------------------------------------------------------------------------
// 5. logEvent: returns a NEW visit with one more history entry.
// ---------------------------------------------------------------------------

describe('logEvent', () => {
    test('appends { event, by, at } to history', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 12, 10, 0) });

        const result = logEvent(emptyVisit(), 'triage_completed', NURSE);

        assert.deepEqual(result.history, [{
            event: 'triage_completed',
            by: { accountId: 'acc-123', name: 'Nurse Priya' },
            at: '2026-12-12T10:00:00.000Z',
        }]);
    });

    test('keeps earlier history in order and adds to the end', () => {
        let visit = emptyVisit();
        visit = logEvent(visit, 'intake_saved', NURSE);
        visit = logEvent(visit, 'triage_completed', NURSE);
        visit = logEvent(visit, 'referred', NURSE);

        assert.deepEqual(visit.history.map(h => h.event),
            ['intake_saved', 'triage_completed', 'referred']);
    });

    test('does not mutate the original visit (immutable update)', () => {
        // React-style UIs only notice a change when they get a NEW object, so
        // the input must stay exactly as it was.
        const original = emptyVisit();
        const before = structuredClone(original);

        const result = logEvent(original, 'intake_saved', NURSE);

        assert.notEqual(result, original);                 // new visit object
        assert.notEqual(result.history, original.history); // new history array
        assert.deepEqual(original, before);                // old one untouched
    });

    test('copies every other field across unchanged', () => {
        const visit = {
            ...emptyVisit(),
            synthetic: true,
            triage: { route: 'emergency' },
            referrals: [{ route: 'radiology' }],
        };
        const result = logEvent(visit, 'referred', NURSE);

        // Remove history from both and compare the rest.
        const { history: _a, ...restBefore } = visit;
        const { history: _b, ...restAfter } = result;
        assert.deepEqual(restAfter, restBefore);
    });

    test('missing user throws (no unattributed history entries)', () => {
        assert.throws(() => logEvent(emptyVisit(), 'x', undefined), TypeError);
        assert.throws(() => logEvent(emptyVisit(), 'x', {}), TypeError);
    });

    test('missing visit throws rather than inventing one', () => {
        // Writing history onto nothing would silently lose the rest of the
        // record when saved, so a crash is the safer outcome here.
        assert.throws(() => logEvent(undefined, 'x', NURSE), TypeError);
    });
});
