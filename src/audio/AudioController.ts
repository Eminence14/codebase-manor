/**
 * Ambient loop for the manor. Muted on load. No AudioContext is created and
 * nothing is fetched until the first toggle. Nothing is written to storage,
 * so every page load starts muted (Requirements 18.1 to 18.7).
 */

export const AMBIENT_AUDIO_URL = '/audio/ambient.mp3'

/** `muted`: silent. `on`: loop playing. `unavailable`: load or decode failed. */
export type AudioState = 'muted' | 'on' | 'unavailable'

export type AudioListener = (state: AudioState) => void

export interface AudioControllerOptions {
  url?: string
  /** Override for tests. Defaults to the global AudioContext. */
  createContext?: () => AudioContext
  /** Override for tests. Defaults to the global fetch (same-origin asset only). */
  fetchFn?: typeof fetch
}

export class AudioController {
  private state: AudioState = 'muted'
  private readonly listeners = new Set<AudioListener>()
  private readonly url: string
  private readonly createContext: () => AudioContext
  private readonly fetchFn: typeof fetch

  private ctx: AudioContext | null = null
  private buffer: AudioBuffer | null = null
  private source: AudioBufferSourceNode | null = null
  private loading: Promise<boolean> | null = null
  /** Incremented on every toggle so a stale async start can detect it was cancelled. */
  private generation = 0
  private disposed = false

  constructor(options: AudioControllerOptions = {}) {
    this.url = options.url ?? AMBIENT_AUDIO_URL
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
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args))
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
      this.stopSource()
      this.setState('muted')
      return this.state
    }

    // Turning on. Show "on" at once so the HUD responds, then fall back if loading fails.
    this.setState('on')
    const ok = await this.ensureReady()
    if (this.disposed || gen !== this.generation) return this.state
    if (!ok || !this.ctx || !this.buffer) {
      this.stopSource()
      this.setState('unavailable')
      return this.state
    }
    try {
      if (this.ctx.state === 'suspended') await this.ctx.resume()
      if (this.disposed || gen !== this.generation) return this.state
      const source = this.ctx.createBufferSource()
      source.buffer = this.buffer
      source.loop = true
      source.connect(this.ctx.destination)
      source.start()
      this.source = source
    } catch {
      this.setState('unavailable')
    }
    return this.state
  }

  /** Stop playback and release the AudioContext. */
  dispose(): void {
    this.disposed = true
    this.stopSource()
    const ctx = this.ctx
    this.ctx = null
    this.buffer = null
    if (ctx) void ctx.close().catch(() => undefined)
    this.listeners.clear()
  }

  private ensureReady(): Promise<boolean> {
    if (this.buffer && this.ctx) return Promise.resolve(true)
    if (!this.loading) {
      this.loading = this.load().then((ok) => {
        if (!ok) this.loading = null
        return ok
      })
    }
    return this.loading
  }

  private async load(): Promise<boolean> {
    try {
      const ctx = this.createContext()
      this.ctx = ctx
      const response = await this.fetchFn(this.url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.arrayBuffer()
      this.buffer = await ctx.decodeAudioData(data)
      return true
    } catch {
      return false
    }
  }

  private stopSource(): void {
    const source = this.source
    this.source = null
    if (!source) return
    try {
      source.stop()
    } catch {
      // Already stopped.
    }
    source.disconnect()
  }

  private setState(next: AudioState): void {
    if (this.state === next) return
    this.state = next
    for (const listener of [...this.listeners]) listener(next)
  }
}
