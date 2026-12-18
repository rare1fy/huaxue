import type { RideEvent } from './ride';

// DuolaWorld audio — paths relative to GameAssets/Sounds.
// MP3 transcodes for the Web and WeChat. The pull uses an excerpt from IceScoop.
import scoop from './assets/sounds/lodge/scoop.mp3'; // LevelSounds/BGM_C1_S2.ogg 《阳光雪糕》
import sprint from './assets/sounds/slope/sprint.mp3'; // LevelSounds/BGM_C1_S4.ogg 《街头活力餐车》
import powder from './assets/sounds/powder.mp3'; // LevelSounds/SFX_COOK_6.ogg
import note0 from './assets/sounds/note0.mp3'; // UISounds/SFX_UI_CurrencyLand_1.ogg
import note1 from './assets/sounds/note1.mp3'; // UISounds/SFX_UI_CurrencyLand_2.ogg
import note2 from './assets/sounds/note2.mp3'; // UISounds/SFX_UI_CurrencyLand_3.ogg
import note3 from './assets/sounds/note3.mp3'; // UISounds/SFX_UI_CurrencyLand_4.ogg
import note4 from './assets/sounds/note4.mp3'; // UISounds/SFX_UI_SubmitOrder_1.ogg
import note5 from './assets/sounds/note5.mp3'; // UISounds/SFX_UI_Combo3.ogg
import gem from './assets/sounds/gem.mp3'; // UISounds/SFX_UI_DiamondFly_1.ogg
import magnet from './assets/sounds/magnet.mp3'; // UISounds/SFX_UI_Item.ogg
import chest from './assets/sounds/chest.mp3'; // UISounds/SFX_GIFT_OPEN.ogg
import reward from './assets/sounds/reward.mp3'; // UISounds/SFX_UI_RewardClaim.ogg
import trick from './assets/sounds/trick.mp3'; // UISounds/SFX_UI_IngredientUpgradeSuccessful.ogg
import error from './assets/sounds/error.mp3'; // UISounds/SFX_UI_ErrorTip_1.ogg
import stop from './assets/sounds/stop.mp3'; // UISounds/SFX_UI_LevelFailed.ogg
import revive from './assets/sounds/revive.mp3'; // UISounds/SFX_UI_UnlockFanfare.ogg
import finish from './assets/sounds/finish.mp3'; // UISounds/SFX_UI_LevelClearance.ogg
import click from './assets/sounds/click.mp3'; // UISounds/SFX_UI_BtnClick_1.ogg
import charge from './assets/sounds/charge.mp3'; // LevelSounds/SFX_COOK_OP_IceScoop.ogg (0.95–1.61s)
import launch from './assets/sounds/launch.mp3'; // LevelSounds/SFX_COOK_2.ogg
import jump from './assets/sounds/jump.mp3'; // UISounds/SFX_UI_PopupOpen_2.ogg
import ramp from './assets/sounds/ramp.mp3'; // UISounds/SFX_UI_PopupClose_2.ogg
import turn from './assets/sounds/turn.mp3'; // LevelSounds/SFX_COOK_12.ogg
import land from './assets/sounds/land.mp3'; // LevelSounds/SFX_COOK_Discard_1.ogg
import rocket from './assets/sounds/jet.mp3'; // LevelSounds/SFX_FIRED_1.ogg
import boost from './assets/sounds/boost.mp3'; // LevelSounds/SFX_COOK_DONE_WokToss_1.ogg
import crash from './assets/sounds/crash.mp3'; // LevelSounds/SFX_DROP_1.ogg

type Cue = RideEvent['kind'] | 'click' | 'turn' | 'charge' | 'error' | 'reward';
const cues = { gem, magnet, chest, reward, trick, error, stop, revive, finish, click,
  charge, launch, jump, ramp, turn, land, rocket, boost, crash };
