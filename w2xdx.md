# W2XDX — Experimental Scanning Standard

> Internal build document. The public instrument should explain itself through its
> behaviour; this file holds scope, approximations, and future work.
>
> **W2XDX absorbs Ducting** (2026-07-20). Ducting's atmosphere is now the channel
> under *every* scan standard; its old raster is one morphology among several —
> **System M**. The `ducting/` folder was retired into this one. Ducting's roadmap
> (receiver truth → environmental truth → shared broadcast body) survives below,
> now scoped to W2XDX.

## The station fiction

W2XDX is the receiving end of a television standard that never shipped: a distant
experimental station, on an obsolete scan geometry, that you only pull in when the
atmospheric duct opens. The callsign is period-legal (`W` + district + `X`
experimental marker) and reads as meteorology — **DX** is anomalous distant
reception, the phenomenon the whole instrument lives on. The chrome is a broadcast
authority's spec sheet (corporate-as-costume); the picture underneath is a worm.

## Load-bearing claim

**The raster is not neutral. It is one space-filling curve among many, and the
choice of curve decides how a channel disturbance appears in space.**

A delayed echo is a shift of τ samples along the 1-D signal. The scan standard is
the map from 1-D signal position to 2-D screen position, so the *same* echo becomes
a different picture defect per standard:

```text
System M — raster         delay → horizontal shift        → a GHOST
System H — Hilbert ribbon  locality-preserving             → a localized BLUR
System W — burrowing walk   locality destroyed             → SNOW
```

Verified numerically 2026-07-20: under one identical strong echo, the error field's
spatial roughness rose **raster 0.025 → hilbert 0.131 → walk 0.165** (and energy
0.031 → 0.048 → 0.062). Same channel; only the convention changed. Clean-channel
round-trip fidelity is ~0.998 for every morphology — the curve changes *where* the
signal lands, never the 1-D faithfulness.

## Relationship to the transmission family + Gliese

Placed beside Remanence → Ducting → SiltCRT (signal in matter → crossing distance →
becoming light). W2XDX sits on the orthogonal **convention** axis: it owns the scan
standard and inherits the crossing-distance channel wholesale.

Gliese still supplies the architecture — `source → medium → path family → receiver
arrivals → sensible result`. The current MVP inherits Gliese's path-bundle way of
thinking, not its Refractive Harmonic Oscillator equations; visible paths are
explanatory families, not a radio-propagation solver.

## v0.1 signal spine

```text
n×n luminance field (n = 2^order, thread slider)
    → threaded along the standard's space-filling curve  (curve sample index d)
    → chopped into n active samples per line + sync + porch
    → broad vertical-sync pulse marks the frame origin
    → fractional-delay multipath channel  (Ducting, verbatim)
    → bandwidth loss, fading, weather noise
    → automatic gain control
    → leading-edge vertical sync + per-line horizontal sync search
    → active samples read back into curve-index order
    → beam-render: one continuous stroke painted along the curve
```

Everything runs client-side. Built-in moving test cards (monoscope, coastal duct,
resolution wedge) plus local image/video upload.

### Scan morphologies (vendored from vermis — see DEPENDENCIES.md)

- **System W — orthogonal burrow** (default): self-avoiding 4-neighbour (WASD) walk
  that teleports out of blind alleys. Locality collapses; a delayed copy scatters as
  snow. Shares a fixed **station seed** between TX and RX (the walk *is* the standard).
- **System V — vermicular burrow**: the same walk with 8-neighbour connectivity
  (diagonals allowed), ~46% diagonal steps — a freer, non-axis-aligned burrow with
  fewer teleports. Sampling still lands on the grid; the *free look* comes from the
  connectivity plus **Relax** (below).
- **System H — Hilbert ribbon**: locality-preserving fractal; echo becomes local blur.
- **System B — boustrophedon snake**: alternating rows; echo alternates direction.
- **System O — concentric spiral**: inward shell scan.
- **System Z — Morton / z-order**: bit-interleaved; echo fractures at quadrant edges.
- **System M — reference raster**: the scan the rest of the world settled on (this is
  the old Ducting behaviour, at square aspect).

### Propagation families (Ducting's, unchanged)

1. **Direct** — shortest path, weakened by distance and shadowing.
2. **Sea reflection** — delayed reflected path with possible polarity inversion.
3. **Marine duct** — elevated path; gain depends on inversion strength, delay drifts
   with the layer.
4. **Weather scatter** — weak smeared jittering arrivals plus channel noise.

Phenomenological controls. Delay is in waveform samples; not yet derived from a
surveyed geometry or a carrier-frequency refractivity profile.

### Receiver model

- adaptive-threshold **leading-edge** vertical sync (longest sub-threshold run →
  the broad pulse's start = frame origin; this replaced Ducting's window-average +
  fixed offset, which was too coarse for exact curve alignment);
- per-line horizontal sync search around the expected line period, with a grip-scaled
  radius floored so a clean high-grip lock still recovers small residuals;
