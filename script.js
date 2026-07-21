"use strict";

/* ============================================================================
   W2XDX — a television standard that never shipped.
   The picture is not scanned in lines. It is threaded along a space-filling
   curve chosen by the standard: a burrowing random walk, a Hilbert ribbon, a
   snake, a Z-order fracture, an inward spiral — or, for reference, the raster
   the rest of the world settled on. The channel underneath is Ducting's
   atmosphere verbatim: the same multipath, gain, and sync recovery. Only the
   convention for laying a 1-D signal into 2-D space has changed, and that
   convention decides whether an echo arrives as a ghost, a blur, or as snow.
   ========================================================================== */

/* ---- fixed constants (levels, not geometry) ------------------------------ */
const LEVELS = Object.freeze({
    syncLevel: -0.4,
    blankLevel: 0,
    blackLevel: 0.08,
    whiteLevel: 1,
    sampleMicroseconds: 63.556 / 192
});

// The scan path IS the standard: transmitter and receiver share this seed the
// way they'd share a line count. It is not derived from picture content.
const STATION_SEED = 0x57325844; // "W2XD"
const PATTERN_RES = 320;         // offscreen resolution the test card is drawn at
const BROAD_START = 10;          // where the broad vertical-sync pulse begins within a line

/* ---- signal geometry (rebuilt whenever thread / order changes) ----------- */
const GEO = {
    order: 6,
    n: 64,
    sync: 8,
    activeStart: 16,
    backPorch: 8,
    activeLineStart: 4,
    samplesPerLine: 0,
    linesPerFrame: 0,
    frameLength: 0,
    curveSamples: 0
};

let sentSignal, channelRaw, receivedSignal, sourceLuma, decodedLuma;

function rebuildGeometry(order) {
    const n = 1 << order;
    GEO.order = order;
    GEO.n = n;
    GEO.samplesPerLine = GEO.activeStart + n + GEO.backPorch;
    GEO.linesPerFrame = GEO.activeLineStart + n;
    GEO.frameLength = GEO.samplesPerLine * GEO.linesPerFrame;
    GEO.curveSamples = n * n;

    sentSignal = new Float32Array(GEO.frameLength);
    channelRaw = new Float32Array(GEO.frameLength);
    receivedSignal = new Float32Array(GEO.frameLength);
    sourceLuma = new Float32Array(n * n);
    decodedLuma = new Float32Array(n * n);
}

/* ---- DOM ----------------------------------------------------------------- */
const els = {
    sourceCanvas: document.getElementById("source-canvas"),
    receivedCanvas: document.getElementById("received-canvas"),
    environmentCanvas: document.getElementById("environment-canvas"),
    waveformCanvas: document.getElementById("waveform-canvas"),
    sourcePattern: document.getElementById("source-pattern"),
    sourceFile: document.getElementById("source-file"),
    sourceNote: document.getElementById("source-note"),
    morphology: document.getElementById("morphology"),
    thread: document.getElementById("thread"),
    threadValue: document.getElementById("thread-value"),
    girth: document.getElementById("girth"),
    girthValue: document.getElementById("girth-value"),
    relax: document.getElementById("relax"),
    relaxValue: document.getElementById("relax-value"),
    recovery: document.getElementById("recovery"),
    recoveryValue: document.getElementById("recovery-value"),
    themeToggle: document.getElementById("theme-toggle"),
    runToggle: document.getElementById("run-toggle"),
    lockLamp: document.getElementById("lock-lamp"),
    lockLabel: document.getElementById("lock-label"),
    pictureStatus: document.getElementById("picture-status"),
    pathReadout: document.getElementById("path-readout"),
    standardReadout: document.getElementById("standard-readout"),
    metricHsync: document.getElementById("metric-hsync"),
    metricVsync: document.getElementById("metric-vsync"),
    metricAgc: document.getElementById("metric-agc"),
    metricGhost: document.getElementById("metric-ghost"),
    metricSnr: document.getElementById("metric-snr")
};

const controlSpecs = {
    distance: { id: "distance", output: "distance-value", format: v => `${Math.round(v)} km` },
    inversion: { id: "inversion", output: "inversion-value", format: v => v.toFixed(2) },
    ductHeight: { id: "duct-height", output: "duct-height-value", format: v => `${Math.round(v)} m` },
    seaReflection: { id: "sea-reflection", output: "sea-reflection-value", format: v => v.toFixed(2) },
    weather: { id: "weather", output: "weather-value", format: v => v.toFixed(2) },
    drift: { id: "drift", output: "drift-value", format: v => v.toFixed(2) },
    agc: { id: "agc", output: "agc-value", format: v => v.toFixed(2) },
    syncGrip: { id: "sync-grip", output: "sync-grip-value", format: v => v.toFixed(2) }
};

const controls = {};
const outputs = {};
for (const [key, spec] of Object.entries(controlSpecs)) {
    controls[key] = document.getElementById(spec.id);
    outputs[key] = document.getElementById(spec.output);
}

const presets = {
    clear: { distance: 58, inversion: 0.18, ductHeight: 820, seaReflection: 0.22, weather: 0.04, drift: 0.12, agc: 0.62, syncGrip: 0.86 },
    marine: { distance: 176, inversion: 1.18, ductHeight: 430, seaReflection: 0.44, weather: 0.11, drift: 0.38, agc: 0.78, syncGrip: 0.66 },
    fading: { distance: 244, inversion: 0.82, ductHeight: 760, seaReflection: 0.86, weather: 0.46, drift: 0.78, agc: 0.94, syncGrip: 0.44 },
    shadow: { distance: 304, inversion: 0.28, ductHeight: 1380, seaReflection: 0.18, weather: 0.73, drift: 0.91, agc: 1, syncGrip: 0.24 }
};

const state = {
    running: true,
    media: null,
    mediaUrl: null,
    agcGain: 1,
    curveRoll: 0,
    noiseSeed: 0x71d3a5c9,
    lastFrameTime: 0,
    frameNumber: 0,
    latestPaths: [],
    latestMetrics: null,
    girth: 0.9,
    relax: 0,
    recovery: 0.6
};

