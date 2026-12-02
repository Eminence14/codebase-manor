/**
 * Synthesised ambience for the manor: filtered noise for wind and an
 * occasional low creak, built with the Web Audio API. Nothing is fetched.
 * Muted on load. No AudioContext is created until the visitor's first click,
 * and nothing is written to storage, so every page load starts muted.
 */

/** `muted`: silent. `on`: ambience playing. `unavailable`: Web Audio failed. */
export type AudioState = 'muted' | 'on' | 'unavailable'

export type AudioListener = (state: AudioState) => void

export interface AudioControllerOptions {
  /** Override for tests. Defaults to the global AudioContext. */
  createContext?: () => AudioContext
  /** Override for tests. Returns a number in [0, 1). Defaults to Math.random. */
  random?: () => number
}

/** Loudness of the whole mix. Kept low: the ambience sits under everything else. */
const MASTER_GAIN = 0.35
/** Fade time when turning the sound on or off, in seconds. */
const FADE_SECONDS = 0.4
/** Gap between creaks, in seconds. */
const CREAK_MIN_GAP = 7
const CREAK_MAX_GAP = 19

/** A running synth graph: everything that has to be stopped when the sound is muted. */
interface Graph {
  master: GainNode
  sources: AudioScheduledSourceNode[]
  nodes: AudioNode[]
  creakTimer: ReturnType<typeof setTimeout> | null
}

export class AudioController {
  private state: AudioState = 'muted'
  private readonly listeners = new Set<AudioListener>()
  private readonly createContext: () => AudioContext
  private readonly random: () => number
  private ctx: AudioContext | null = null
  private graph: Graph | null = null
  private stopTimer: ReturnType<typeof setTimeout> | null = null
  /** A graph that is fading out and will be released when `stopTimer` fires. */
  private fading: Graph | null = null
  private noise: AudioBuffer | null = null
  /** Incremented on every toggle so a stale async start can detect it was cancelled. */
  private generation = 0
  private disposed = false

  constructor(options: AudioControllerOptions = {}) {
    this.random = options.random ?? Math.random
    this.createContext =
      options.createContext ??
      (() => {
        const Ctor: typeof AudioContext | undefined =
          typeof AudioContext !== 'undefined'
            ? AudioContext
            : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext
        if (!Ctor) throw new Error('Web Audio API is not supported')
        return new Ctor()
      })
  }

  getState(): AudioState {
    return this.state
  }

