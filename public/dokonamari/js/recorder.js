// Microphone capture with a simple voice-activity detector.
//
// The mic stays open for the whole round. For each word the app calls
// listen(); the detector waits for sound to start, records until it has been
// quiet for a while, and hands back the raw samples (with a little lead-in so
// soft opening consonants such as "th" and "f" are not cut off).

const BLOCK_MS = 10;
const PREROLL_MS = 320;
const HANG_MS = 620; // silence that ends a word (longer than any stop closure)
const TAIL_MS = 260;
const MAX_MS = 3600;
const MIN_LOUD_MS = 90;

export class Mic {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.node = null;
    this.sampleRate = 48000;
    this.block = 480;
    this.carry = new Float32Array(0);
    this.ring = [];
    this.floor = -70;
    this.warm = [];
    this.state = 'idle'; // idle | armed | speech
    this.job = null;
    this.onLevel = null; // (0..1) for the meter
  }

  /** Ask for the microphone. Throws an Error whose .code is denied | missing | insecure. */
  async open() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error('insecure');
      err.code = window.isSecureContext ? 'missing' : 'insecure';
      throw err;
    }
    try {
      // Phone-call clean-up (noise suppression, auto gain) erases exactly the
      // faint consonant noises we want to measure, so ask for the raw signal.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
    } catch (e) {
      const err = new Error('mic');
      err.code = e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') ? 'missing' : 'denied';
      throw err;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.sampleRate = this.ctx.sampleRate;
    this.block = Math.round((this.sampleRate * BLOCK_MS) / 1000);
    const src = this.ctx.createMediaStreamSource(this.stream);
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    mute.connect(this.ctx.destination);
    try {
      await this.ctx.audioWorklet.addModule(new URL('./tap-worklet.js', import.meta.url));
      this.node = new AudioWorkletNode(this.ctx, 'tap');
      this.node.port.onmessage = (e) => this._feed(e.data);
    } catch (e) {
      // Older browsers: fall back to the deprecated but universal processor node.
      this.node = this.ctx.createScriptProcessor(2048, 1, 1);
      this.node.onaudioprocess = (ev) => this._feed(ev.inputBuffer.getChannelData(0));
    }
    src.connect(this.node);
    this.node.connect(mute);
  }

  close() {
    this.cancel();
    try { if (this.node) this.node.disconnect(); } catch (e) { /* already gone */ }
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close();
    this.ctx = null; this.stream = null; this.node = null;
  }

  /** Resolve with { samples, sampleRate } for the next spoken word. */
  listen({ onStart } = {}) {
    this.cancel();
    return new Promise((resolve, reject) => {
      this.job = { resolve, reject, onStart, blocks: [], loud: 0, quiet: 0, total: 0 };
      this.state = 'armed';
    });
  }

  cancel() {
    if (this.job) {
      const j = this.job;
      this.job = null;
      this.state = 'idle';
      j.reject(new Error('cancelled'));
    }
  }

  _feed(chunk) {
    // Re-block whatever size arrives into exact 10 ms blocks.
    let data = chunk;
    if (this.carry.length) {
      data = new Float32Array(this.carry.length + chunk.length);
      data.set(this.carry, 0);
      data.set(chunk, this.carry.length);
    }
    let o = 0;
    for (; o + this.block <= data.length; o += this.block) this._block(data.slice(o, o + this.block));
    this.carry = data.slice(o);
  }

  _block(b) {
    let p = 0;
    for (let i = 0; i < b.length; i++) p += b[i] * b[i];
    const db = 10 * Math.log10(p / b.length + 1e-10);

    // Room-noise estimate: the first moments set it, then it follows quiet
    // stretches down quickly and creeps up slowly.
    if (this.warm.length < 25) {
      this.warm.push(db);
      const s = this.warm.slice().sort((x, y) => x - y);
      this.floor = s[Math.floor(s.length * 0.3)];
    } else if (this.state !== 'speech') {
      this.floor = db < this.floor ? db : Math.min(this.floor + 0.04, db);
    }
    const on = Math.max(this.floor + 14, -55);
    const off = on - 5;
    if (this.onLevel) this.onLevel(Math.max(0, Math.min(1, (db - on + 8) / 40)));

    const j = this.job;
    if (this.state === 'speech' && j) {
      j.blocks.push(b);
      j.total += BLOCK_MS;
      if (db > off) { j.loud += BLOCK_MS; j.quiet = 0; } else j.quiet += BLOCK_MS;
      if (j.quiet >= HANG_MS || j.total >= MAX_MS) {
        if (j.loud < MIN_LOUD_MS) {
          // A click or a bump, not a word: keep waiting.
          j.blocks = []; j.loud = 0; j.quiet = 0; j.total = 0; j.run = 0;
          this.state = 'armed';
          return;
        }
        const drop = Math.max(0, Math.round((j.quiet - TAIL_MS) / BLOCK_MS));
        const keep = j.blocks.slice(0, j.blocks.length - drop);
        const out = new Float32Array(keep.length * this.block);
        keep.forEach((blk, i) => out.set(blk, i * this.block));
        this.job = null;
        this.state = 'idle';
        j.resolve({ samples: out, sampleRate: this.sampleRate });
      }
      return;
    }

    this.ring.push(b);
    if (this.ring.length > PREROLL_MS / BLOCK_MS) this.ring.shift();
    if (this.state === 'armed' && j) {
      j.run = db > on ? (j.run || 0) + 1 : 0;
      if (j.run >= 3) {
        j.blocks = this.ring.slice();
        j.total = j.blocks.length * BLOCK_MS;
        j.loud = 3 * BLOCK_MS;
        j.quiet = 0;
        this.ring = [];
        this.state = 'speech';
        if (j.onStart) j.onStart();
      }
    }
  }
}