/* ---- helpers ------------------------------------------------------------- */
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function wrapIndex(i, length) { let w = i % length; if (w < 0) w += length; return w; }

function randomSigned() {
    state.noiseSeed = (Math.imul(state.noiseSeed, 1664525) + 1013904223) >>> 0;
    return state.noiseSeed / 0xffffffff * 2 - 1;
}
function sampleCircular(buffer, position) {
    const lower = Math.floor(position);
    const fraction = position - lower;
    const a = buffer[wrapIndex(lower, buffer.length)];
    const b = buffer[wrapIndex(lower + 1, buffer.length)];
    return lerp(a, b, fraction);
}
function averageCircular(buffer, start, count) {
    let sum = 0;
    for (let i = 0; i < count; i += 1) sum += buffer[wrapIndex(start + i, buffer.length)];
    return sum / count;
}

/* ============================================================================
   SCAN PATHS — vendored from sgueltch/goopCodecs/vermis (see DEPENDENCIES.md).
   Each generator fills a flat pixel-index array c[] and a normalized-coordinate
   array xy[]. d is arc-length position along the standard's scan.
   ========================================================================== */
let CURVE = null, CURVE_XY = null;
let CURVE_ORDER = -1, CURVE_TYPE = "";

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

/* Self-avoiding random walk that teleports out of blind alleys. Locality
   collapses, so a delayed copy scatters as snow.
   diagonal=false → System W (4-neighbour, orthogonal "WASD" burrow)
   diagonal=true  → System V (8-neighbour, vermicular burrow that moves freely) */