- block-level AGC estimates waveform range and applies smoothed gain;
- luminance reconstructed relative to recovered porch and sync levels;
- when sync confidence collapses, the picture **crawls along the worm**
  (curve-phase roll) — the space-filling analogue of frame roll;
- **Sync recovery** dial governs whether that drift reconstitutes when the pulse is
  found again. 0 = no mercy (drift is permanent — the burrow never comes back, System
  W's signature fragility); higher = re-locks and the picture reforms. Periodic curves
  (spiral, raster) visually reform on their own because their phase is quasi-periodic;
  the walk is white-autocorrelated, so any phase slip decorrelates it completely and
  only a nonzero recovery brings it back.

*(Render substrate, borrowed from vermis: **girth** = beam thickness vs spacing;
**Relax** = smooths the stair-stepped grid path into a curvy organic worm with a wobble
term, skipping teleport jumps. Render-only — the sampling grid is untouched, so
legibility trades against ooze exactly as in vermis.)*

## Interface

Three dominant views stay causally linked:

1. propagation geometry and live path family;
2. transmitted field beside receiver reconstruction (beam-painted along the curve);
3. one sent and received line with the receiver's sync threshold.

Changing standard, thread, girth, distance, inversion, reflection, scatter, drift,
AGC, or sync grip updates all three. The interface must never become an effects rack
whose picture can be read without the channel display.

Design register follows `principles/` — anti-lattice (asymmetric radii, no tiling),
four-pole no-zero-chroma palette (atmospheric teal/amber/violet + phosphor green
screen), corporate-as-costume station chrome over the worm.

## Build plan

### v0.1 — scan proof ✓ (2026-07-20)
- Six scan morphologies incl. the burrowing walk; square per-order field.
- Curve-threaded encode; Ducting's full multipath channel intact.
- Leading-edge vertical sync + horizontal sync recovery.
- Beam-render along the curve with girth + teleport breaks.
- Geometry, source/result, waveform, receiver confidence shown together.
- Still image + video upload. Verified numerically (round-trip + ghost/blur/snow).

### v0.15 — monitor speaker (next, cheap)
- Pipe `receivedSignal` to Web Audio. Each standard has its own sync-buzz note; the
  curve changes the picture-texture sound. Hear the scan. Same waveform, two senses.

### v0.2 — receiver truth
- Replace block AGC with attack/release + a detector model.
- Better sync separator, phase-locked horizontal oscillator, vertical hold.
- RF/IF modulation so phase and tuning errors act at the carrier layer.
- Distinguish transmitter bandwidth, channel bandwidth, receiver filtering.

### v0.2b — slow-scan + station chrome
- Scan-rate control down to SSTV speeds: the beam crawls the curve audibly while it
  paints. Scan-rate becomes a first-class standard parameter (line count, curve,
  cadence, aspect all declared by the standard). Phosphor decay, per-standard cards.

### v0.3 — environmental truth
- Derive path delay from transmitter/receiver distance and height.
- Direct + sea-surface two-ray geometry.
- Refractivity profiles, elevated/surface ducts, ray bending.
- Antenna height/orientation/frequency/aperture; caustics and shadow zones from
  path birth/death rather than preset gain curves.

### v0.3b — key mismatch (hidden panel, off by default)
- The burrowing walk needs the station seed shared by TX and RX. A wrong seed →
  correct histogram, scrambled picture (analog scrambling / pay-TV lineage:
  VideoCrypt, Nagravision Syster). Modes: RIGHT KEY / WRONG KEY / PARTIAL KEY
  (seed off by a bit → decodes then dissolves mid-worm). Summoned only when wanted.

### v0.4 — shared broadcast body
- Historically explicit colour only after monochrome convinces.
- Audio carrier / sound-in-syncs; the same path bundle combs and fades the audio.
- Co-channel and adjacent-channel intrusion, receiver capture.
- Archipelagic relay geometry (sea, islands, horizon, weather as structure).

## Honest boundary

The MVP is a real scan → encode → channel → decode → beam instrument, but not yet a
standards-faithful NTSC/PAL/SECAM transmitter or a predictive tropospheric model.
"Composite-like" is the correct description. Its first purpose is proven: receiver
failure emerges from a signal that crossed a modeled world, and the scan standard
decides its spatial form.

## References

- [ITU-R P.617](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.617-6-202509-I%21%21TOC-HTM-E.htm) — trans-horizon propagation: tropospheric scatter, ducting, layer reflection.
- [ITU-R P.310](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.310-10-201908-I%21%21PDF-E.pdf) — propagation and tropospheric-duct terminology.
- [FCC ATSC receiver evaluation](https://docs.fcc.gov/public/attachments/FCC-05-199A1.pdf) — direct and delayed reflected paths and their analog television ghosts.
- `../gliese/gliese.md` — the source/medium/path/receiver instrument architecture.
- `../sgueltch/goopCodecs/vermis/` — origin of the space-filling scan generators.
- `../media-transmission-map.md` — private apparatus map and broader media ecology.
