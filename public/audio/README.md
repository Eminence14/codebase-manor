# Ambient audio

There are no audio files. The ambience is synthesised at runtime by `src/audio/AudioController.ts` with the Web Audio API:

- Wind: looped white noise through a low-pass filter whose cutoff and level drift slowly, plus a thin band-pass whistle layer.
- Creaks: an occasional low sawtooth that slides down a little, through a narrow band-pass, every 7 to 19 seconds.

Nothing is fetched, so there is nothing to license. The sound is muted by default and starts only when the visitor turns it on.
