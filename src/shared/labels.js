// src/shared/labels.js : how ids are shown to people
//
// Stored data, rules and comparisons always use ids ('urgent_review',
// 'news2_high_risk', ...). Anything a person reads (the panel, the Jira
// comment, the brief Rovo reads) shows label(id) instead ('Urgent review',
// 'NEWS2 high risk (7 or more)').
//
// Every route in ROUTES and every flag a rule can raise has an explicit label
// below (test/labels.test.js checks this). Anything else falls back to the id
// with underscores turned into spaces and the first letter capitalised.
//
// Like everything in src/shared/, no Forge imports here.

const LABELS = Object.freeze({
    // Routes (ROUTES in rules.js)
    emergency: 'Emergency',
    urgent_review: 'Urgent review',
    general_medicine: 'General medicine',
    orthopedics: 'Orthopedics',
    dermatology: 'Dermatology',
    radiology: 'Radiology',
    pharmacy: 'Pharmacy',

    // Red flags (RULES in rules.js; drug_allergy_<drug> is handled below)
    news2_high_risk: 'NEWS2 high risk (7 or more)',
    single_parameter_red: 'Single vital sign scoring 3',
    repeat_vitals_due: 'Repeat vitals due (NEWS2 is 4)',
    stroke_signs_fast_positive: 'Stroke signs (FAST positive)',
    chest_pain_with_low_sbp: 'Chest pain with low blood pressure',
});

// R8 builds one flag per drug, e.g. 'drug_allergy_codeine'.
const DRUG_ALLERGY_PREFIX = 'drug_allergy_';

// 'urgent_review' -> 'Urgent review'
function fallback(id) {
    const words = id.replace(/_/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

// label(id) -> text for people. Non-text or blank ids give 'Unknown', so a
// label is never empty (ADF comments reject empty text).
export function label(id) {
    if (typeof id !== 'string' || id.trim() === '') return 'Unknown';
    if (Object.hasOwn(LABELS, id)) return LABELS[id];
    if (id.startsWith(DRUG_ALLERGY_PREFIX) && id.length > DRUG_ALLERGY_PREFIX.length) {
        return `Drug allergy: ${id.slice(DRUG_ALLERGY_PREFIX.length).replace(/_/g, ' ')}`;
    }
    return fallback(id);
}

// For tests: does this id have its own entry (not the fallback)?
export function hasExplicitLabel(id) {
    return Object.hasOwn(LABELS, id) || (typeof id === 'string' && id.startsWith(DRUG_ALLERGY_PREFIX));
}
