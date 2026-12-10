/**
 * ORDER OF THE SIGNAL — Shared Morse Engine (v1.0)
 * Pure Web Audio API CW oscillator + visual signal lamp controller.
 * Zero external audio assets; mobile Safari/Chrome first-tap audio unlock built in.
 */

(function (window) {
  'use strict';

  const MORSE_MAP = {
    A: '.-',    B: '-...',  C: '-.-.',  D: '-..',   E: '.',
    F: '..-.',  G: '--.',   H: '....',  I: '..',    J: '.---',
    K: '-.-',   L: '.-..',  M: '--',    N: '-.',    O: '---',
    P: '.--.',  Q: '--.-',  R: '.-.',   S: '...',   T: '-',
    U: '..-',   V: '...-',  W: '.--',   X: '-..-',  Y: '-.--',
    Z: '--..',
    '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-',
    '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.'
  };

  const REVERSE_MAP = Object.fromEntries(
    Object.entries(MORSE_MAP).map(([char, code]) => [code, char])
  );

  class SignalTransceiver {
    constructor() {
      this.ctx = null;
      this.frequency = 620; // Crisp tactical CW sidetone (Hz)
      this.isPlaying = false;
      this.activeTimers = [];
      this.activeOscillators = [];
      this.lampElements = new Set();
    }

    /**
     * Unlocks Web Audio API safely on first user gesture (required on iOS/Android).
     */
    unlockAudio() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    /**
     * Register DOM elements that should flash amber/green during transmission.
     */
    registerLamp(el) {
      if (el) this.lampElements.add(el);
    }

    setLampState(lit, specificLamp = null) {
      const targets = specificLamp ? [specificLamp] : Array.from(this.lampElements);
      targets.forEach((lamp) => {
        if (!lamp) return;
        lamp.classList.toggle('is-lit', Boolean(lit));
      });
    }

    /**
     * Converts plain text to pretty typographic Morse (• and —)
     */
    textToPrettyMorse(text) {
      return text
        .toUpperCase()
        .trim()
        .split('')
        .map((ch) => {
          if (ch === ' ') return '/';
          const raw = MORSE_MAP[ch];
          if (!raw) return '';
          return raw.replace(/\./g, '•').replace(/-/g, '—');
        })
        .filter(Boolean)
        .join('   ');
    }

    /**
     * Converts plain text to standard dot/dash string
     */
    textToRawMorse(text) {
      return text
        .toUpperCase()
        .trim()
        .split('')
        .map((ch) => (ch === ' ' ? '/' : MORSE_MAP[ch] || ''))
        .filter(Boolean)
        .join(' ');
    }

    /**
     * Immediately halts any in-progress audio & lamp sequence.
     */
    stop() {
      this.activeTimers.forEach((id) => clearTimeout(id));
      this.activeTimers = [];

      this.activeOscillators.forEach((osc) => {
        try {
          osc.stop();
          osc.disconnect();
        } catch (_) {}
      });
      this.activeOscillators = [];
      this.isPlaying = false;
      this.setLampState(false);
    }

    /**
     * Plays a single tone burst with smooth attack/release envelope (no clicks).
     */
    playTone(durationMs, freq = this.frequency) {
      this.unlockAudio();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const durationSec = durationMs / 1000;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      // Soft 6ms ramp prevents harsh audio pops
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.006);
      gain.gain.setValueAtTime(0.22, Math.max(now + 0.007, now + durationSec - 0.008));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + durationSec + 0.01);
      this.activeOscillators.push(osc);
    }

    /**
     * Plays a plain text string OR raw Morse sequence ('.- -...') with audio + light.
     * @param {string} input - Plain English word/phrase or raw Morse characters
     * @param {object} options - { unitMs, lampEl, onComplete, isRawMorse }
     */
    transmit(input, options = {}) {
      this.stop();
      this.unlockAudio();

      const unit = options.unitMs || 85; // ~14 WPM Farnsworth-friendly beginner pace
      const dotMs = unit;
      const dashMs = unit * 3;
      const intraGapMs = unit;
      const letterGapMs = unit * 3;
      const wordGapMs = unit * 7;
      const lampEl = options.lampEl || null;

      const sequence = options.isRawMorse
        ? input.trim()
        : this.textToRawMorse(input);

      if (!sequence) return;

      this.isPlaying = true;
      let offsetMs = 30;

      for (let i = 0; i < sequence.length; i++) {
        const token = sequence[i];

        if (token === '.' || token === '•') {
          const start = offsetMs;
          const end = start + dotMs;
          this.activeTimers.push(
            setTimeout(() => {
              this.playTone(dotMs);
              this.setLampState(true, lampEl);
            }, start)
          );
          this.activeTimers.push(
            setTimeout(() => {
              this.setLampState(false, lampEl);
            }, end)
          );
          offsetMs = end + intraGapMs;
        } else if (token === '-' || token === '—') {
          const start = offsetMs;
          const end = start + dashMs;
          this.activeTimers.push(
            setTimeout(() => {
              this.playTone(dashMs);
              this.setLampState(true, lampEl);
            }, start)
          );
          this.activeTimers.push(
            setTimeout(() => {
              this.setLampState(false, lampEl);
            }, end)
          );
          offsetMs = end + intraGapMs;
        } else if (token === ' ') {
          offsetMs += letterGapMs;
        } else if (token === '/') {
          offsetMs += wordGapMs;
        }
      }

      this.activeTimers.push(
        setTimeout(() => {
          this.isPlaying = false;
          this.setLampState(false, lampEl);
          if (typeof options.onComplete === 'function') {
            options.onComplete();
          }
        }, offsetMs + 40)
      );
    }

    /**
     * Short tactical confirmation chime when a player cracks a code.
     */
    playSuccessChime() {
      this.unlockAudio();
      if (!this.ctx) return;
      this.playTone(80, 587.33); // D5
      setTimeout(() => this.playTone(140, 880), 95); // A5
    }

    /**
     * Low dull buzz on incorrect attempt.
     */
    playErrorBuzz() {
      this.unlockAudio();
      if (!this.ctx) return;
      this.playTone(180, 155);
    }
  }

  // Expose global singleton + dictionaries
  window.MorseEngine = {
    MAP: MORSE_MAP,
    REVERSE_MAP: REVERSE_MAP,
    transceiver: new SignalTransceiver()
  };

  // Unlock Web Audio on first touch or click anywhere on mobile
  const unlockOnce = () => {
    window.MorseEngine.transceiver.unlockAudio();
    window.removeEventListener('touchstart', unlockOnce);
    window.removeEventListener('click', unlockOnce);
  };
  window.addEventListener('touchstart', unlockOnce, { passive: true });
  window.addEventListener('click', unlockOnce);
})(window);
