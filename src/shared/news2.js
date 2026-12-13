export function rrPoints(rr) {
    if (typeof rr !== 'number' || Number.isNaN(rr)) {  // not a number, or NaN -> can't score
        return null;
    }

    if (rr <= 8) {
        return 3;
    }

    if (rr <= 11) {
        return 1;
    }

    if (rr <= 20) {
        return 0;
    }

    if (rr <= 24) {
        return 2;
    }

    return 3;
};


export function spo2Points(spo2) {
    if (typeof spo2 !== 'number' || Number.isNaN(spo2)) {  // not a number, or NaN -> can't score
        return null;
    }

    if (spo2 <= 91) {
        return 3;
    }

    if (spo2 <= 93) {
        return 2;
    }

    if (spo2 <= 95) {
        return 1;
    }

    if (spo2 > 95) {
        return 0;
    }
};


export function sbpPoints(sbp) {
    if (typeof sbp !== 'number' || Number.isNaN(sbp)) {  // not a number, or NaN -> can't score
        return null;
    }

    if (sbp <= 90) {
        return 3;
    }

    if (sbp <= 100) {
        return 2;
    }

    if (sbp <= 110) {
        return 1;
    }

    if (sbp <= 219) {
        return 0;
    }

    if (sbp > 219) {
        return 3;
    }
};


export function hrPoints(hr) {
    if (typeof hr !== 'number' || Number.isNaN(hr)) {  // not a number, or NaN -> can't score
        return null;
    }

    if (hr <= 40) {
        return 3;
    }

    if (hr <= 50) {
        return 1;
    }

    if (hr <= 90) {
        return 0;
    }

    if (hr <= 110) {
        return 1;
    }

    if (hr <= 130) {
        return 2;
    }

    if (hr > 130) {
        return 3;
    }
};


export function tempPoints(temp) {
    if (typeof temp !== 'number' || Number.isNaN(temp)) {  // not a number, or NaN -> can't score
        return null;
    }

    if (temp <= 35.0) {
        return 3;
    }

    if (temp <= 36.0) {
        return 1;
    }

    if (temp <= 38.0) {
        return 0;
    }

    if (temp <= 39.0) {
        return 1;
    }

    else {
        return 2;
    }
}


export function news2Score(vitals) {
    if (! vitals) {
        return  null;
    }

    const points = [rrPoints(vitals.rr), spo2Points(vitals.spo2), sbpPoints(vitals.sbp), 
                    hrPoints(vitals.hr), tempPoints(vitals.temp)]

    if (points.some(p => p === null)) {
        return null;                      // missing vital → no score
    }

    // Destructure the array back into named values so the caller can see
    // which parameter contributed which points (used in the UI reason text).
    const [rr, spo2, sbp, hr, temp] = points;

    return {
        total: points.reduce((s, p) => s + p, 0),
        hasRed: points.some(p => p === 3),
        parts: { rr, spo2, sbp, hr, temp },
    };
    
}


