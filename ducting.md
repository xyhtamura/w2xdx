# Ducting — Atmospheric Transmission Instrument

> Internal build document. The public instrument should explain itself through its behaviour; this file holds scope, approximations, and future work.

## Load-bearing claim

**The atmosphere is not noise added to a signal. It is the geometry that decides how many versions of the signal arrive, from where, and when.**

Ducting occupies the missing channel/receiver position between stored signal and displayed signal:

```text
Remanence — signal waiting in matter
Ducting   — signal crossing distance
SiltCRT   — signal becoming emitted light
```

It must therefore act on a transmitted waveform and make the receiver reconstruct an image. Shifted-frame compositing may resemble analog ghosts, but it cannot expose synchronization, gain, or the distinction between a travelled signal and a damaged picture.

## Relationship to Gliese

Gliese supplies the architecture:

```text
source → medium → path family → receiver arrivals → sensible result
```

Gliese turns acoustic paths into delay taps and an impulse response. Ducting turns electromagnetic propagation paths into delayed, attenuated, bandwidth-limited copies of a television-like waveform. Its receiver then attempts gain control, synchronization, and raster reconstruction.

The current MVP inherits Gliese's path-bundle way of thinking, not its Refractive Harmonic Oscillator equations. Its visible paths are explanatory families, not a radio-propagation solver.

## v0.1 signal spine

```text
160 × 96 luminance frame
    → 192-sample scanlines
    → blanking + horizontal sync + simplified vertical sync
    → fractional-delay multipath channel
    → bandwidth loss, fading, and weather noise
    → automatic gain control
    → horizontal and vertical sync search
    → reconstructed 160 × 96 raster
```

The instrument includes built-in moving test transmissions and accepts local image or video files. Everything runs client-side.

### Propagation families

1. **Direct:** shortest path, progressively weakened by distance and shadowing.
2. **Sea reflection:** delayed reflected path with possible polarity inversion.
3. **Marine duct:** an elevated path whose gain depends on inversion strength and whose delay drifts with the layer.
4. **Weather scatter:** one or more weak, smeared, jittering arrivals plus channel noise.

These are phenomenological controls. Delay is represented in waveform samples and reported as an illustrative microsecond spread; it is not yet derived from a surveyed transmitter/receiver geometry or a carrier-frequency-dependent refractivity profile.

### Receiver model

- block-level AGC estimates waveform range and applies a smoothed gain;
- horizontal sync searches around an expected line period and can capture the wrong delayed pulse;
- vertical sync uses the broad frame pulse and free-runs when confidence collapses;
- luminance is reconstructed relative to recovered porch and sync levels;
- line tearing, displaced ghosts, frame roll, softness, fading, and contrast pumping emerge from the same received waveform.

## Interface

The three dominant views must remain causally linked:

1. propagation geometry and live path family;
2. transmitted field beside receiver reconstruction;
3. one sent and received scanline with the receiver's sync threshold.

Changing distance, inversion, reflection, scatter, drift, AGC, or sync grip updates all three. The interface should never become an effects rack whose picture can be understood without the channel display.

## Build plan

### v0.1 — waveform proof

- Monochrome scanning, blanking, and sync.
- Fractional-delay path copies with time-varying gain and bandwidth.
- Simplified AGC and sync recovery.
- Geometry, source/result, waveform, and receiver confidence displayed together.
- Still image and video upload.

### v0.2 — receiver truth

- Replace block AGC with attack/release dynamics and a detector model.
- Improve sync separator, phase-locked horizontal oscillator, and vertical hold.
- Add RF or IF modulation/demodulation so phase and tuning errors act at the carrier layer.
- Distinguish transmitter bandwidth, channel bandwidth, and receiver filtering.

### v0.3 — environmental truth

- Derive path delay from transmitter/receiver distance and height.
- Add direct plus sea-surface two-ray geometry.
- Introduce refractivity profiles, elevated/surface ducts, and ray bending.
- Model antenna height, orientation, frequency, and receiver aperture.
- Let path birth/death create caustics and shadow zones rather than preset gain curves.

### v0.4 — shared broadcast body

- Add a historically explicit colour system only after monochrome is convincing.
- Add audio carrier and let the same path bundle create audio combing and fades.
- Add co-channel stations, adjacent-channel intrusion, and receiver capture.
- Explore archipelagic relay geometry in which sea, islands, horizon, and weather are structural.

## Honest boundary

The MVP is a real encode–channel–decode instrument, but not yet a standards-faithful NTSC/PAL/SECAM transmitter or a predictive tropospheric radio model. “Composite-like” is the correct description. Its first purpose is to prove the artistic and epistemic mechanism: receiver failure must emerge from a signal that has crossed a modeled world.

## References

- [ITU-R P.617](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.617-6-202509-I%21%21TOC-HTM-E.htm) — trans-horizon propagation mechanisms including tropospheric scatter, ducting, and layer reflection.
- [ITU-R P.310](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.310-10-201908-I%21%21PDF-E.pdf) — propagation and tropospheric-duct terminology.
- [FCC laboratory evaluation of an ATSC receiver](https://docs.fcc.gov/public/attachments/FCC-05-199A1.pdf) — direct and delayed reflected paths and their analog television ghosts.
- [`../gliese/gliese.md`](../gliese/gliese.md) — the existing source/medium/path/receiver instrument architecture.
- [`../media-transmission-map.md`](../media-transmission-map.md) — private apparatus map and broader media ecology.
