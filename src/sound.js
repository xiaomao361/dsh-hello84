import { getPrefs } from './prefs.js'

function playTone(win, sequence, force = false) {
  if (!win) return false
  const prefs = getPrefs(win)
  if (!force && prefs.get('sound', false) !== true) return false
  const AudioCtx = win.AudioContext || win.webkitAudioContext
  if (!AudioCtx) return false
  let ctx
  try {
    ctx = new AudioCtx()
    if (ctx.state === 'suspended') Promise.resolve(ctx.resume()).catch(() => {})
    const now = ctx.currentTime
    let maxEnd = 0
    for (const note of sequence) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = note.type || 'square'
      osc.frequency.setValueAtTime(note.freq, now + (note.start || 0))
      if (note.freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(note.freqEnd, now + (note.start || 0) + note.dur)
      }
      const vol = note.vol ?? 0.045
      gain.gain.setValueAtTime(0.0001, now + (note.start || 0))
      gain.gain.linearRampToValueAtTime(vol, now + (note.start || 0) + 0.005)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (note.start || 0) + note.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + (note.start || 0))
      osc.stop(now + (note.start || 0) + note.dur + 0.02)
      maxEnd = Math.max(maxEnd, (note.start || 0) + note.dur + 0.05)
    }
    win.setTimeout(() => {
      if (ctx && ctx.state !== 'closed') Promise.resolve(ctx.close()).catch(() => {})
    }, Math.ceil(maxEnd * 1000) + 60)
    return true
  } catch {
    if (ctx && ctx.state !== 'closed') Promise.resolve(ctx.close()).catch(() => {})
    return false
  }
}

export const sound = {
  click(win) {
    return playTone(win, [{ freq: 1800, freqEnd: 900, dur: 0.022, type: 'square', vol: 0.028 }])
  },
  startup(win) {
    // Warm F-major-ish 1984 Mac boot chime
    return playTone(win, [
      { freq: 349.23, dur: 0.55, type: 'triangle', vol: 0.045, start: 0 },
      { freq: 523.25, dur: 0.55, type: 'triangle', vol: 0.04, start: 0.01 },
      { freq: 698.46, dur: 0.52, type: 'sine', vol: 0.035, start: 0.02 },
    ])
  },
  floppy(win) {
    return playTone(win, [
      { freq: 140, freqEnd: 110, dur: 0.045, type: 'sawtooth', vol: 0.03, start: 0 },
      { freq: 175, freqEnd: 130, dur: 0.045, type: 'sawtooth', vol: 0.03, start: 0.065 },
      { freq: 150, freqEnd: 120, dur: 0.05, type: 'sawtooth', vol: 0.025, start: 0.13 },
    ])
  },
  happy(win) {
    return playTone(win, [
      { freq: 587.33, dur: 0.09, type: 'square', vol: 0.035, start: 0 },
      { freq: 880.0, dur: 0.16, type: 'square', vol: 0.04, start: 0.1 },
    ])
  },
  sad(win) {
    return playTone(win, [
      { freq: 240, freqEnd: 180, dur: 0.18, type: 'sawtooth', vol: 0.04, start: 0 },
      { freq: 160, freqEnd: 110, dur: 0.28, type: 'sawtooth', vol: 0.045, start: 0.2 },
    ])
  },
  alarm(win, force = false) {
    return playTone(win, [
      { freq: 1046.5, dur: 0.1, type: 'square', vol: 0.045, start: 0 },
      { freq: 1046.5, dur: 0.1, type: 'square', vol: 0.045, start: 0.14 },
      { freq: 1318.5, dur: 0.18, type: 'square', vol: 0.045, start: 0.28 },
    ], force)
  },
  pet(win) {
    // Soft warm pentatonic purr when petting the mini Mac
    return playTone(win, [
      { freq: 523.25, dur: 0.12, type: 'sine', vol: 0.032, start: 0 },
      { freq: 659.25, dur: 0.16, type: 'sine', vol: 0.032, start: 0.09 },
      { freq: 783.99, dur: 0.22, type: 'triangle', vol: 0.026, start: 0.19 },
    ], true)
  },
}

// Pure Web Audio Lo-Fi Ambient Sound Synthesizer (Rain / Tape / CRT Hum)
const ambientSessions = new WeakMap()

export const AMBIENT_MODES = ['off', 'rain', 'tape', 'crt']

export const ambient = {
  getMode(win) {
    return ambientSessions.get(win)?.mode || 'off'
  },
  stop(win) {
    const cur = ambientSessions.get(win)
    if (!cur) return false
    try { cur.source?.stop?.() } catch {}
    try { cur.osc?.stop?.() } catch {}
    try { if (cur.ctx && cur.ctx.state !== 'closed') Promise.resolve(cur.ctx.close()).catch(() => {}) } catch {}
    ambientSessions.delete(win)
    return true
  },
  start(win, mode = 'rain', volume = 0.045) {
    this.stop(win)
    if (!win || !mode || mode === 'off') return false
    const AudioCtx = win.AudioContext || win.webkitAudioContext
    if (!AudioCtx) return false
    try {
      const ctx = new AudioCtx()
      if (ctx.state === 'suspended') Promise.resolve(ctx.resume()).catch(() => {})
      const master = ctx.createGain()
      const vol = Math.max(0.005, Math.min(0.15, Number(volume) || 0.045))
      master.gain.setValueAtTime(vol, ctx.currentTime)
      master.connect(ctx.destination)

      if (mode === 'crt') {
        const osc = ctx.createOscillator()
        const filter = ctx.createBiquadFilter()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(118, ctx.currentTime)
        filter.type = 'lowpass'
        filter.frequency.setValueAtTime(220, ctx.currentTime)
        osc.connect(filter)
        filter.connect(master)
        osc.start()
        ambientSessions.set(win, { mode, ctx, osc, master })
        return true
      }

      // Soft pink-ish filtered noise buffer (2s loop) for Rain / Lo-Fi Tape hiss
      const length = Math.max(1, Math.floor((ctx.sampleRate || 44100) * 2))
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate || 44100)
      const data = buffer.getChannelData(0)
      let b0 = 0, b1 = 0, b2 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.997 * b0 + white * 0.029
        b1 = 0.985 * b1 + white * 0.032
        b2 = 0.950 * b2 + white * 0.048
        data[i] = (b0 + b1 + b2 + white * 0.05) * 0.45
      }
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true

      const filter = ctx.createBiquadFilter()
      filter.type = mode === 'rain' ? 'bandpass' : 'lowpass'
      filter.frequency.setValueAtTime(mode === 'rain' ? 780 : 1400, ctx.currentTime)
      if (mode === 'rain') filter.Q.setValueAtTime(0.65, ctx.currentTime)

      source.connect(filter)
      filter.connect(master)
      source.start()
      ambientSessions.set(win, { mode, ctx, source, master })
      return true
    } catch {
      return false
    }
  },
}
