import type { MapId, SurfaceMaterial, WallbangMaterial, WeaponId } from './types';
import { listenerForward } from './spatialAudioMath';

import {
  generateSoftClipCurve,
  getFootstepAcousticProfile,
  getReloadFoleyEvents,
  getShellBounceSchedule,
  getWeaponAcousticProfile,
} from './audioSignatures';

/**
 * 100% Procedural Web Audio API tactical foley & acoustic engine.
 * Combines white/pink/brown noise buffers, analog-style soft-clipping, master
 * dynamics compression, biome convolver reverb, true HRTF 3D panning with elevation,
 * sidechain ducking (-8 dB on heavy combat), and weapon-class multi-layer synthesis.
 */
export class TacticalAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterClipper: WaveShaperNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private suppressionFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbReturnGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private shotClipCache = new Map<string, WaveShaperNode['curve']>();
  private muted = false;

  // Listener pose cache (world space). Sources are positioned relative to this point so
  // HRTF panners stay in sync even while the player strafes between gunshots.
  private listenerX = 0;
  private listenerY = 0;
  private listenerZ = 0;
  private listenerYaw = 0;
  private listenerPitch = 0;

  // Continuous ambient bed nodes
  private currentBiome: MapId | null = null;
  private ambientPaused = true;
  private ambientBaseGain = 0.08;
  private ambientNoiseSrc: AudioBufferSourceNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientDroneOsc: OscillatorNode | null = null;
  private ambientDroneGain: GainNode | null = null;

  // Adaptive combat music sequencer state (Neo-Göktürk D-minor pentatonic pulse)
  private musicEnabled = true;
  private musicStepAcc = 0;
  private musicStepIndex = 0;
  private musicIntensity = 0;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.currentBiome && !this.ambientNoiseSrc) {
        this.startAmbientNodes(this.currentBiome);
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.48;

      // Analog-style soft-clipper & glue compressor prevent harsh digital clipping during firefights
      this.masterClipper = this.ctx.createWaveShaper();
      this.masterClipper.curve = generateSoftClipCurve(1.25, 1024) as Float32Array<ArrayBuffer>;
      this.masterClipper.oversample = '2x';

      this.masterCompressor = this.ctx.createDynamicsCompressor();
      this.masterCompressor.threshold.value = -14;
      this.masterCompressor.knee.value = 18;
      this.masterCompressor.ratio.value = 4.2;
      this.masterCompressor.attack.value = 0.004;
      this.masterCompressor.release.value = 0.14;

      this.suppressionFilter = this.ctx.createBiquadFilter();
      this.suppressionFilter.type = 'lowpass';
      this.suppressionFilter.frequency.value = 20000;
      this.suppressionFilter.Q.value = 0.7;

      this.masterGain
        .connect(this.masterClipper)
        .connect(this.masterCompressor)
        .connect(this.suppressionFilter)
        .connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0.0001;
      this.ambientGain.connect(this.masterGain);

      // Procedural 3D Spatial Convolver Reverb bus (biome-specific impulse response)
      this.reverbNode = this.ctx.createConvolver();
      this.reverbReturnGain = this.ctx.createGain();
      this.reverbReturnGain.gain.value = 0.34;
      this.reverbNode.connect(this.reverbReturnGain).connect(this.masterGain);

      // Shared 2-second White, Pink (1/f), and Brown (1/f²) noise buffers for organic foley layers
      const sampleRate = this.ctx.sampleRate;
      const len = sampleRate * 2;
      const whiteBuf = this.ctx.createBuffer(1, len, sampleRate);
      const pinkBuf = this.ctx.createBuffer(1, len, sampleRate);
      const brownBuf = this.ctx.createBuffer(1, len, sampleRate);
      const white = whiteBuf.getChannelData(0);
      const pink = pinkBuf.getChannelData(0);
      const brown = brownBuf.getChannelData(0);

      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let lastBrown = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        white[i] = w;

        // Paul Kellet pink noise filter for warm organic gunfire body, cloth, wood, and wind
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        pink[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11));
        b6 = w * 0.115926;

        // Leaky brown noise integrator for sub-bass explosions, air pressure, and heavy rumble
        lastBrown = (lastBrown + 0.02 * w) / 1.02;
        brown[i] = Math.max(-1, Math.min(1, lastBrown * 3.4));
      }
      this.noiseBuffer = whiteBuf;
      this.pinkNoiseBuffer = pinkBuf;
      this.brownNoiseBuffer = brownBuf;
      this.rebuildBiomeReverb(this.currentBiome ?? 'silk_citadel');

      if (this.currentBiome) {
        this.startAmbientNodes(this.currentBiome);
      }
    } catch {
      // Headless or restricted audio environment
    }
  }

  /**
   * Generates a deterministic stereo acoustic Impulse Response tailored to each map biome:
   * - silk_citadel: Sandstone courtyard slapback reflections + warm 0.9s tail
   * - caspian_rig: Metallic deck early reflections + open maritime air tail (1.1s)
   * - orkhon_valley: High-altitude alpine canyon slap-echo + crisp 1.45s decay
   * - altai_vault: Dense subterranean concrete/steel chamber reverb (1.25s)
   */
  private rebuildBiomeReverb(mapId: MapId): void {
    if (!this.ctx || !this.reverbNode || !this.reverbReturnGain) return;
    const sr = this.ctx.sampleRate;
    const duration =
      mapId === 'orkhon_valley'
        ? 1.45
        : mapId === 'altai_vault'
        ? 1.25
        : mapId === 'caspian_rig'
        ? 1.05
        : 0.9;
    const decayPow =
      mapId === 'altai_vault' ? 2.1 : mapId === 'orkhon_valley' ? 2.6 : 3.0;
    const length = Math.floor(sr * duration);
    const ir = this.ctx.createBuffer(2, length, sr);

    const slapTimes =
      mapId === 'orkhon_valley'
        ? [0.065, 0.145, 0.27]
        : mapId === 'altai_vault'
        ? [0.018, 0.042, 0.075]
        : mapId === 'caspian_rig'
        ? [0.025, 0.085, 0.16]
        : [0.032, 0.078, 0.14];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      const damp = mapId === 'altai_vault' ? 0.42 : mapId === 'silk_citadel' ? 0.55 : 0.68;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decayPow);
        const raw = (Math.random() * 2 - 1) * env;
        lp = lp + damp * (raw - lp);
        data[i] = lp * 0.55;
      }
      // Inject distinct early wall/canyon slapback reflections
      for (let s = 0; s < slapTimes.length; s++) {
        const idx = Math.floor((slapTimes[s] + ch * 0.004) * sr);
        if (idx < length) {
          data[idx] += (0.55 - s * 0.14) * (ch === 0 ? 1 : -1);
        }
      }
    }

    this.reverbNode.buffer = ir;
    this.reverbReturnGain.gain.value =
      mapId === 'altai_vault' ? 0.42 : mapId === 'orkhon_valley' ? 0.38 : 0.32;
  }

  private sendToReverb(sourceNode: AudioNode, sendLevel: number): void {
    if (!this.ctx || !this.reverbNode || sendLevel <= 0.005) return;
    const wet = this.ctx.createGain();
    wet.gain.value = sendLevel;
    sourceNode.connect(wet).connect(this.reverbNode);
  }

  private getShotDriveCurve(drive: number): WaveShaperNode['curve'] {
    const key = drive.toFixed(2);
    let curve = this.shotClipCache.get(key);
    if (!curve) {
      curve = generateSoftClipCurve(drive, 512) as Float32Array<ArrayBuffer>;
      this.shotClipCache.set(key, curve);
    }
    return curve;
  }

  /** Plays a short filtered noise burst with random start offset so repeated foley never sounds identical. */
  private triggerNoiseBurst(
    buffer: AudioBuffer,
    startTime: number,
    dur: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    peakGain: number,
    dest: AudioNode,
    attackSec = 0.002
  ): GainNode | null {
    if (!this.ctx || dur <= 0.004 || peakGain <= 0.0005) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const maxOffset = Math.max(0, buffer.duration - dur - 0.05);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), startTime);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + dur);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0005, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(attackSec, dur * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + dur);

    src.connect(filter).connect(gain).connect(dest);
    src.start(startTime, offset, dur + 0.02);
    return gain;
  }

  /** Plays a short damped metallic modal ring (two close partials) for realistic steel/brass transients. */
  private triggerModalPing(
    startTime: number,
    freq1: number,
    freq2: number,
    dur: number,
    peakGain: number,
    dest: AudioNode
  ): void {
    if (!this.ctx || dur <= 0.004 || peakGain <= 0.0005) return;
    const pairs: Array<[number, number]> = [
      [freq1, peakGain],
      [freq2, peakGain * 0.42],
    ];
    for (const [f, amp] of pairs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(Math.max(60, f), startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(50, f * 0.92), startTime + dur);
      g.gain.setValueAtTime(0.0005, startTime);
      g.gain.linearRampToValueAtTime(amp, startTime + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0005, startTime + dur);
      osc.connect(g).connect(dest);
      osc.start(startTime);
      osc.stop(startTime + dur + 0.01);
    }
  }

  /**
   * Updates the cached listener pose (world space) and mirrors it onto the AudioContext
   * listener when the browser exposes positional listener params. Cheap enough to call
   * once per frame: no allocations beyond the parameter setters.
   */
  public updateListenerPose(
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch = 0
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.listenerX = x;
    this.listenerY = y;
    this.listenerZ = z;
    this.listenerYaw = Number.isFinite(yaw) ? yaw : 0;
    this.listenerPitch = Number.isFinite(pitch) ? pitch : 0;

    if (!this.ctx) return;
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;
    const fwd = listenerForward(this.listenerYaw, this.listenerPitch);
    // Browsers moved from the synchronous setter API to AudioParams (Safari kept the old one).
    const params = listener as unknown as {
      positionX?: AudioParam;
      positionY?: AudioParam;
      positionZ?: AudioParam;
      forwardX?: AudioParam;
      forwardY?: AudioParam;
      forwardZ?: AudioParam;
      setPosition?: (x: number, y: number, z: number) => void;
      setOrientation?: (
        fx: number,
        fy: number,
        fz: number,
        ux: number,
        uy: number,
        uz: number
      ) => void;
    };
    if (params.positionX && params.forwardX && params.positionY && params.positionZ && params.forwardY && params.forwardZ) {
      const tau = 0.02;
      params.positionX.setTargetAtTime(this.listenerX, now, tau);
      params.positionY.setTargetAtTime(this.listenerY, now, tau);
      params.positionZ.setTargetAtTime(this.listenerZ, now, tau);
      params.forwardX.setTargetAtTime(fwd.x, now, tau);
      params.forwardY.setTargetAtTime(fwd.y, now, tau);
      params.forwardZ.setTargetAtTime(fwd.z, now, tau);
    } else if (params.setPosition && params.setOrientation) {
      params.setPosition(this.listenerX, this.listenerY, this.listenerZ);
      params.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
  }

  /**
   * Builds a spatial output node for a source offset expressed relative to the listener
   * head (dx = east, dy = up, dz = south). Prefers a true HRTF PannerNode; falls back to a
   * StereoPannerNode (azimuth only) when createPanner is unavailable.
   *
   * The AudioContext listener is kept at the cached world pose, so panner coordinates are
   * lifted into world space here exactly once — no double offset when the player moves.
   *
   * `useDistanceModel=false` keeps the engine's hand-tuned inverse attenuation curve
   * authoritative by zeroing the panner's own rolloff while preserving HRTF directionality.
   */
  private createSpatialOutput(
    dx: number,
    dy: number,
    dz: number,
    useDistanceModel: boolean,
    refDistance = 3
  ): AudioNode | null {
    if (!this.ctx || !this.masterGain) return null;
    const now = this.ctx.currentTime;

    if (typeof this.ctx.createPanner === 'function') {
      try {
        const panner = this.ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = refDistance;
        panner.maxDistance = 68;
        panner.rolloffFactor = useDistanceModel ? 1 : 0;
        const worldX = this.listenerX + dx;
        const worldY = this.listenerY + dy;
        const worldZ = this.listenerZ + dz;
        const positional = panner as unknown as {
          positionX?: AudioParam;
          positionY?: AudioParam;
          positionZ?: AudioParam;
          setPosition?: (x: number, y: number, z: number) => void;
        };
        if (positional.positionX && positional.positionY && positional.positionZ) {
          positional.positionX.setValueAtTime(worldX, now);
          positional.positionY.setValueAtTime(worldY, now);
          positional.positionZ.setValueAtTime(worldZ, now);
        } else if (positional.setPosition) {
          positional.setPosition(worldX, worldY, worldZ);
        }
        panner.connect(this.masterGain);
        return panner;
      } catch {
        // Fall through to the stereo fallback below.
      }
    }

    // Fallback: azimuth-only stereo pan (the pre-HRTF behaviour).
    if (typeof this.ctx.createStereoPanner !== 'function') return this.masterGain;
    const dist = Math.max(0.001, Math.hypot(dx, dz));
    const rx = Math.cos(this.listenerYaw);
    const rz = -Math.sin(this.listenerYaw);
    const pan = Math.max(-1, Math.min(1, (dx * rx + dz * rz) / dist));
    const stereo = this.ctx.createStereoPanner();
    stereo.pan.setValueAtTime(pan, now);
    stereo.connect(this.masterGain);
    return stereo;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.48, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
  }

  /**
   * Advances the procedural Neo-Göktürk adaptive combat score (16th-note pulse).
   * Intensity 0..1 layers:
   * - stealth (>0.08): deep D1 sub pulse + sparse kopuz/dombra pentatonic plucks
   * - skirmish (>=0.34): driving frame-drum/snare groove + bass ostinato
   * - climax (>=0.66): full war-drum percussion + urgent octave tactical synth arpeggio
   */
  public updateCombatMusic(intensity: number, tempoBpm: number, dt: number): void {
    if (this.muted || !this.musicEnabled || !this.ctx || !this.masterGain || !this.noiseBuffer) {
      return;
    }
    if (this.ctx.state !== 'running') return;
    this.musicIntensity = this.musicIntensity + (intensity - this.musicIntensity) * Math.min(1, dt * 3.5);
    if (this.musicIntensity < 0.08) return;

    const stepSec = 60 / Math.max(85, Math.min(148, tempoBpm)) / 4; // 16th note
    this.musicStepAcc += dt;
    if (this.musicStepAcc < stepSec) return;
    this.musicStepAcc -= stepSec;

    const step = this.musicStepIndex % 16;
    this.musicStepIndex++;
    const now = this.ctx.currentTime;
    const lvl = this.musicIntensity;

    // 1. War-drum / Sub-bass heartbeat pulse on strong beats
    const isKickStep =
      step === 0 || step === 8 || (lvl >= 0.34 && (step === 6 || step === 14)) || (lvl >= 0.66 && step === 11);
    if (isKickStep) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(step === 0 ? 84 : 72, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
      const peak = (step === 0 ? 0.11 : 0.08) * (0.4 + lvl * 0.6);
      g.gain.setValueAtTime(peak, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    }

    // 2. D-minor pentatonic Kopuz/Dombra pluck ostinato (D3, F3, G3, A3, C4, D4)
    const kopuzPattern: Array<number | null> = [
      146.83, null, 220.0, null, 174.61, null, 196.0, 220.0,
      146.83, null, 261.63, null, 220.0, 196.0, 174.61, null,
    ];
    const pluckFreq = kopuzPattern[step];
    if (pluckFreq && (lvl >= 0.34 || step % 4 === 0)) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(pluckFreq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650 + lvl * 1450, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.16);
      filter.Q.value = 2.4;
      const peak = 0.042 * (0.45 + lvl * 0.55);
      g.gain.setValueAtTime(peak, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
      osc.connect(filter).connect(g).connect(this.masterGain);
      this.sendToReverb(g, 0.25);
      osc.start(now);
      osc.stop(now + 0.19);
    }

    // 3. Tactical Rim / Frame-Drum Snare layer (skirmish & climax)
    if (lvl >= 0.34 && (step === 4 || step === 12 || (lvl >= 0.66 && step === 15))) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(step === 15 ? 2400 : 1380, now);
      bp.Q.value = 2.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.055 * lvl, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      src.connect(bp).connect(g).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.095);
    }

    // 4. Climax High-Tension Synth Pulse (bomb planted / multi-kill / heavy firefight)
    if (lvl >= 0.66 && step % 2 === 0) {
      const arpNotes = [293.66, 349.23, 440.0, 523.25, 440.0, 392.0, 349.23, 329.63];
      const f = arpNotes[(step / 2) % arpNotes.length];
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.032 * lvl, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  public setAmbientBiome(mapId: MapId | null): void {
    this.currentBiome = mapId;
    if (!this.ctx || !this.ambientGain || !this.noiseBuffer) return;
    this.stopAmbientNodes();
    if (mapId) {
      this.rebuildBiomeReverb(mapId);
      this.startAmbientNodes(mapId);
    }
  }

  public setAmbientPaused(paused: boolean): void {
    this.ambientPaused = paused;
    if (!this.ctx || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const target = paused || !this.currentBiome ? 0.0001 : this.ambientBaseGain;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(target, now, 0.14);
  }

  private startAmbientNodes(mapId: MapId): void {
    if (!this.ctx || !this.ambientGain || !this.noiseBuffer) return;
    this.stopAmbientNodes();

    const noiseSrc = this.ctx.createBufferSource();
    // Use warm pink/brown noise for organic wind, surf, and subterranean rumble beds
    noiseSrc.buffer =
      mapId === 'altai_vault'
        ? (this.brownNoiseBuffer ?? this.noiseBuffer)
        : (this.pinkNoiseBuffer ?? this.noiseBuffer);
    noiseSrc.loop = true;

    const filter = this.ctx.createBiquadFilter();
    const droneOsc = this.ctx.createOscillator();
    const droneGain = this.ctx.createGain();

    if (mapId === 'silk_citadel') {
      // Warm dry steppe breeze
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 1.6;
      droneOsc.type = 'sine';
      droneOsc.frequency.value = 62;
      droneGain.gain.value = 0.06;
      this.ambientBaseGain = 0.075;
    } else if (mapId === 'caspian_rig') {
      // Offshore Caspian surf + low rig rumble
      filter.type = 'lowpass';
      filter.frequency.value = 460;
      filter.Q.value = 0.9;
      droneOsc.type = 'triangle';
      droneOsc.frequency.value = 48;
      droneGain.gain.value = 0.12;
      this.ambientBaseGain = 0.095;
    } else if (mapId === 'orkhon_valley') {
      // Crisp high-altitude alpine wind
      filter.type = 'bandpass';
      filter.frequency.value = 620;
      filter.Q.value = 2.4;
      droneOsc.type = 'sine';
      droneOsc.frequency.value = 74;
      droneGain.gain.value = 0.05;
      this.ambientBaseGain = 0.085;
    } else {
      // Altai Vault deep subterranean reactor hum + ventilation
      filter.type = 'lowpass';
      filter.frequency.value = 210;
      filter.Q.value = 1.2;
      droneOsc.type = 'sawtooth';
      droneOsc.frequency.value = 55;
      droneGain.gain.value = 0.16;
      this.ambientBaseGain = 0.09;
    }

    noiseSrc.connect(filter).connect(this.ambientGain);
    droneOsc.connect(droneGain).connect(this.ambientGain);

    noiseSrc.start();
    droneOsc.start();

    this.ambientNoiseSrc = noiseSrc;
    this.ambientFilter = filter;
    this.ambientDroneOsc = droneOsc;
    this.ambientDroneGain = droneGain;

    const now = this.ctx.currentTime;
    const target = this.ambientPaused ? 0.0001 : this.ambientBaseGain;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(target, now, 0.25);
  }

  private stopAmbientNodes(): void {
    try {
      this.ambientNoiseSrc?.stop();
      this.ambientNoiseSrc?.disconnect();
    } catch {
      // Already stopped
    }
    try {
      this.ambientFilter?.disconnect();
    } catch {
      // Ignore
    }
    try {
      this.ambientDroneOsc?.stop();
      this.ambientDroneOsc?.disconnect();
      this.ambientDroneGain?.disconnect();
    } catch {
      // Already stopped
    }
    this.ambientNoiseSrc = null;
    this.ambientFilter = null;
    this.ambientDroneOsc = null;
    this.ambientDroneGain = null;
  }

  private triggerSidechainDuck(): void {
    if (!this.ambientGain || !this.ctx || this.ambientPaused) return;
    const now = this.ctx.currentTime;
    // -8 dB ducking on ambient bed during explosions/gunfire
    const ducked = Math.max(0.005, this.ambientBaseGain * 0.38);
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setValueAtTime(ducked, now);
    this.ambientGain.gain.exponentialRampToValueAtTime(this.ambientBaseGain, now + 0.65);
  }

  public playGunshot(weaponId: WeaponId, suppressed: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pitchVar = 0.94 + Math.random() * 0.12;
    const profile = getWeaponAcousticProfile(weaponId, suppressed);
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;
    const brown = this.brownNoiseBuffer ?? pink;

    if (weaponId === 'kama') {
      // Crisp steel draw harmonic + air-slice blade whoosh
      this.triggerNoiseBurst(pink, now, 0.14, 'bandpass', 1850 * pitchVar, 460, 1.5, 0.28, this.masterGain, 0.014);
      this.triggerModalPing(now + 0.01, 2920 * pitchVar, 4640 * pitchVar, 0.09, 0.055, this.masterGain);
      return;
    }

    this.triggerSidechainDuck();

    // Shared saturated bus per shot gives authentic microphone crunch & cohesion
    const shotBus = this.ctx.createGain();
    shotBus.gain.value = 1.0;
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.getShotDriveCurve(profile.drive);
    shotBus.connect(shaper).connect(this.masterGain);

    // Layer 1: Supersonic muzzle whip/crack (very sharp 8-22ms high-pass transient)
    this.triggerNoiseBurst(
      this.noiseBuffer,
      now,
      profile.crackDur,
      'highpass',
      profile.crackFreq * pitchVar,
      Math.max(1200, profile.crackFreq * 0.55),
      0.7,
      profile.crackGain,
      shotBus,
      0.0008
    );

    // Layer 2: Chamber blast body (warm pink noise swept lowpass for true ballistic boom)
    const blastNode = this.triggerNoiseBurst(
      pink,
      now,
      profile.blastDur,
      suppressed ? 'bandpass' : 'lowpass',
      profile.blastCutoffStart * pitchVar,
      profile.blastCutoffEnd,
      suppressed ? 1.15 : 0.72,
      profile.blastGain,
      shotBus,
      0.0018
    );
    if (blastNode) {
      this.sendToReverb(blastNode, profile.reverbSend);
    }

    // Layer 3: Low-end chest pressure thump (brown rumble + fast pitch-drop sine)
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(profile.bodyFreqStart * pitchVar, now);
    sub.frequency.exponentialRampToValueAtTime(profile.bodyFreqEnd, now + profile.bodyDur);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(profile.bodyGain, now + 0.0025);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + profile.bodyDur + 0.02);
    sub.connect(subGain).connect(shotBus);
    sub.start(now);
    sub.stop(now + profile.bodyDur + 0.03);

    if (!suppressed) {
      this.triggerNoiseBurst(
        brown,
        now,
        profile.blastDur * 0.78,
        'lowpass',
        340,
        72,
        0.7,
        profile.bodyGain * 0.45,
        shotBus,
        0.004
      );
    }

    // Layer 4: Crisp mechanical bolt carrier clack + steel partial
    const boltAt = now + profile.boltDelay;
    this.triggerNoiseBurst(
      this.noiseBuffer,
      boltAt,
      0.026,
      'bandpass',
      profile.boltFreq * pitchVar,
      profile.boltFreq * 0.72,
      2.8,
      profile.boltGain,
      this.masterGain,
      0.0012
    );
    this.triggerModalPing(
      boltAt + 0.004,
      profile.boltFreq * 1.12 * pitchVar,
      profile.boltFreq * 1.88 * pitchVar,
      0.028,
      profile.boltGain * 0.24,
      this.masterGain
    );

    // Optional iconic secondary cycling foley (bolt-action sniper or pump shotgun)
    if (profile.actionCycle === 'pump') {
      const p0 = now + 0.24;
      this.triggerNoiseBurst(this.noiseBuffer, p0, 0.065, 'bandpass', 1550, 1080, 2.6, 0.12, this.masterGain, 0.004);
      this.triggerModalPing(p0 + 0.015, 2240, 3420, 0.032, 0.04, this.masterGain);
      this.triggerNoiseBurst(this.noiseBuffer, p0 + 0.11, 0.06, 'bandpass', 1240, 1880, 2.8, 0.14, this.masterGain, 0.003);
      this.triggerModalPing(p0 + 0.125, 1980, 3180, 0.036, 0.052, this.masterGain);
    } else if (profile.actionCycle === 'bolt') {
      const b0 = now + 0.32;
      this.triggerModalPing(b0, 2100, 3380, 0.035, 0.045, this.masterGain); // lift
      this.triggerNoiseBurst(this.noiseBuffer, b0 + 0.05, 0.095, 'bandpass', 1920, 1280, 3.0, 0.1, this.masterGain, 0.005); // pull back
      this.triggerNoiseBurst(this.noiseBuffer, b0 + 0.22, 0.08, 'bandpass', 1480, 2160, 2.9, 0.11, this.masterGain, 0.004); // push forward
      this.triggerModalPing(b0 + 0.29, 1780, 2940, 0.04, 0.055, this.masterGain); // lock down
    }
  }

  /**
   * True 3D HRTF + distance-attenuated multi-layer gunfire for enemies & autonomous turrets.
   * `dy` is the vertical offset between the muzzle and the listener's ear so shots fired
   * from catwalks / crates pan by elevation as well as azimuth.
   */
  public playSpatialGunshot(
    weaponId: WeaponId,
    suppressed: boolean,
    dx: number,
    dz: number,
    listenerYaw: number,
    dy = 0
  ): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const dist = Math.hypot(dx, dz);
    if (dist > 68) return;

    const now = this.ctx.currentTime;
    const atten = 1 / (1 + dist * 0.072);
    if (Number.isFinite(listenerYaw)) {
      this.listenerYaw = listenerYaw;
    }

    const dest: AudioNode = this.createSpatialOutput(dx, dy, dz, false) ?? this.masterGain;
    const profile = getWeaponAcousticProfile(weaponId, suppressed);
    const pitchVar = 0.9 + Math.random() * 0.2;
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;

    // Distance low-pass absorption: nearby shots crack sharply; distant shots boom warmly
    const airCut = Math.max(580, profile.blastCutoffStart - dist * 34);
    const bodyNode = this.triggerNoiseBurst(
      pink,
      now,
      profile.blastDur * (1 + Math.min(0.4, dist * 0.008)),
      suppressed ? 'bandpass' : 'lowpass',
      suppressed ? 1150 * pitchVar : airCut * pitchVar,
      Math.max(120, profile.blastCutoffEnd),
      suppressed ? 1.2 : 0.72,
      Math.max(0.01, profile.blastGain * 0.85 * atten),
      dest,
      0.002 + dist * 0.00025
    );
    if (bodyNode) {
      const wetSend = suppressed ? 0.1 : Math.min(0.88, 0.3 + dist * 0.012);
      this.sendToReverb(bodyNode, wetSend);
    }

    // Crisp near/mid-range crack layer (attenuates faster with distance than boom)
    if (dist < 36 && !suppressed) {
      const crackAtten = atten * (1 - dist / 40);
      this.triggerNoiseBurst(
        this.noiseBuffer,
        now,
        profile.crackDur,
        'highpass',
        Math.max(1400, profile.crackFreq * 0.85 - dist * 40),
        900,
        0.7,
        profile.crackGain * 0.65 * crackAtten,
        dest,
        0.001
      );
    }
  }

  public playFootstep(surface: SurfaceMaterial, mode: 'run' | 'slide'): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const p = getFootstepAcousticProfile(surface, mode);
    const jitter = 0.9 + Math.random() * 0.2;
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;

    // 1. Grounded boot-heel impact thump
    const heel = this.ctx.createOscillator();
    const hGain = this.ctx.createGain();
    heel.type = 'sine';
    heel.frequency.setValueAtTime(p.heelFreqStart * jitter, now);
    heel.frequency.exponentialRampToValueAtTime(p.heelFreqEnd, now + 0.065);
    hGain.gain.setValueAtTime(0.001, now);
    hGain.gain.linearRampToValueAtTime(p.heelGain, now + 0.003);
    hGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.075);
    heel.connect(hGain).connect(this.masterGain);
    heel.start(now);
    heel.stop(now + 0.085);

    // 2. Surface grit / scrape texture (double crunch on snow/sand/gravel/water)
    this.triggerNoiseBurst(
      surface === 'snow' || surface === 'stone' ? this.noiseBuffer : pink,
      now,
      p.gritDur,
      'bandpass',
      p.gritFreq * jitter,
      p.gritFreq * (mode === 'slide' ? 0.65 : 0.82),
      p.gritQ,
      p.gritGain,
      this.masterGain,
      mode === 'slide' ? 0.015 : 0.004
    );

    if (p.secondaryDelay > 0) {
      this.triggerNoiseBurst(
        pink,
        now + p.secondaryDelay,
        p.gritDur * 0.8,
        'bandpass',
        p.gritFreq * 1.18 * jitter,
        p.gritFreq * 0.72,
        p.gritQ * 0.85,
        p.gritGain * 0.72,
        this.masterGain,
        0.006
      );
    }

    // 3. Surface modal resonance (metal catwalk ring, hollow wood knock, water plop)
    if (p.ringFreq > 0 && p.ringGain > 0) {
      this.triggerModalPing(
        now,
        p.ringFreq * jitter,
        p.ringFreq * (surface === 'metal' ? 2.13 : 1.48) * jitter,
        surface === 'metal' ? 0.14 : 0.075,
        p.ringGain,
        this.masterGain
      );
    }

    // 4. Subtle tactical nylon / pouch gear rustle
    this.triggerNoiseBurst(
      pink,
      now + 0.01,
      0.075,
      'highpass',
      2200,
      1600,
      0.8,
      p.gearGain,
      this.masterGain,
      0.012
    );
  }

  public playHitmarker(headshot: boolean, kill: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Crisp primary confirmation ping
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 2050 : 940, now);
    if (kill) {
      osc.frequency.setValueAtTime(headshot ? 2620 : 1380, now + 0.042);
    }
    gain.gain.setValueAtTime(headshot ? 0.32 : 0.21, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kill ? 0.17 : 0.075));
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);

    // Tactile helmet/ceramic crunch on headshots
    if (headshot && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3400, now);
      hp.Q.value = 2.4;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.24, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      src.connect(hp).connect(cg).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.075);
    }

    // Deep sub-punch confirm on elimination
    if (kill) {
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(145, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.11);
      sg.gain.setValueAtTime(0.24, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      sub.connect(sg).connect(this.masterGain);
      sub.start(now);
      sub.stop(now + 0.13);
    }
  }

  public playWeaponDraw(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;
    // Layered Cordura sling / jacket rustle + crisp damped steel latch detent
    this.triggerNoiseBurst(pink, now, 0.15, 'bandpass', 920, 1780, 1.35, 0.11, this.masterGain, 0.025);
    this.triggerNoiseBurst(this.noiseBuffer, now + 0.09, 0.032, 'bandpass', 2450, 1380, 3.2, 0.12, this.masterGain, 0.002);
    this.triggerModalPing(now + 0.095, 1960, 3140, 0.045, 0.042, this.masterGain);
  }

  public playGrenadeBounce(distanceMeters: number): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.15, 1 / (1 + distanceMeters * 0.1));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1420 + Math.random() * 280, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.055);
    g.gain.setValueAtTime(0.16 * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playGrenadeWarningBeep(urgent: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 2280 : 1760, now);
    g.gain.setValueAtTime(urgent ? 0.11 : 0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playDamageTaken(armorBroken: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Visceral low thump
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(armorBroken ? 190 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.13);
    gain.gain.setValueAtTime(armorBroken ? 0.34 : 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);

    if (armorBroken) {
      // Ceramic plate shatter crisp burst
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2200, now);
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.24, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(filter).connect(sGain).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.24);
    }
  }

  public playImpact(wallMat: WallbangMaterial): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;
    if (wallMat === 'metal') {
      // Crisp steel spark crack + dual-partial ricochet Doppler whine
      const base = 1950 + Math.random() * 680;
      this.triggerNoiseBurst(this.noiseBuffer, now, 0.024, 'highpass', 3200, 1800, 1.4, 0.16, this.masterGain, 0.001);
      this.triggerModalPing(now, base, base * 1.57, 0.11, 0.085, this.masterGain);
      const whine = this.ctx.createOscillator();
      const wg = this.ctx.createGain();
      whine.type = 'sine';
      whine.frequency.setValueAtTime(base * 1.15, now + 0.006);
      whine.frequency.exponentialRampToValueAtTime(base * 0.44, now + 0.12);
      wg.gain.setValueAtTime(0.048, now + 0.006);
      wg.gain.exponentialRampToValueAtTime(0.0005, now + 0.13);
      whine.connect(wg).connect(this.masterGain);
      whine.start(now + 0.006);
      whine.stop(now + 0.14);
      return;
    }
    // Wood / stone: dense impact chunk thud + delayed scattered debris grains
    const center = wallMat === 'wood' ? 540 : 1480;
    this.triggerNoiseBurst(pink, now, 0.075, 'bandpass', center, center * 0.55, wallMat === 'wood' ? 1.4 : 2.1, 0.15, this.masterGain, 0.0015);
    this.triggerNoiseBurst(this.noiseBuffer, now + 0.018, 0.085, 'bandpass', center * 1.8, center * 0.9, 1.7, 0.075, this.masterGain, 0.008);
    if (wallMat === 'wood') {
      this.triggerModalPing(now, 240, 390, 0.06, 0.07, this.masterGain);
    }
  }

  public playEmptyClick(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Realistic dry-fire hammer/firing-pin snap (filtered transient + tight steel ping)
    this.triggerNoiseBurst(this.noiseBuffer, now, 0.022, 'bandpass', 2650, 1280, 3.4, 0.14, this.masterGain, 0.001);
    this.triggerModalPing(now, 1840, 3120, 0.026, 0.055, this.masterGain);
  }

  public playUiClick(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.035);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /**
   * 4-stage mechanical tactical reload foley synchronized with weapon-specific animation curves.
   * Uses filtered metallic scrapes, hollow polymer magwell thumps, and spring-loaded bolt locks.
   */
  public playReload(durationSec = 1.9, weaponId: WeaponId = 'mpt76x'): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const d = Math.max(0.6, durationSec);
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;
    const events = getReloadFoleyEvents(weaponId, d);

    for (const ev of events) {
      const t = now + ev.timeFrac * d;
      if (ev.kind === 'latch') {
        this.triggerNoiseBurst(this.noiseBuffer, t, ev.dur, 'bandpass', ev.freq, ev.freq * 0.62, 3.8, ev.gain, this.masterGain, 0.001);
        this.triggerModalPing(t, ev.freq * 0.85, ev.freq * 1.48, 0.026, ev.gain * 0.34, this.masterGain);
      } else if (ev.kind === 'slideOut') {
        // Hollow polymer/steel magazine scrape sliding down magwell
        this.triggerNoiseBurst(pink, t, ev.dur, 'bandpass', ev.freq, ev.freq * 0.68, 2.2, ev.gain, this.masterGain, 0.012);
        this.triggerNoiseBurst(this.noiseBuffer, t + 0.01, ev.dur * 0.7, 'highpass', 2400, 1400, 1.2, ev.gain * 0.3, this.masterGain, 0.01);
      } else if (ev.kind === 'magSeat') {
        // Solid polymer/metal slam thump + spring detent click
        const thump = this.ctx.createOscillator();
        const tg = this.ctx.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(195, t);
        thump.frequency.exponentialRampToValueAtTime(68, t + ev.dur);
        tg.gain.setValueAtTime(0.001, t);
        tg.gain.linearRampToValueAtTime(ev.gain * 0.85, t + 0.003);
        tg.gain.exponentialRampToValueAtTime(0.0005, t + ev.dur + 0.01);
        thump.connect(tg).connect(this.masterGain);
        thump.start(t);
        thump.stop(t + ev.dur + 0.02);

        this.triggerNoiseBurst(pink, t, ev.dur * 0.85, 'bandpass', ev.freq, ev.freq * 0.65, 2.4, ev.gain * 0.9, this.masterGain, 0.002);
        this.triggerModalPing(t + 0.008, 1780, 2940, 0.032, ev.gain * 0.25, this.masterGain);
      } else if (ev.kind === 'boltPull') {
        // Steel-on-steel receiver slide scrape
        this.triggerNoiseBurst(this.noiseBuffer, t, ev.dur, 'bandpass', ev.freq * 0.82, ev.freq * 1.18, 3.2, ev.gain, this.masterGain, 0.008);
        this.triggerModalPing(t + ev.dur * 0.65, ev.freq * 0.95, ev.freq * 1.62, 0.025, ev.gain * 0.22, this.masterGain);
      } else {
        // Heavy spring-driven bolt release slam forward into battery
        this.triggerNoiseBurst(this.noiseBuffer, t, ev.dur, 'bandpass', ev.freq, ev.freq * 0.56, 2.8, ev.gain * 1.1, this.masterGain, 0.0015);
        this.triggerModalPing(t, ev.freq * 0.92, ev.freq * 1.56, 0.042, ev.gain * 0.42, this.masterGain);
        this.triggerModalPing(t + 0.006, 860, 1420, 0.045, ev.gain * 0.22, this.masterGain);
      }
    }
  }

  /**
   * Decaying multi-bounce metallic brass casing pings tailored to ground surface.
   */
  public playShellClink(surface: SurfaceMaterial): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const bounces = getShellBounceSchedule(surface, Math.random());
    if (bounces.length === 0) return;
    const now = this.ctx.currentTime;
    for (const b of bounces) {
      this.triggerModalPing(
        now + b.timeOffset,
        b.freqPrimary,
        b.freqSecondary,
        b.dur,
        b.gain,
        this.masterGain
      );
    }
  }

  /**
   * Heavy boot & tactical gear landing thud scaled by vertical drop speed.
   */
  public playLanding(strength: number, surface: SurfaceMaterial): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.2, Math.min(1, strength));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    g.gain.setValueAtTime(0.22 * s, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
    this.playFootstep(surface, 'run');
  }

  /**
   * Stereo or HRTF panned supersonic bullet crack & Doppler whiz when enemy rounds narrowly miss the player.
   * Pass `offset` (world-axis delta from the listener's ear to the near-miss point) to place
   * the whiz in 3D; omit it to keep the legacy stereo-pan behaviour.
   */
  public playBulletWhiz(
    pan: number,
    intensity = 0.7,
    offset?: { dx: number; dy: number; dz: number }
  ): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    let dest: AudioNode;
    if (
      offset &&
      Number.isFinite(offset.dx) &&
      Number.isFinite(offset.dy) &&
      Number.isFinite(offset.dz) &&
      Math.hypot(offset.dx, offset.dy, offset.dz) > 0.05
    ) {
      dest = this.createSpatialOutput(offset.dx, offset.dy, offset.dz, false) ?? this.masterGain;
    } else {
      const clampedPan = Math.max(-1, Math.min(1, pan));
      const panner =
        typeof this.ctx.createStereoPanner === 'function' ? this.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(clampedPan, now);
        panner.connect(this.masterGain);
      }
      dest = panner ?? this.masterGain;
    }

    // Supersonic snap transient + swept Doppler air whip
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(3400 + Math.random() * 600, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.11);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.min(0.32, 0.24 * intensity), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter).connect(gain).connect(dest);
    src.start(now);
    src.stop(now + 0.13);
  }

  /**
   * Low-frequency biological double-thump (lub-dub) when player vitality is critical (< 30 HP).
   */
  public playHeartbeat(intensity = 0.6): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const beats = [
      { offset: 0, freq: 64, peak: 0.2 * intensity },
      { offset: 0.19, freq: 52, peak: 0.14 * intensity },
    ];
    for (const b of beats) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(b.freq, now + b.offset);
      osc.frequency.exponentialRampToValueAtTime(30, now + b.offset + 0.14);
      gain.gain.setValueAtTime(b.peak, now + b.offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + b.offset + 0.16);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now + b.offset);
      osc.stop(now + b.offset + 0.17);
    }
  }

  /**
   * Encrypted short-range tactical radio squawk when enemy squadmates relay contact.
   */
  public playRadioSquawk(pan: number): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const panner =
      typeof this.ctx.createStereoPanner === 'function' ? this.ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      panner.connect(this.masterGain);
    }
    const dest: AudioNode = panner ?? this.masterGain;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.setValueAtTime(1780, now + 0.03);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain).connect(dest);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playAbility(freqStart = 420, freqEnd = 960): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, now + 0.26);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playExplosion(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.triggerSidechainDuck();
    const now = this.ctx.currentTime;
    const pink = this.pinkNoiseBuffer ?? this.noiseBuffer;
    const brown = this.brownNoiseBuffer ?? pink;

    // 1. Supersonic pressure crack
    this.triggerNoiseBurst(this.noiseBuffer, now, 0.04, 'highpass', 2400, 720, 0.7, 0.42, this.masterGain, 0.001);

    // 2. Sub-bass concussive shockwave
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(108, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.72);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.56, now + 0.006);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.78);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.8);

    // 3. Heavy brown-noise blast roar into biome reverb
    const roar = this.triggerNoiseBurst(brown, now, 0.95, 'lowpass', 780, 58, 0.7, 0.65, this.masterGain, 0.004);
    if (roar) this.sendToReverb(roar, 0.86);

    // 4. Staggered tumbling debris rain tail
    for (let i = 0; i < 4; i++) {
      const dt = 0.08 + i * 0.11 + Math.random() * 0.07;
      this.triggerNoiseBurst(
        pink,
        now + dt,
        0.12 + Math.random() * 0.08,
        'bandpass',
        950 + Math.random() * 1400,
        420,
        1.8,
        0.095 * (1 - i * 0.18),
        this.masterGain,
        0.008
      );
    }
  }

  public playBombBeep(urgent: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(urgent ? 1680 : 1240, now);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playOutcomeSting(victory: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = victory ? [392, 493.88, 587.33, 783.99] : [330, 293.66, 246.94, 196];
    notes.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.11);
      gain.gain.setValueAtTime(0.16, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.25);
      osc.connect(gain).connect(this.masterGain!);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.27);
    });
  }

  public playSelectorClick(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Two-detent crisp metallic fire-selector switch foley
    this.triggerNoiseBurst(this.noiseBuffer, now, 0.018, 'bandpass', 2600, 1400, 3.6, 0.11, this.masterGain, 0.001);
    this.triggerModalPing(now, 2120, 3480, 0.022, 0.045, this.masterGain);
    this.triggerNoiseBurst(this.noiseBuffer, now + 0.028, 0.022, 'bandpass', 3200, 1750, 3.8, 0.13, this.masterGain, 0.001);
    this.triggerModalPing(now + 0.028, 2680, 4120, 0.026, 0.055, this.masterGain);
  }

  public playBreathCue(kind: 'inhale' | 'exhale'): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = kind === 'inhale' ? 0.24 : 0.34;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(kind === 'inhale' ? 680 : 920, now);
    filter.frequency.exponentialRampToValueAtTime(kind === 'inhale' ? 1150 : 420, now + dur);
    filter.Q.value = 2.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(kind === 'inhale' ? 0.055 : 0.075, now + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.03);
  }

  public setSuppressionMuffle(cutoffHz: number): void {
    if (!this.ctx || !this.suppressionFilter) return;
    const clamped = Math.max(900, Math.min(20000, cutoffHz));
    this.suppressionFilter.frequency.setTargetAtTime(clamped, this.ctx.currentTime, 0.08);
  }

  public playTacticalPing(isHostile: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = isHostile ? [1180, 1660] : [960, 1440];
    freqs.forEach((f, idx) => {
      const t0 = now + idx * 0.055;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = isHostile ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * (isHostile ? 0.92 : 1.06), t0 + 0.12);
      gain.gain.setValueAtTime(isHostile ? 0.16 : 0.12, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
      osc.connect(gain).connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.16);
    });
  }

  public playLowAmmoClick(ratioRemaining: number): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Rising hollow steel magazine follower resonance as mag approaches empty
    const pitchBoost = 1 + (1 - Math.max(0, Math.min(1, ratioRemaining))) * 0.45;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2400 * pitchBoost, now + 0.012);
    osc.frequency.exponentialRampToValueAtTime(1150 * pitchBoost, now + 0.055);
    gain.gain.setValueAtTime(0.11, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now + 0.012);
    osc.stop(now + 0.065);
  }

  public playFlashlightClick(on: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const f = on ? 3100 : 2350;
    this.triggerNoiseBurst(this.noiseBuffer, now, 0.018, 'bandpass', f, f * 0.55, 3.6, 0.12, this.masterGain, 0.001);
    this.triggerModalPing(now, f * 0.85, f * 1.4, 0.022, 0.04, this.masterGain);
  }

  public playMultiKillSting(tier: 'double' | 'triple' | 'quad' | 'ace'): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const chords: Record<typeof tier, number[]> = {
      double: [440, 659.25],
      triple: [493.88, 739.99, 987.77],
      quad: [523.25, 783.99, 1046.5],
      ace: [587.33, 880, 1174.66, 1760],
    };
    const notes = chords[tier];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.05;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.14, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
      osc.connect(gain).connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }

  public playLaserToggle(on: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(on ? 3200 : 2100, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 4150 : 1450, now + 0.028);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.036);
  }

  public playBarrelHiss(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3600, now);
    filter.frequency.exponentialRampToValueAtTime(5400, now + 0.42);
    filter.Q.value = 3.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.48);
  }

  public playBarrelExplosion(distanceMeters: number): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const atten = Math.max(0.18, 1 / (1 + Math.max(0, distanceMeters - 3) * 0.065));

    // Sub-bass shockwave boom
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    subGain.gain.setValueAtTime(0.55 * atten, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.75);

    // Distance-muffled broadband blast roar + reverb tail
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.max(420, 2900 - distanceMeters * 55), now);
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.95);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.46 * atten, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    noise.connect(lp).connect(nGain).connect(this.masterGain);
    this.sendToReverb(nGain, Math.min(0.65, 0.28 + distanceMeters * 0.015));
    noise.start(now);
    noise.stop(now + 1.08);
  }

  public playShieldRicochet(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const base = 2400 + Math.random() * 550;
    // Tungsten-on-ceramic crack + dual inharmonic armor plate clang
    this.triggerNoiseBurst(this.noiseBuffer, now, 0.032, 'highpass', 2800, 1400, 1.8, 0.18, this.masterGain, 0.001);
    this.triggerModalPing(now, base, base * 1.62, 0.15, 0.14, this.masterGain);
    this.triggerModalPing(now + 0.005, 840, 1340, 0.095, 0.09, this.masterGain);
  }

  public playShieldShatter(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Heavy steel-ceramic fracture burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2200, now);
    hp.frequency.exponentialRampToValueAtTime(620, now + 0.34);
    hp.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    src.connect(hp).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.38);

    // Low impact punch
    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    sGain.gain.setValueAtTime(0.34, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    sub.connect(sGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.28);
  }

  public playFinisherExecute(): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    // Razor Kama air whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(3600, now + 0.14);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.34);
    bp.Q.value = 2.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.28, now + 0.08);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    src.connect(bp).connect(nGain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.38);

    // Visceral impact bass drop + Göktürk steel ring at strike peak
    const strikeAt = now + 0.22;
    const sub = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, strikeAt);
    sub.frequency.exponentialRampToValueAtTime(30, strikeAt + 0.36);
    sGain.gain.setValueAtTime(0.45, strikeAt);
    sGain.gain.exponentialRampToValueAtTime(0.001, strikeAt + 0.38);
    sub.connect(sGain).connect(this.masterGain);
    sub.start(strikeAt);
    sub.stop(strikeAt + 0.4);

    const ring = this.ctx.createOscillator();
    const rGain = this.ctx.createGain();
    ring.type = 'triangle';
    ring.frequency.setValueAtTime(1480, strikeAt);
    ring.frequency.exponentialRampToValueAtTime(1120, strikeAt + 0.28);
    rGain.gain.setValueAtTime(0.14, strikeAt);
    rGain.gain.exponentialRampToValueAtTime(0.001, strikeAt + 0.3);
    ring.connect(rGain).connect(this.masterGain);
    ring.start(strikeAt);
    ring.stop(strikeAt + 0.32);
  }

  public playReflexFocus(entering: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    if (entering) {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.42);
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    } else {
      osc.frequency.setValueAtTime(84, now);
      osc.frequency.exponentialRampToValueAtTime(460, now + 0.24);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    }
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  public playStyleMedal(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [659.25, 987.77].forEach((freq, idx) => {
      const t0 = now + idx * 0.045;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.11, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      osc.connect(gain).connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  public dispose(): void {
    this.stopAmbientNodes();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