const notes = [note0, note1, note2, note3, note4, note5];
const interval: Partial<Record<Cue, number>> = {
  coin: 82, click: 55, turn: 590, charge: 380, finish: 1600, reward: 650, trick: 300,
};
const volume: Record<Cue, number> = {
  click: .55, coin: .33, turn: .55, charge: .94, magnet: .75, finish: .31, reward: .56,
  gem: .20, chest: .54, trick: .47, error: .34, stop: .26, revive: .34, launch: .83,
  jump: .52, ramp: .74, land: .64, rocket: .80, boost: .65, crash: .82,
};
const MUSIC_VOLUME = .28;
const VOICES = 6;

interface LoopPlayer {
  volume: number;
  play(): void | Promise<void>;
  pause(): void;
}
interface Mixer {
  resume(): void;
  loop(src: string): LoopPlayer;
  effect(src: string, gain: number): void;
  stopEffects(): void;
}

interface MiniPlayer extends LoopPlayer {
  src: string;
  loop: boolean;
  stop(): void;
}
declare const wx: {
  createInnerAudioContext(): MiniPlayer;
  loadSubpackage(options: {name: string; success(): void; fail(): void}): void;
};

class MiniMixer implements Mixer {
  private readonly channels: MiniPlayer[] = [];
  private cursor = 0;
  resume() {}
  loop(src: string) {
    const player = wx.createInnerAudioContext();
    player.loop = true;
    player.src = src.replace(/^\.\//, '');
    return player;
  }
  effect(src: string, gain: number) {
    const i = this.cursor++ % VOICES;
    const channel = this.channels[i] ??= wx.createInnerAudioContext();
    if (channel.src) channel.stop();
    channel.volume = gain;
    channel.src = src.replace(/^\.\//, '');
    channel.play();
  }
  stopEffects() {
    for (const channel of this.channels) channel.stop();
  }
}

type Clip = { buffer: AudioBuffer; offset: number };
class WebMixer implements Mixer {
  private readonly ctx = new AudioContext();
  private readonly clips = new Map<string, Promise<Clip>>();
  private readonly voices = new Set<AudioBufferSourceNode>();
  private fxRequest = 0;

  resume() {
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  // Stream long tracks, so a switch need not retain two decoded stereo songs.
  // Use a gain control for browsers where element.volume is read-only.
  loop(src: string): LoopPlayer {
    const audio = new Audio(src.replace(/^data:application\/octet-stream;/, 'data:audio/mpeg;'));
    audio.loop = true;
    const gain = this.ctx.createGain();
    this.ctx.createMediaElementSource(audio).connect(gain).connect(this.ctx.destination);
    return {
      get volume() { return gain.gain.value; },
      set volume(value: number) { gain.gain.value = value; },
      play: () => audio.play(),
      pause: () => audio.pause(),
    };
  }

  private read(src: string): Promise<Clip> {
    let clip = this.clips.get(src);
    if (!clip) {
      // In development the URL points at Vite. In the standalone HTML it is
      // a local data URI, so the page plays offline after a gesture.
      clip = fetch(src).then(r => r.arrayBuffer()).then(data => this.ctx.decodeAudioData(data))
        .then(buffer => {
          // Skip up to 46 ms of MP3 padding and trim the
          // quiet lead on first decode so coin and impact sounds land on time.
          const samples = buffer.getChannelData(0);
          let i = 0;
          while (i < buffer.sampleRate * .046 && Math.abs(samples[i]) < .008) i++;
          return { buffer, offset: Math.max(0, i / buffer.sampleRate - .001) };
        });
      this.clips.set(src, clip);
      clip.catch(() => this.clips.delete(src));
    }
    return clip;
  }

  private voice(buffer: AudioBuffer, volume: number) {
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.buffer = buffer;
    source.connect(gain).connect(this.ctx.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.voices.delete(source);
    };
    return source;
  }

  effect(src: string, gain: number) {
    const id = this.fxRequest;
    this.read(src).then(({ buffer, offset }) => {
      if (id !== this.fxRequest) return;
      if (this.voices.size >= VOICES) {
        const oldest = this.voices.values().next().value!;
        oldest.stop();
        this.voices.delete(oldest);
      }
      const source = this.voice(buffer, gain);
      this.voices.add(source);
      source.start(0, offset);
    }).catch(() => {});
  }

  stopEffects() {
    this.fxRequest++;
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }
}

// All three loops share the game clock. No timer or queued download can
// restart playback after a pause or after the player switches off music.
class Loop {
  private player?: LoopPlayer;
  private gain = 0;
  private loading = false;
  private retry = 0;
  private ready: boolean;

  constructor(private mixer: Mixer, private src: string, private pack?: string) {
    this.ready = !pack || !(mixer instanceof MiniMixer);
  }

  prepare(now: number) {
    if (!this.ready && !this.loading && now >= this.retry) {
      this.loading = true;
      const fail = () => { this.loading = false; this.retry = Date.now() + 5000; };
      try {
        wx.loadSubpackage({ name: this.pack!, success: () => { this.ready = true; }, fail });
      } catch { fail(); }
    }
    return this.ready;
  }

  fade(target: number, step: number) {
    if (this.gain === target) return;
    const gain = this.gain + Math.max(-step, Math.min(step, target - this.gain));
    if (gain <= 0) {
      this.player?.pause();
    } else {
      const player = this.player ??= this.mixer.loop(this.src);
      player.volume = gain;
      if (this.gain === 0) player.play()?.catch(() => { this.gain = 0; });
    }
    this.gain = gain;
  }
}

export class Sound {
  private mixer?: Mixer;
  private lobby?: Loop;
  private slope?: Loop;
  private wind?: Loop;
  private effects = true;
  private music = true;
  private active = true;
  private riding = false;
  private speed = 0;
  private lastSync = 0;
  private note = 0;
  private last: Partial<Record<Cue, number>> = {};

  unlock(): void {
    try {
      if (!this.mixer) {
        this.mixer = typeof wx !== 'undefined' && typeof wx.createInnerAudioContext === 'function'
          ? new MiniMixer() : new WebMixer();
        this.lobby = new Loop(this.mixer, scoop, 'lodge');
        this.slope = new Loop(this.mixer, sprint, 'slope');
        this.wind = new Loop(this.mixer, powder);
      }
      this.mixer.resume();
      this.sync();
    } catch { /* A device without audio still allows play. */ }
  }

  set(sound: boolean, music: boolean, active: boolean, riding = false, speed = 0): void {
    const stop = this.effects && this.active && (!sound || !active);
    const resume = active && !this.active;
    this.effects = sound;
    this.music = music;
    this.active = active;
    this.riding = riding;
    this.speed = speed;
    if (!this.mixer) return;
    try {
      if (stop) this.mixer.stopEffects();
      if (resume) this.mixer.resume();
      this.sync();
    } catch { /* The mini-game host can interrupt playback on backgrounding. */ }
  }

  private sync() {
    const now = Date.now();
    const dt = Math.max(1, Math.min(60, now - this.lastSync)) / 1000;
    this.lastSync = now;
    if (this.effects && this.active) {
      this.wind!.fade(.36 * Math.max(0, Math.min(1, this.speed / 36)), dt * 1.35);
    } else this.wind!.fade(0, 1);
    if (!this.music || !this.active) {
      this.lobby!.fade(0, 1);
      this.slope!.fade(0, 1);
      return;
    }
    // Keep the old song audible during a slow first subpackage download.
    const next = this.riding ? this.slope! : this.lobby!;
    const old = this.riding ? this.lobby! : this.slope!;
    if (next.prepare(now)) {
      next.fade(MUSIC_VOLUME, dt * .45);
      old.fade(0, dt * .45);
    }
  }

  play(kind: Cue): void {
    if (!this.mixer || !this.effects || !this.active) return;
    const now = Date.now();
    const elapsed = now - (this.last[kind] ?? -Infinity);
    if (elapsed >= 0 && elapsed < (interval[kind] ?? 150)) return;
    this.last[kind] = now;
    if (kind === 'coin' && elapsed > 800) this.note = 0;
    const i = kind === 'coin' ? this.note++ % notes.length : 0;
    const src = kind === 'coin' ? notes[i] : cues[kind];
    const gain = volume[kind] * (i === 5 ? .58 : i === 4 ? .8 : 1);
    try { this.mixer.effect(src, gain); } catch { /* Device busy. */ }
  }
}