function generateBurrowPath(order, seed, diagonal) {
    const n = 1 << order, N = n * n;
    const c = new Int32Array(N), xy = new Float32Array(N * 2);
    const visited = new Uint8Array(N);
    const rand = mulberry32(seed ^ 0xbaadface);

    let x = Math.floor(rand() * n), y = Math.floor(rand() * n);
    let idx = y * n + x;
    c[0] = idx; visited[idx] = 1;
    xy[0] = (x + 0.5) / n; xy[1] = (y + 0.5) / n;

    for (let d = 1; d < N; d++) {
        const neighbors = [];
        const up = y > 0, dn = y < n - 1, lf = x > 0, rt = x < n - 1;
        if (lf && !visited[idx - 1]) neighbors.push({ x: x - 1, y, idx: idx - 1 });
        if (rt && !visited[idx + 1]) neighbors.push({ x: x + 1, y, idx: idx + 1 });
        if (up && !visited[idx - n]) neighbors.push({ x, y: y - 1, idx: idx - n });
        if (dn && !visited[idx + n]) neighbors.push({ x, y: y + 1, idx: idx + n });
        if (diagonal) {
            if (up && lf && !visited[idx - n - 1]) neighbors.push({ x: x - 1, y: y - 1, idx: idx - n - 1 });
            if (up && rt && !visited[idx - n + 1]) neighbors.push({ x: x + 1, y: y - 1, idx: idx - n + 1 });
            if (dn && lf && !visited[idx + n - 1]) neighbors.push({ x: x - 1, y: y + 1, idx: idx + n - 1 });
            if (dn && rt && !visited[idx + n + 1]) neighbors.push({ x: x + 1, y: y + 1, idx: idx + n + 1 });
        }

        if (neighbors.length > 0) {
            const next = neighbors[Math.floor(rand() * neighbors.length)];
            x = next.x; y = next.y; idx = next.idx;
        } else {
            let target = Math.floor(rand() * N), loops = 0;
            while (visited[target] && loops < N) { target = (target + 1) % N; loops++; }
            idx = target; x = idx % n; y = Math.floor(idx / n);
        }
        c[d] = idx; visited[idx] = 1;
        xy[d * 2] = (x + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n;
    }
    return { c, xy };
}

function ensureCurve(order, type) {
    if (order === CURVE_ORDER && type === CURVE_TYPE) return;
    const n = 1 << order, N = n * n;

    if (type === "teleporter" || type === "vermicular") {
        const path = generateBurrowPath(order, STATION_SEED, type === "vermicular");
        CURVE = path.c; CURVE_XY = path.xy;
    } else {
        const c = new Int32Array(N), xy = new Float32Array(N * 2);
        if (type === "morton") {
            for (let d = 0; d < N; d++) {
                let x = 0, y = 0;
                for (let bit = 0; bit < order; bit++) {
                    x |= ((d >> (bit * 2)) & 1) << bit;
                    y |= ((d >> (bit * 2 + 1)) & 1) << bit;
                }
                c[d] = y * n + x; xy[d * 2] = (x + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n;
            }
        } else if (type === "boustrophedon") {
            let d = 0;
            for (let y = 0; y < n; y++) {
                const reverse = (y % 2 === 1);
                for (let x = 0; x < n; x++) {
                    const ax = reverse ? (n - 1 - x) : x;
                    c[d] = y * n + ax; xy[d * 2] = (ax + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n; d++;
                }
            }
        } else if (type === "spiral") {
            let left = 0, right = n - 1, top = 0, bottom = n - 1, d = 0;
            while (left <= right && top <= bottom) {
                for (let x = left; x <= right; x++) { c[d] = top * n + x; xy[d * 2] = (x + 0.5) / n; xy[d * 2 + 1] = (top + 0.5) / n; d++; }
                top++;
                for (let y = top; y <= bottom; y++) { c[d] = y * n + right; xy[d * 2] = (right + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n; d++; }
                right--;
                if (top <= bottom) { for (let x = right; x >= left; x--) { c[d] = bottom * n + x; xy[d * 2] = (x + 0.5) / n; xy[d * 2 + 1] = (bottom + 0.5) / n; d++; } bottom--; }
                if (left <= right) { for (let y = bottom; y >= top; y--) { c[d] = y * n + left; xy[d * 2] = (left + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n; d++; } left++; }
            }
        } else if (type === "raster") {
            for (let d = 0; d < N; d++) {
                const x = d % n, y = Math.floor(d / n);
                c[d] = y * n + x; xy[d * 2] = (x + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n;
            }
        } else { // hilbert
            for (let d = 0; d < N; d++) {
                let rx, ry, t = d, x = 0, y = 0;
                for (let s = 1; s < n; s <<= 1) {
                    rx = 1 & (t >> 1); ry = 1 & (t ^ rx);
                    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } const tmp = x; x = y; y = tmp; }
                    x += s * rx; y += s * ry; t >>= 2;
                }
                c[d] = y * n + x; xy[d * 2] = (x + 0.5) / n; xy[d * 2 + 1] = (y + 0.5) / n;
            }
        }
        CURVE = c; CURVE_XY = xy;
    }
    CURVE_ORDER = order; CURVE_TYPE = type;
}

const STANDARD_LABEL = {
    teleporter: "System W · orthogonal burrow",
    vermicular: "System V · vermicular burrow",
    hilbert: "System H · Hilbert ribbon",
    morton: "System Z · Morton fracture",
    boustrophedon: "System B · boustrophedon",
    spiral: "System O · concentric spiral",
    raster: "System M · reference raster"
};

/* ============================================================================
   SOURCE — a square test card drawn at PATTERN_RES, then sampled to n×n.
   ========================================================================== */
const patternCanvas = document.createElement("canvas");
patternCanvas.width = PATTERN_RES; patternCanvas.height = PATTERN_RES;
const patternCtx = patternCanvas.getContext("2d", { willReadFrequently: true });

const sourceCtx = els.sourceCanvas.getContext("2d", { willReadFrequently: true });
const receivedCtx = els.receivedCanvas.getContext("2d");

function drawCover(ctx, media, size) {
    const sw = media.videoWidth || media.naturalWidth || size;
    const sh = media.videoHeight || media.naturalHeight || size;
    const scale = Math.max(size / sw, size / sh);
    const dw = sw * scale, dh = sh * scale;
    ctx.drawImage(media, (size - dw) / 2, (size - dh) / 2, dw, dh);
}

function drawMonoscope(time) {
    const S = PATTERN_RES, c = patternCtx, m = S / 2;
    c.fillStyle = "rgb(20,20,20)"; c.fillRect(0, 0, S, S);

    const steps = [235, 198, 162, 128, 96, 66, 38];
    const bw = S / steps.length;
    steps.forEach((v, i) => { c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(i * bw, 0, Math.ceil(bw), S * 0.16); });

    c.strokeStyle = "rgb(210,210,210)"; c.lineWidth = S * 0.006;
    for (const r of [0.42, 0.28, 0.14]) { c.beginPath(); c.arc(m, m, S * r, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(m, S * 0.06); c.lineTo(m, S * 0.94); c.moveTo(S * 0.06, m); c.lineTo(S * 0.94, m); c.stroke();

    c.fillStyle = "rgb(228,228,228)";
    c.font = `bold ${Math.round(S * 0.09)}px monospace`;
    c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText("W2XDX", m, m - S * 0.16);
    c.font = `${Math.round(S * 0.036)}px monospace`;
    c.fillText("EXPERIMENTAL", m, m + S * 0.17);

    const sweep = ((time * 0.35) % 1) * S;
    c.fillStyle = "rgba(255,255,255,0.8)";
    c.fillRect(sweep, S * 0.9, S * 0.012, S * 0.08);
    c.textAlign = "left"; c.textBaseline = "alphabetic";
}

function drawDuctScene(time) {
    const S = PATTERN_RES, c = patternCtx, horizon = S * 0.6;
    const sky = c.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "rgb(206,206,206)"); sky.addColorStop(1, "rgb(88,88,88)");
    c.fillStyle = sky; c.fillRect(0, 0, S, horizon);
    const sea = c.createLinearGradient(0, horizon, 0, S);
    sea.addColorStop(0, "rgb(104,104,104)"); sea.addColorStop(1, "rgb(18,18,18)");
    c.fillStyle = sea; c.fillRect(0, horizon, S, S - horizon);

    c.fillStyle = "rgba(230,230,230,0.28)";
    c.fillRect(0, S * 0.34, S, S * 0.05);

    c.fillStyle = "rgb(24,24,24)";
    c.fillRect(S * 0.78, horizon - S * 0.16, S * 0.012, S * 0.16);
    c.fillStyle = Math.sin(time * 4) > 0.4 ? "rgb(255,255,255)" : "rgb(120,120,120)";
    c.fillRect(S * 0.772, horizon - S * 0.18, S * 0.028, S * 0.02);

    c.strokeStyle = "rgba(220,220,220,0.45)"; c.lineWidth = S * 0.004;
    for (let y = horizon + S * 0.03; y < S; y += S * 0.06) {
        c.beginPath();
        for (let x = 0; x <= S; x += S * 0.02) {
            const w = Math.sin(x * 0.05 + y * 0.09 + time * 2.1) * S * 0.006;
            if (x === 0) c.moveTo(x, y + w); else c.lineTo(x, y + w);
        }
        c.stroke();
    }
}

function drawWedge(time) {
    const S = PATTERN_RES, c = patternCtx;
    c.fillStyle = "rgb(16,16,16)"; c.fillRect(0, 0, S, S);
    for (let x = S * 0.04; x < S * 0.96; x += 2) {
        const t = (x - S * 0.04) / (S * 0.92);
        const period = 4 + t * 26;
        const v = (Math.floor(x / period) % 2) ? 226 : 26;
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.fillRect(x, S * 0.28, 2, S * 0.44);
    }
    c.fillStyle = "rgb(224,224,224)";
    c.font = `bold ${Math.round(S * 0.06)}px monospace`;
    c.fillText("THE MIDDLE LEAVES A TRACE", S * 0.05, S * 0.14);
    const marker = S * 0.04 + ((Math.sin(time * 1.2) * 0.5 + 0.5)) * S * 0.9;
    c.fillStyle = "rgb(170,170,170)";
    c.fillRect(marker, S * 0.78, S * 0.01, S * 0.1);
}

function renderSource(time) {
    const mediaReady = state.media && (
        (state.media.tagName === "VIDEO" && state.media.readyState >= 2) ||
        (state.media.tagName === "IMG" && state.media.complete)
    );

    patternCtx.save();
    patternCtx.clearRect(0, 0, PATTERN_RES, PATTERN_RES);
    if (mediaReady) drawCover(patternCtx, state.media, PATTERN_RES);
    else if (els.sourcePattern.value === "coast") drawDuctScene(time);
    else if (els.sourcePattern.value === "wedge") drawWedge(time);
    else drawMonoscope(time);
    patternCtx.restore();

    const n = GEO.n;
    if (els.sourceCanvas.width !== n || els.sourceCanvas.height !== n) {
        els.sourceCanvas.width = n; els.sourceCanvas.height = n;
    }
    sourceCtx.imageSmoothingEnabled = true;
    sourceCtx.drawImage(patternCanvas, 0, 0, n, n);
    const image = sourceCtx.getImageData(0, 0, n, n);
    for (let pixel = 0, i = 0; pixel < n * n; pixel += 1, i += 4) {
        const luma = clamp((image.data[i] * 0.2126 + image.data[i + 1] * 0.7152 + image.data[i + 2] * 0.0722) / 255, 0, 1);
        sourceLuma[pixel] = luma;
        const g = Math.round(luma * 255);
        image.data[i] = g; image.data[i + 1] = g; image.data[i + 2] = g; image.data[i + 3] = 255;
    }
    sourceCtx.putImageData(image, 0, 0);
}

/* ============================================================================
   ENCODE — lay the picture into the signal ALONG THE CURVE.
   signal[line, i] holds the luma of curve sample d = line*n + i.
   ========================================================================== */
function encodeFrame() {
    sentSignal.fill(LEVELS.blankLevel);
    const n = GEO.n, spl = GEO.samplesPerLine;

    for (let line = 0; line < GEO.linesPerFrame; line += 1) {
        const lineStart = line * spl;
        for (let s = 0; s < GEO.sync; s += 1) sentSignal[lineStart + s] = LEVELS.syncLevel;

        // one broad vertical-sync pulse marks the frame origin (line 0 only, so the
        // receiver can never mistake a second broad line for the start)
        if (line === 0) {
            for (let s = BROAD_START; s < spl - 8; s += 1) sentSignal[lineStart + s] = LEVELS.syncLevel;
        }

        const imageLine = line - GEO.activeLineStart;
        if (imageLine < 0 || imageLine >= n) continue;

        const d0 = imageLine * n;
        for (let i = 0; i < n; i += 1) {
            const luma = sourceLuma[CURVE[d0 + i]];
            sentSignal[lineStart + GEO.activeStart + i] = LEVELS.blackLevel + luma * (LEVELS.whiteLevel - LEVELS.blackLevel);
        }
    }
}

/* ============================================================================
   CHANNEL — Ducting's atmosphere, verbatim. Geometry-agnostic: it operates on
   the 1-D signal and knows nothing about the curve.
   ========================================================================== */
function computePaths(params, time) {
    const range = params.distance / 320;
    const driftPhase = time * (0.14 + params.drift * 1.3);
    const inversionSupport = clamp(params.inversion / 1.2, 0, 1.25);
    const beyondHorizon = clamp((params.distance - 90) / 230, 0, 1);
    const unsupportedShadow = beyondHorizon * (1 - clamp(inversionSupport, 0, 1));
    const fade = 0.76 + 0.24 * Math.sin(driftPhase * 0.73 + 0.8);

    const directGain = clamp((1 - range * 0.62) * (1 - unsupportedShadow * 0.9), 0.035, 1);
    const seaDelay = 3.5 + params.distance / 46 + params.seaReflection * 5.5 + Math.sin(driftPhase) * params.drift * 1.1;
    const seaGain = -params.seaReflection * (0.18 + range * 0.34) * (0.78 + 0.22 * Math.sin(driftPhase * 0.91 + 2));
    const ductDelay = 9 + params.distance / 42 + params.ductHeight / 240 + Math.sin(driftPhase * 0.64 + 1.4) * params.drift * 3.4;
    const ductGain = inversionSupport * (0.18 + beyondHorizon * 0.72) * fade;
    const scatterDelay = 22 + params.distance / 7.2 + Math.sin(driftPhase * 1.21) * params.drift * 5;
    const scatterGain = params.weather * (0.09 + range * 0.21) * (0.7 + 0.3 * Math.sin(driftPhase * 1.37 + 4.2));

    const paths = [
        { name: "direct", kind: "direct", delay: 0, gain: directGain, bandwidth: 0.96 },
        { name: "sea", kind: "sea", delay: seaDelay, gain: seaGain, bandwidth: 0.55 - params.seaReflection * 0.16 },
        { name: "duct", kind: "duct", delay: ductDelay, gain: ductGain, bandwidth: clamp(0.46 + params.inversion * 0.2, 0.35, 0.82) }
    ];
    if (params.weather > 0.015) {
        paths.push({ name: "scatter A", kind: "scatter", delay: scatterDelay, gain: scatterGain, bandwidth: 0.19 });
        paths.push({ name: "scatter B", kind: "scatter", delay: scatterDelay + 7 + params.weather * 17, gain: -scatterGain * 0.42, bandwidth: 0.11 });
    }
    return paths.filter(p => Math.abs(p.gain) > 0.008);
}

function applyChannel(paths, params, time) {
    const frameLength = GEO.frameLength;
    channelRaw.fill(0);
    let signalPower = 0;

    for (const path of paths) {
        const alpha = clamp(path.bandwidth, 0.05, 1);
        let filtered = sampleCircular(sentSignal, frameLength - 1 - path.delay);
        for (let i = 0; i < frameLength; i += 1) {
            const sample = sampleCircular(sentSignal, i - path.delay);
            filtered += alpha * (sample - filtered);
            const contribution = filtered * path.gain;
            channelRaw[i] += contribution;
            signalPower += contribution * contribution;
        }
    }

    const distanceNoise = params.distance / 320 * 0.012;
    const noiseAmplitude = 0.004 + params.weather * 0.115 + distanceNoise;
    const slowFade = 0.88 + 0.12 * Math.sin(time * (0.35 + params.drift * 2.1));
    let noisePower = 0;

    for (let i = 0; i < frameLength; i += 1) {
        const weatherBand = randomSigned() * 0.72 + Math.sin(i * 0.019 + time * 8.7) * 0.28;
        const noise = weatherBand * noiseAmplitude;
        channelRaw[i] = channelRaw[i] * slowFade + noise;
        noisePower += noise * noise;
    }

    let low = Infinity, high = -Infinity;
    for (let i = 0; i < frameLength; i += 7) { low = Math.min(low, channelRaw[i]); high = Math.max(high, channelRaw[i]); }
    const dynamicRange = Math.max(0.03, high - low);
    const targetGain = clamp(1.36 / dynamicRange, 0.35, 5.2);
    const agcTarget = lerp(1, targetGain, params.agc);
    state.agcGain += (agcTarget - state.agcGain) * (0.045 + params.agc * 0.16);

    for (let i = 0; i < frameLength; i += 1) receivedSignal[i] = channelRaw[i] * state.agcGain;

    const snr = 10 * Math.log10(Math.max(1e-8, signalPower) / Math.max(1e-8, noisePower));
    return { noiseAmplitude, snr };
}

/* ============================================================================
   RECEIVER — sync recovery (Ducting's, adapted to the new line count) then
   read active samples back into curve-index order.
   ========================================================================== */
function locateVerticalSync() {
    const N = GEO.frameLength;

    // adaptive threshold: halfway between the deepest sync and the blank level (~0)
    let low = Infinity;
    for (let i = 0; i < N; i += 3) if (receivedSignal[i] < low) low = receivedSignal[i];
    const threshold = low * 0.45;

    // the broad vertical pulse is the longest contiguous run below threshold;
    // its leading edge is the frame origin (per-line syncs are far shorter)
    let bestStart = 0, bestLen = 0, curStart = -1, curLen = 0;
    for (let k = 0; k < N; k += 1) {
        if (receivedSignal[k] < threshold) {
            if (curStart < 0) { curStart = k; curLen = 1; } else curLen += 1;
        } else {
            if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
            curStart = -1; curLen = 0;
        }
    }
    if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }

    const expectedLen = GEO.samplesPerLine - 8 - BROAD_START;
    const pulseAverage = averageCircular(receivedSignal, bestStart, Math.min(bestLen, 20));
    // sample the porch AFTER the pulse — before it lands inside line 0's leading
    // line-sync (also at sync level), which collapsed the contrast to ~zero.
    const porch = averageCircular(receivedSignal, bestStart + bestLen + 2, 4);
    const contrast = porch - pulseAverage;
    const lengthConfidence = clamp(bestLen / Math.max(1, expectedLen), 0, 1);
    const confidence = clamp(contrast / 0.42, 0, 1) * lengthConfidence;

    // bestStart sits at the broad pulse's leading edge; the frame origin is BROAD_START before it.
    return { position: wrapIndex(bestStart - BROAD_START, N), confidence };
}

function locateHorizontalSync(expectedStart, params) {
    const radius = Math.round(5 + (1 - params.syncGrip) * 20);
    let bestStart = expectedStart, bestScore = Infinity;
    for (let delta = -radius; delta <= radius; delta += 1) {
        const candidate = expectedStart + delta;
        const pulse = averageCircular(receivedSignal, candidate, GEO.sync);
        const holdPenalty = Math.abs(delta) * params.syncGrip * 0.012;
        const score = pulse + holdPenalty;
        if (score < bestScore) { bestScore = score; bestStart = candidate; }
    }
    const syncAverage = averageCircular(receivedSignal, bestStart, GEO.sync);
    const porchAverage = averageCircular(receivedSignal, bestStart + GEO.sync + 3, 5);
    const confidence = clamp((porchAverage - syncAverage) / 0.4, 0, 1);
    return { start: bestStart, confidence, syncAverage, porchAverage };
}

function decodeFrame(params) {
    const n = GEO.n;
    const vertical = locateVerticalSync();

    // sync recovery: when the pulse is found again, how far the accumulated
    // curve-phase drift snaps back. recovery 0 = no mercy (the burrow never
    // reconstitutes); recovery 1 = re-locks fast (all standards reform).
    if (vertical.confidence > 0.42) state.curveRoll *= lerp(1, 0.72, state.recovery);
    else state.curveRoll += (0.9 + params.weather * 3) * (1.08 - params.syncGrip);

    let horizontalConfidence = 0, lastLineStart = 0;

    for (let line = 0; line < n; line += 1) {
        const lineIndex = GEO.activeLineStart + line;
        const expected = vertical.position + lineIndex * GEO.samplesPerLine;
        const sync = locateHorizontalSync(expected, params);
        horizontalConfidence += sync.confidence;
        lastLineStart = sync.start;

        const syncSpan = Math.max(0.14, (sync.porchAverage - sync.syncAverage) / 0.4);
        const d0 = line * n;
        for (let i = 0; i < n; i += 1) {
            const composite = sampleCircular(receivedSignal, sync.start + GEO.activeStart + i);
            const normalized = (composite - sync.porchAverage) / syncSpan;
            let luma = (normalized - LEVELS.blackLevel) / (LEVELS.whiteLevel - LEVELS.blackLevel);
            if (sync.confidence < 0.22) luma += randomSigned() * (0.22 - sync.confidence) * 1.3;
            decodedLuma[d0 + i] = clamp(luma, 0, 1);
        }
    }

    return {
        hsync: horizontalConfidence / n,
        vsync: vertical.confidence,
        lineStart: lastLineStart,
        verticalPosition: vertical.position
    };
}

/* ============================================================================
   BEAM RENDER — paint the decoded stream along the curve. Coarse thread shows
   the scan as a visible worm; fine thread resolves the picture. Big jumps in
   the curve (teleports) break the stroke, exactly as in vermis.
   ========================================================================== */
function cssColor(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/* Vermis's path smoother: rounds the stair-stepped grid path into a curvy,
   organic burrow (with a wobble term), skipping teleport jumps so it never
   bridges a hard cross-image leap. Render-only — the sampling grid is untouched. */
function relaxPath(P, n, relax, base) {
    if (relax <= 0) return;
    const amp = relax * 0.01 * base * 0.32;
    if (amp > 0.02) {
        for (let i = 1; i < n - 1; i++) {
            const w1 = Math.sin(i * 0.73 + 1.3) + 0.5 * Math.sin(i * 1.9 + 4.1);
            const w2 = Math.sin(i * 0.61 + 2.7) + 0.5 * Math.sin(i * 2.27 + 0.6);
            P[i * 2] += w1 * amp * 0.5; P[i * 2 + 1] += w2 * amp * 0.5;
        }
    }
    const passes = Math.round(relax / 22), k = 0.55;
    for (let p = 0; p < passes; p++) {
        let px = P[0], py = P[1];
        for (let i = 1; i < n - 1; i++) {
            const cx = P[i * 2], cy = P[i * 2 + 1], nx = P[(i + 1) * 2], ny = P[(i + 1) * 2 + 1];
            if (Math.abs(cx - px) > base * 2 || Math.abs(cy - py) > base * 2 || Math.abs(nx - cx) > base * 2 || Math.abs(ny - cy) > base * 2) {
                px = cx; py = cy; continue;
            }
            const tx = cx + k * ((px + nx) * 0.5 - cx), ty = cy + k * ((py + ny) * 0.5 - cy);
            px = cx; py = cy; P[i * 2] = tx; P[i * 2 + 1] = ty;
        }
    }
}

// relaxed render positions depend only on curve + order + relax + size, so cache them
let RELAX_XY = null, RELAX_KEY = "";
function ensureRelaxedPositions(size) {
    const key = `${CURVE_TYPE}|${CURVE_ORDER}|${state.relax}|${size}`;
    if (key === RELAX_KEY && RELAX_XY && RELAX_XY.length === GEO.curveSamples * 2) return RELAX_XY;
    const M = GEO.curveSamples;
    const P = new Float32Array(M * 2);
    for (let d = 0; d < M; d++) { P[d * 2] = CURVE_XY[d * 2] * size; P[d * 2 + 1] = CURVE_XY[d * 2 + 1] * size; }
    relaxPath(P, M, state.relax, size / GEO.n);
    RELAX_XY = P; RELAX_KEY = key;
    return P;
}

function renderBeam() {
    const canvas = els.receivedCanvas;
    const size = 512;
    if (canvas.width !== size || canvas.height !== size) { canvas.width = size; canvas.height = size; }
    const ctx = receivedCtx;
    const n = GEO.n, M = GEO.curveSamples;
    const spacing = size / n;
    const teleportThresh = spacing * 2.5;
    const rollOffset = ((Math.round(state.curveRoll) % M) + M) % M;
    const P = ensureRelaxedPositions(size);

    ctx.fillStyle = cssColor("--screen") || "#07100b";
    ctx.fillRect(0, 0, size, size);

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(0.6, spacing * state.girth);

    const shade = d => {
        const v = decodedLuma[wrapIndex(d + rollOffset, M)];
        const g = Math.round(Math.pow(v, 0.92) * 255);
        return `rgb(${Math.round(g * 0.72)},${Math.min(255, Math.round(g * 1.02))},${Math.round(g * 0.82)})`;
    };
    const px = d => P[d * 2];
    const py = d => P[d * 2 + 1];

    let i = 0;
    const thr = 8;
    while (i < M) {
        ctx.beginPath();
        const s = i > 0 ? i - 1 : i;
        ctx.moveTo(px(s), py(s));
        const jump0 = Math.abs(px(i) - px(s)) > teleportThresh || Math.abs(py(i) - py(s)) > teleportThresh;
        if (jump0) ctx.moveTo(px(i), py(i)); else ctx.lineTo(px(i), py(i));

        const base = decodedLuma[wrapIndex(i + rollOffset, M)] * 255;
        let j = i + 1;
        while (j < M) {
            const here = decodedLuma[wrapIndex(j + rollOffset, M)] * 255;
            if (Math.abs(here - base) > thr) break;
            if (Math.abs(px(j) - px(j - 1)) > teleportThresh || Math.abs(py(j) - py(j - 1)) > teleportThresh) break;
            ctx.lineTo(px(j), py(j));
            j++;
        }
        ctx.strokeStyle = shade(i);
        ctx.stroke();
        i = (j === i) ? i + 1 : j;
    }
}

/* ============================================================================
   ATMOSPHERE + WAVEFORM PANELS — Ducting's, lightly adapted.
   ========================================================================== */
function prepareDisplayCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: rect.width, height: rect.height };
}

function drawAntenna(ctx, x, groundY, facing) {
    ctx.save();
    ctx.strokeStyle = cssColor("--mist");
    ctx.fillStyle = cssColor("--deep");
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, groundY); ctx.lineTo(x, groundY - 40); ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + facing * 5, groundY - 37, 8, facing > 0 ? Math.PI * 0.58 : Math.PI * 1.42, facing > 0 ? Math.PI * 1.42 : Math.PI * 0.58);
    ctx.stroke();
    ctx.fillRect(x - 5, groundY - 3, 10, 3);
    ctx.restore();
}

function strokePath(ctx, path, alpha, draw) {
    const color = path.kind === "direct" ? cssColor("--aqua")
        : path.kind === "sea" ? cssColor("--violet")
            : path.kind === "duct" ? cssColor("--amber")
                : cssColor("--coral");
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0.13, 0.95);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1 + Math.min(3.5, Math.abs(path.gain) * 3.6);
    if (path.kind === "scatter") ctx.setLineDash([2, 6]);
    ctx.beginPath();
    draw(ctx);
    ctx.stroke();
    ctx.restore();
}