  /** Subscribe to state changes. Returns an unsubscribe function. */
  subscribe(listener: AudioListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Flip between muted and on. Does nothing once the sound is unavailable. */
  async toggle(): Promise<AudioState> {
    if (this.disposed || this.state === 'unavailable') return this.state
    const gen = ++this.generation

    if (this.state === 'on') {
      this.fadeOutAndStop()
      this.setState('muted')
      return this.state
    }

    // Turning on. Show "on" at once so the HUD responds, then fall back if Web Audio fails.
    this.setState('on')
    try {
      const ctx = (this.ctx ??= this.createContext())
      if (ctx.state === 'suspended') await ctx.resume()
      if (this.disposed || gen !== this.generation) return this.state
      this.flushFading()
      this.stopGraph()
      this.graph = this.buildGraph(ctx)
    } catch {
      this.stopGraph()
      this.setState('unavailable')
    }
    return this.state
  }

  /** Stop playback and release the AudioContext. */
  dispose(): void {
    this.disposed = true
    this.flushFading()
    this.stopGraph()
    const ctx = this.ctx
    this.ctx = null
    this.noise = null
    if (ctx) void ctx.close().catch(() => undefined)
    this.listeners.clear()
  }

  // ---------------------------------------------------------------------------
  // Synthesis
  // ---------------------------------------------------------------------------

  /** Two seconds of white noise, looped by the wind sources. */
  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise && this.noise.sampleRate === ctx.sampleRate) return this.noise
    const length = Math.floor(ctx.sampleRate * 2)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = this.random() * 2 - 1
    this.noise = buffer
    return buffer
  }

  private buildGraph(ctx: AudioContext): Graph {
    const now = ctx.currentTime
    const master = ctx.createGain()
    master.gain.setValueAtTime(0, now)
    master.gain.linearRampToValueAtTime(MASTER_GAIN, now + FADE_SECONDS)
    master.connect(ctx.destination)

    const graph: Graph = { master, sources: [], nodes: [master], creakTimer: null }

    // Wind: looped noise through a low-pass whose cutoff and level drift slowly.
    const wind = ctx.createBufferSource()
    wind.buffer = this.noiseBuffer(ctx)
    wind.loop = true
    const lowpass = ctx.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = 420
    lowpass.Q.value = 0.7
    const windGain = ctx.createGain()
    windGain.gain.value = 0.5
    wind.connect(lowpass).connect(windGain).connect(master)

    // Slow gusts: two low-frequency oscillators move the cutoff and the level.
    const gustPitch = ctx.createOscillator()
    gustPitch.frequency.value = 0.07
    const gustPitchDepth = ctx.createGain()
    gustPitchDepth.gain.value = 220
    gustPitch.connect(gustPitchDepth).connect(lowpass.frequency)
    const gustLevel = ctx.createOscillator()
    gustLevel.frequency.value = 0.11
    const gustLevelDepth = ctx.createGain()
    gustLevelDepth.gain.value = 0.25
    gustLevel.connect(gustLevelDepth).connect(windGain.gain)

    // A thin, higher whistle layer through a band-pass.
    const whistle = ctx.createBufferSource()
    whistle.buffer = this.noiseBuffer(ctx)
    whistle.loop = true
    whistle.loopStart = 0.37
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 900
    band.Q.value = 6
    const whistleGain = ctx.createGain()
    whistleGain.gain.value = 0.05
    whistle.connect(band).connect(whistleGain).connect(master)
    const whistleDrift = ctx.createOscillator()
    whistleDrift.frequency.value = 0.05
    const whistleDriftDepth = ctx.createGain()
    whistleDriftDepth.gain.value = 250
    whistleDrift.connect(whistleDriftDepth).connect(band.frequency)

    for (const s of [wind, gustPitch, gustLevel, whistle, whistleDrift]) {
      s.start()
      graph.sources.push(s)
    }
    graph.nodes.push(
      lowpass, windGain, gustPitchDepth, gustLevelDepth, band, whistleGain, whistleDriftDepth,
    )

    this.scheduleCreak(ctx, graph)
    return graph
  }

  private scheduleCreak(ctx: AudioContext, graph: Graph): void {
    const gap = CREAK_MIN_GAP + this.random() * (CREAK_MAX_GAP - CREAK_MIN_GAP)
    graph.creakTimer = setTimeout(() => {
      if (this.graph !== graph || this.disposed) return
      try {
        this.playCreak(ctx, graph)
      } catch {
        // A failed creak is not worth an error: the wind carries on.
      }
      this.scheduleCreak(ctx, graph)
    }, gap * 1000)
  }

  /** One low creak: a sawtooth that slides down a little, through a narrow band-pass. */
  private playCreak(ctx: AudioContext, graph: Graph): void {
    const now = ctx.currentTime
    const length = 0.7 + this.random() * 0.9
    const start = 55 + this.random() * 45
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(start, now)
    osc.frequency.linearRampToValueAtTime(start * (0.7 + this.random() * 0.5), now + length)
    // Slight wobble gives the wood a stuttering, uneven feel.
    const wobble = ctx.createOscillator()
    wobble.frequency.value = 9 + this.random() * 7
    const wobbleDepth = ctx.createGain()
    wobbleDepth.gain.value = 6
    wobble.connect(wobbleDepth).connect(osc.frequency)

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 260 + this.random() * 160
    filter.Q.value = 5

    const env = ctx.createGain()
    env.gain.setValueAtTime(0, now)
    env.gain.linearRampToValueAtTime(0.5, now + length * 0.3)
    env.gain.linearRampToValueAtTime(0, now + length)

    osc.connect(filter).connect(env).connect(graph.master)
    osc.start(now)
    wobble.start(now)
    osc.stop(now + length + 0.05)
    wobble.stop(now + length + 0.05)
    osc.onended = () => {
      for (const n of [osc, wobble, wobbleDepth, filter, env]) n.disconnect()
    }
  }

  // ---------------------------------------------------------------------------
  // Stopping
  // ---------------------------------------------------------------------------

  /** Release a fading graph now instead of waiting for its timer. */
  private flushFading(): void {
    if (this.stopTimer !== null) clearTimeout(this.stopTimer)
    this.stopTimer = null
    const graph = this.fading
    this.fading = null
    if (graph) this.release(graph)
  }

  /** Fade the mix out, then release the nodes. */
  private fadeOutAndStop(): void {
    const graph = this.graph
    const ctx = this.ctx
    if (!graph || !ctx) return
    this.graph = null
    if (graph.creakTimer !== null) clearTimeout(graph.creakTimer)
    graph.creakTimer = null
    try {
      const now = ctx.currentTime
      graph.master.gain.cancelScheduledValues(now)
      graph.master.gain.setValueAtTime(graph.master.gain.value, now)
      graph.master.gain.linearRampToValueAtTime(0, now + FADE_SECONDS / 2)
    } catch {
      // Falls through to the timed release below.
    }
    this.flushFading()
    this.fading = graph
    this.stopTimer = setTimeout(() => {
      this.flushFading()
    }, (FADE_SECONDS / 2) * 1000 + 50)
  }

  private stopGraph(): void {
    const graph = this.graph
    this.graph = null
    if (graph) this.release(graph)
  }

  private release(graph: Graph): void {
    if (graph.creakTimer !== null) clearTimeout(graph.creakTimer)
    graph.creakTimer = null
    for (const s of graph.sources) {
      try {
        s.stop()
      } catch {
        // Already stopped.
      }
    }
    for (const n of [...graph.sources, ...graph.nodes]) {
      try {
        n.disconnect()
      } catch {
        // Already disconnected.
      }
    }
  }

  private setState(next: AudioState): void {
    if (this.state === next) return
    this.state = next
    for (const listener of [...this.listeners]) listener(next)
  }
}
