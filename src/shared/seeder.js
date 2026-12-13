// src/shared/seeder.js : "Load demo data"   (SOP 5.12, Demo data tab)
//
// Two parts:
//   buildSeedVisit(seed, user)   pure: one SEED_VISITS entry -> the visit
//                                object to save (or null for 'Registered').
//   seedDemoVisits({...})        the steps that talk to Jira, in SOP order.
//
// seedDemoVisits does NOT import jira.js. The caller passes the Jira
// functions in as `jira` (this is called "dependency injection"). The space
// page passes the real ones; the tests pass fakes that record every call, so
// they can prove e.g. "no Visit type -> nothing was created".
//
// Like everything in src/shared/, no Forge imports here, and nothing here
// logs visit content.

import { SEED_VISITS } from './seedData.js';
import { emptyVisit, logEvent } from './visit.js';
import { TRANSITION } from './workflow.js';
import {
    withIntake, withRetriage, withReferral, withConsultationStarted, withFinding, withClosed,
    needsOverrideReason,
} from './visitActions.js';
import { buildBrief, renderAdf } from './brief.js';

// Used only if a seeded referral is less urgent than the rules suggest while
// there are red flags (withReferral then requires a reason).
const SEED_OVERRIDE_REASON = 'Demo data: route chosen for the demo story';

// ---------------------------------------------------------------------------
// buildSeedVisit(seed, user) -> visit object, or null for a 'Registered' seed
//
// Replays the demo path with the same builders the panel's buttons use, so
// seeded visits look exactly like ones staff made by hand:
//   intake -> findings written at triage -> for each transition in the path,
//   the matching builder -> findings written after each referral -> 'seeded'.
// Each finding is added once the visit has `findingAfterReferral[i]`
// referrals, because withFinding stamps afterReferral = referrals.length.
// ---------------------------------------------------------------------------
export function buildSeedVisit(seed, user) {
    const { demo } = seed;
    if (demo.targetStatus === 'Registered') return null;   // reception fills it live

    let visit = { ...emptyVisit(), synthetic: true };
    const intake = {
        name: seed.name, age: seed.age, sex: seed.sex, complaint: seed.complaint,
        vitals: seed.vitals, allergies: seed.allergies, notes: seed.notes,
    };
    visit = withIntake(visit, intake, user);

    // Add every seed finding meant for "now" (i.e. its number equals the
    // current referral count). `next` walks the findings list in order.
    let next = 0;
    const addFindingsDue = () => {
        while (next < seed.findings.length && demo.findingAfterReferral[next] === visit.referrals.length) {
            visit = withFinding(visit, seed.findings[next], user);
            next += 1;
        }
    };
    addFindingsDue();

    let referralIndex = 0;
    for (const name of demo.path) {
        switch (name) {
            case TRANSITION.SAVE_INTAKE:
                break;                                  // intake already saved above
            case TRANSITION.CONFIRM_REFERRAL:
            case TRANSITION.REFER_ONWARD: {
                const route = demo.referrals[referralIndex];
                referralIndex += 1;
                const reason = needsOverrideReason(visit, route) ? SEED_OVERRIDE_REASON : undefined;
                visit = withReferral(visit, route, user, reason);
                addFindingsDue();
                break;
            }
            case TRANSITION.RETRIAGE:
                visit = withRetriage(visit, user);
                break;
            case TRANSITION.START_CONSULTATION:
                visit = withConsultationStarted(visit, user);
                break;
            case TRANSITION.CLOSE:
                visit = withClosed(visit, user);
                break;
            default:
                throw new Error(`Seed "${seed.name}": unknown transition "${name}" in demo.path`);
        }
    }
    if (next !== seed.findings.length) {
        throw new Error(`Seed "${seed.name}": findingAfterReferral does not match the referrals`);
    }
    // Last history entry is 'seeded', which never looks like a failed
    // transition, so the panel shows the normal screen, not "Retry".
    return logEvent(visit, 'seeded', user);
}

// ---------------------------------------------------------------------------
// seedDemoVisits({ projectKey, user, jira, onProgress, seeds })
//   -> { status: 'alreadyLoaded' }  or  { status: 'done', keys: [...] }
//   Throws on any Jira error; the page shows the error's message.
//
// `jira` must provide: searchVisits, getVisitTypeId, createWorkItem,
// saveVisit, transition, addComment (same signatures as src/frontend/jira.js).
//
// Order matters: everything that can fail WITHOUT side effects (the
// "already loaded" check, finding the Visit type, building all six visits)
// runs before the first createWorkItem. So "no Visit work type" creates
// nothing at all.
// ---------------------------------------------------------------------------
export async function seedDemoVisits({ projectKey, user, jira, onProgress = () => {}, seeds = SEED_VISITS }) {
    const existing = await jira.searchVisits(projectKey, { syntheticOnly: true });
    if (existing.length > 0) return { status: 'alreadyLoaded' };

    const typeId = await jira.getVisitTypeId(projectKey);   // throws if no Visit type

    const visits = seeds.map(seed => buildSeedVisit(seed, user));

    const keys = [];
    // for...of with await: one work item at a time, never in parallel
    // (forEach would not wait, and parallel calls can hit Jira rate limits).
    for (const [i, seed] of seeds.entries()) {
        const visit = visits[i];
        const { key } = await jira.createWorkItem(projectKey, typeId, `${seed.name} - ${seed.complaint}`);
        keys.push(key);
        if (visit) await jira.saveVisit(key, visit);
        for (const name of seed.demo.path) await jira.transition(key, name);
        if (visit?.referrals.length > 0) await jira.addComment(key, renderAdf(buildBrief(visit)));
        onProgress(i + 1, seeds.length);
    }
    return { status: 'done', keys };
}