function drawEnvironment(paths, params, time) {
    const { ctx, width: w, height: h } = prepareDisplayCanvas(els.environmentCanvas);
    const seaY = h * 0.79;
    const txX = 58, rxX = w - 62;
    const txY = seaY - 11, rxY = seaY - 7;
    const bandY = lerp(seaY - 24, 34, (params.ductHeight - 150) / 1650);

    const sky = ctx.createLinearGradient(0, 0, 0, seaY);
    sky.addColorStop(0, cssColor("--deep"));
    sky.addColorStop(1, cssColor("--panel-soft"));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, seaY);
    ctx.fillStyle = cssColor("--night"); ctx.fillRect(0, seaY, w, h - seaY);

    ctx.save();
    ctx.fillStyle = cssColor("--amber");
    ctx.globalAlpha = 0.06 + params.inversion * 0.08;
    ctx.fillRect(0, bandY - 10, w, 20);
    ctx.restore();

    ctx.strokeStyle = cssColor("--line");
    ctx.lineWidth = 1; ctx.setLineDash([4, 7]);
    ctx.beginPath(); ctx.moveTo(0, bandY); ctx.lineTo(w, bandY); ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = cssColor("--muted");
    ctx.font = "10px 'Cascadia Mono', monospace";
    ctx.fillText(`${Math.round(params.ductHeight)} m inversion`, 12, Math.max(13, bandY - 7));

    for (const path of paths) {
        if (path.kind === "direct") {
            strokePath(ctx, path, Math.abs(path.gain), d => { d.moveTo(txX, txY - 38); d.lineTo(rxX, rxY - 38); });
        } else if (path.kind === "sea") {
            strokePath(ctx, path, Math.abs(path.gain) * 1.6, d => { d.moveTo(txX, txY - 37); d.quadraticCurveTo(w * 0.5, seaY + 5, rxX, rxY - 37); });
        } else if (path.kind === "duct") {
            strokePath(ctx, path, Math.abs(path.gain), d => {
                d.moveTo(txX, txY - 38);
                d.bezierCurveTo(w * 0.23, bandY, w * 0.34, bandY, w * 0.47, bandY + Math.sin(time * 0.7) * 4);
                d.bezierCurveTo(w * 0.64, bandY, w * 0.79, bandY, rxX, rxY - 38);
            });
        } else {
            const offset = path.name.endsWith("B") ? 18 : -12;
            strokePath(ctx, path, Math.abs(path.gain) * 2.2, d => {
                d.moveTo(txX, txY - 38);
                d.bezierCurveTo(w * 0.28, h * 0.2 + offset, w * 0.66, h * 0.29 - offset, rxX, rxY - 38);
            });
        }
    }

    ctx.strokeStyle = cssColor("--line-strong");
    ctx.beginPath(); ctx.moveTo(0, seaY);
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, seaY + Math.sin(x * 0.08 + time) * 1.4);
    ctx.stroke();

    drawAntenna(ctx, txX, txY, 1);
    drawAntenna(ctx, rxX, rxY, -1);
    ctx.fillStyle = cssColor("--mist");
    ctx.font = "10px 'Cascadia Mono', monospace";
    ctx.fillText("TX", txX - 8, txY + 14);
    ctx.fillText("RX", rxX - 8, rxY + 14);
    ctx.fillStyle = cssColor("--muted");
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(params.distance)} km`, w * 0.5, h - 9);
    ctx.textAlign = "left";
}

function drawWaveform() {
    const { ctx, width: w, height: h } = prepareDisplayCanvas(els.waveformCanvas);
    const spl = GEO.samplesPerLine;
    const line = GEO.activeLineStart + (GEO.n >> 1);
    const start = line * spl;
    const top = 10, bottom = h - 17;
    const minValue = -0.62, maxValue = 1.35;
    const yFor = v => bottom - (v - minValue) / (maxValue - minValue) * (bottom - top);
    const xFor = s => s / (spl - 1) * w;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cssColor("--deep"); ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = cssColor("--line"); ctx.lineWidth = 1;
    for (let division = 0; division <= 6; division += 1) {
        const x = division / 6 * w;
        ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
    }
    for (const value of [-0.4, 0, 0.5, 1]) {
        const y = yFor(value);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = cssColor("--violet");
    ctx.beginPath(); ctx.moveTo(0, yFor(-0.13)); ctx.lineTo(w, yFor(-0.13)); ctx.stroke();
    ctx.restore();

    const drawSignal = (buffer, color, width) => {
        ctx.strokeStyle = color; ctx.lineWidth = width;
        ctx.beginPath();
        for (let sample = 0; sample < spl; sample += 1) {
            const x = xFor(sample);
            const y = yFor(buffer[wrapIndex(start + sample, buffer.length)]);
            if (sample === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
    };
    drawSignal(sentSignal, cssColor("--aqua"), 1.2);
    drawSignal(receivedSignal, cssColor("--amber"), 1.35);

    ctx.fillStyle = cssColor("--muted");
    ctx.font = "10px 'Cascadia Mono', monospace";
    ctx.fillText("SYNC", 4, h - 4);
    ctx.fillText("PORCH", xFor(GEO.sync), h - 4);
    ctx.fillText("ACTIVE / CURVE SAMPLES", xFor(GEO.activeStart), h - 4);
}

/* ---- readouts ------------------------------------------------------------ */
function updateReadouts(paths, params, channelMetrics, decoderMetrics) {
    const delays = paths.map(p => p.delay);
    const spreadSamples = Math.max(...delays) - Math.min(...delays);
    const spreadMicroseconds = spreadSamples * LEVELS.sampleMicroseconds;
    const delayed = paths.filter(p => p.delay > 0.5).sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain));
    const strongestGhost = delayed[0];
    const ghostSamples = strongestGhost ? Math.abs(strongestGhost.delay).toFixed(1) : "0.0";
    const combinedLock = decoderMetrics.hsync * 0.72 + decoderMetrics.vsync * 0.28;

    els.pathReadout.textContent = `${paths.length} paths / ${spreadMicroseconds.toFixed(1)} µs spread`;
    if (els.standardReadout) els.standardReadout.textContent = `${STANDARD_LABEL[CURVE_TYPE] || CURVE_TYPE} · ${GEO.n}²`;
    els.metricHsync.textContent = `${Math.round(decoderMetrics.hsync * 100)}%`;
    els.metricVsync.textContent = `${Math.round(decoderMetrics.vsync * 100)}%`;
    els.metricAgc.textContent = `${state.agcGain.toFixed(2)}×`;
    els.metricGhost.textContent = `${ghostSamples} smp`;
    els.metricSnr.textContent = `${channelMetrics.snr.toFixed(1)} dB`;

    els.lockLamp.classList.remove("locked", "lost");
    if (combinedLock > 0.56) {
        els.lockLamp.classList.add("locked");
        els.lockLabel.textContent = "SYNC LOCKED";
        els.pictureStatus.textContent = "locked";
    } else if (combinedLock > 0.3) {
        els.lockLabel.textContent = "SYNC HUNTING";
        els.pictureStatus.textContent = "tracking";
    } else {
        els.lockLamp.classList.add("lost");
        els.lockLabel.textContent = "SYNC LOST";
        els.pictureStatus.textContent = "free-running";
    }

    state.latestMetrics = { combinedLock, ...channelMetrics, ...decoderMetrics, params };
}

/* ---- main loop ----------------------------------------------------------- */
function readParams() {
    const params = {};
    for (const key of Object.keys(controlSpecs)) params[key] = Number(controls[key].value);
    return params;
}
function refreshOutputs() {
    for (const [key, spec] of Object.entries(controlSpecs)) outputs[key].value = spec.format(Number(controls[key].value));
}

function updateFrame(time) {
    const params = readParams();
    ensureCurve(GEO.order, els.morphology.value);
    renderSource(time);
    encodeFrame();
    const paths = computePaths(params, time);
    const channelMetrics = applyChannel(paths, params, time);
    const decoderMetrics = decodeFrame(params);
    renderBeam();
    drawEnvironment(paths, params, time);
    drawWaveform();
    updateReadouts(paths, params, channelMetrics, decoderMetrics);
    state.latestPaths = paths;
    state.frameNumber += 1;
}

function animationLoop(timestamp) {
    if (state.running && timestamp - state.lastFrameTime >= 66) {
        updateFrame(timestamp / 1000);
        state.lastFrameTime = timestamp;
    }
    requestAnimationFrame(animationLoop);
}

/* ---- media --------------------------------------------------------------- */
function disposeMedia() {
    if (state.media && state.media.tagName === "VIDEO") {
        state.media.pause();
        state.media.removeAttribute("src");
        state.media.load();
    }
    if (state.mediaUrl) URL.revokeObjectURL(state.mediaUrl);
    state.media = null;
    state.mediaUrl = null;
}
function loadMedia(file) {
    disposeMedia();
    if (!file) return;
    const url = URL.createObjectURL(file);
    state.mediaUrl = url;
    if (file.type.startsWith("video/")) {
        const video = document.createElement("video");
        video.src = url; video.loop = true; video.muted = true; video.playsInline = true;
        video.addEventListener("loadeddata", () => {
            video.play().catch(() => {});
            els.sourceNote.textContent = `${file.name} / moving source`;
        }, { once: true });
        state.media = video;
    } else {
        const image = new Image();
        image.addEventListener("load", () => { els.sourceNote.textContent = `${file.name} / still source`; }, { once: true });
        image.src = url;
        state.media = image;
    }
}

function applyPreset(name) {
    const preset = presets[name];
    if (!preset) return;
    for (const [key, value] of Object.entries(preset)) controls[key].value = String(value);
    refreshOutputs();
}

/* ---- wiring -------------------------------------------------------------- */
for (const input of Object.values(controls)) input.addEventListener("input", refreshOutputs);

document.querySelectorAll("[data-preset]").forEach(button => {
    button.addEventListener("click", () => applyPreset(button.dataset.preset));
});

els.morphology.addEventListener("change", () => { CURVE_TYPE = ""; });

els.thread.addEventListener("input", () => {
    const order = Number(els.thread.value);
    els.threadValue.textContent = `${1 << order}²`;
    rebuildGeometry(order);
    CURVE_TYPE = "";
    state.curveRoll = 0;
});

els.girth.addEventListener("input", () => {
    state.girth = Number(els.girth.value) / 100;
    els.girthValue.textContent = `${state.girth.toFixed(2)}×`;
});

els.relax.addEventListener("input", () => {
    state.relax = Number(els.relax.value);
    els.relaxValue.textContent = String(state.relax);
});

els.recovery.addEventListener("input", () => {
    state.recovery = Number(els.recovery.value) / 100;
    els.recoveryValue.textContent = state.recovery.toFixed(2);
});

els.sourcePattern.addEventListener("change", () => {
    disposeMedia();
    els.sourceFile.value = "";
    els.sourceNote.textContent = "Built-in test card / live scan";
});
els.sourceFile.addEventListener("change", () => loadMedia(els.sourceFile.files[0]));

els.runToggle.addEventListener("click", () => {
    state.running = !state.running;
    els.runToggle.textContent = state.running ? "HOLD" : "RUN";
    if (state.running) state.lastFrameTime = 0;
});

function setTheme(theme) {
    const light = theme === "light";
    document.documentElement.dataset.theme = light ? "light" : "dark";
    els.themeToggle.textContent = light ? "NIGHT CASE" : "DAY CASE";
    els.themeToggle.setAttribute("aria-pressed", String(light));
    els.themeToggle.setAttribute("aria-label", `Switch receiver case to ${light ? "night" : "daylight"} finish`);
    try { localStorage.setItem("w2xdx-theme", light ? "light" : "dark"); } catch (_) {}
    if (!state.running) updateFrame(performance.now() / 1000);
}

els.themeToggle.addEventListener("click", () => {
    setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
});

window.addEventListener("beforeunload", disposeMedia);

/* ---- boot ---------------------------------------------------------------- */
let savedTheme = null;
try { savedTheme = localStorage.getItem("w2xdx-theme"); } catch (_) {}
setTheme(savedTheme || (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
rebuildGeometry(Number(els.thread.value));
state.girth = Number(els.girth.value) / 100;
state.relax = Number(els.relax.value);
state.recovery = Number(els.recovery.value) / 100;
els.threadValue.textContent = `${GEO.n}²`;
els.girthValue.textContent = `${state.girth.toFixed(2)}×`;
els.relaxValue.textContent = String(state.relax);
els.recoveryValue.textContent = state.recovery.toFixed(2);
refreshOutputs();
updateFrame(0);
requestAnimationFrame(animationLoop);
