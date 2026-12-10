import timeline from './intro-preview-data.json';
import scoreUrl from '../../docs/intro-audio/intro-preview.wav';
import {INTRO_TIMING, RELEASE_TIMING} from './intro-timeline';
import type {PrologueController} from './prologue';
import './intro-preview.css';

const step = 1 / 60;
const {cues: cueSheet, duration, land} = timeline;
const cueAt = (id: string) => cueSheet.find(cue => cue.id === id)!.seconds;
const start = cueAt('S0');
const charge = cueAt('S9');
const release = cueAt('S10');
const impact = release + RELEASE_TIMING.vacuum;
const rates = [.25, .5, 1, 2, 4];
const marks = [
  ...cueSheet,
  {id: 'Warp', seconds: start + INTRO_TIMING.warpStart, description: 'Stars stretch into warp'},
  {id: 'Ship', seconds: start + INTRO_TIMING.warpExit, description: 'Courier enters'},
  {id: 'Forge', seconds: start + INTRO_TIMING.firstLetter, description: 'Gold wake forms the letters'},
  {id: 'Hot', seconds: charge + INTRO_TIMING.chargeDuration, description: 'Full charge'},
  {id: 'Blast', seconds: impact, description: 'Impact and shockwave'},
  {id: 'Flight', seconds: release + RELEASE_TIMING.handoffStart, description: 'Debris begins blending into the star stream'},
  {id: 'Land', seconds: land, description: 'Shoulder camera reaches the clearing'},
].sort((a,b) => a.seconds - b.seconds);

export function createIntroPreview(host: HTMLElement, prologue: PrologueController, callbacks: {
  reset(): void;
  seek(): void;
  close(): void;
}, motionReduced: boolean) {
  const query = new URLSearchParams(location.search);
  const readNumber = (key: string, fallback: number) => {
    const value = query.get(key);
    return value?.trim() && Number.isFinite(Number(value)) ? Number(value) : fallback;
  };
  const clamp = (value: number) => Math.min(duration, Math.max(0, value));
  let time = clamp(readNumber('intro-t', 0));
  let rate = Math.min(4, Math.max(.25, readNumber('intro-speed', 1)));
  let playing = query.has('intro-speed') && !query.has('intro-t');
  let sound = false;
  let score: HTMLAudioElement | undefined;
  let frame = -1;
  let sampled = 0;
  let action = 0;
  const actions = [
    ...cueSheet.filter(cue => cue.id === 'S8').map((cue, index) => ({
      at: cue.seconds, run: () => prologue.previewStrike([0, 2, 6][index]),
    })),
    {at: charge, run: () => prologue.beginCharge(0, 0)},
    {at: release, run: () => prologue.endCharge()},
  ];
  // Anchor the flight steps to the same impact boundary as the offline cue sheet.
  // Frame positions inside either leg are independent of seek direction or replay speed.
  const poses = [0, start];
  for (let at = start + step; at < impact; at += step) poses.push(at);
  for (let index = 0; impact + index * step <= duration; index++) poses.push(impact + index * step);

  const panel = document.createElement('section');
  panel.className = 'intro-preview-panel';
  panel.setAttribute('aria-label', 'Intro timeline');
  const transport = document.createElement('div');
  transport.className = 'intro-preview-transport';
  const button = (label: string, activate: () => void) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = label;
    control.addEventListener('click', activate);
    transport.append(control);
    return control;
  };
  const playButton = button('Play', () => setPlaying(!playing));
  const timestamp = document.createElement('output');
  transport.append(timestamp);
  const speed = document.createElement('select');
  speed.setAttribute('aria-label', 'Playback speed');
  for (const value of [...new Set([...rates, rate])].sort((a,b) => a-b)) speed.add(new Option(`${value}×`, String(value)));
  speed.value = String(rate);
  speed.addEventListener('change', () => {
    rate = Number(speed.value);
    if (score) score.playbackRate = rate;
    refresh();
  });
  transport.append(speed);
  const audioButton = button('Enable soundtrack', () => {
    sound = !sound;
    if (sound && !score) {
      score = new Audio(scoreUrl);
      score.preload = 'none';
      score.preservesPitch = true;
      score.addEventListener('error', audioFailed);
    }
    if (score) {
      score.playbackRate = rate;
      score.currentTime = time;
    }
    setPlaying(sound || playing);
  });
  audioButton.disabled = motionReduced;
  if (motionReduced) audioButton.title = 'The exported soundtrack follows the standard-motion cut';
  const closeButton = button('Close', callbacks.close);
  closeButton.className = 'intro-preview-close';
  closeButton.title = 'Return to the entry gate';
  panel.append(transport);

  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = String(duration);
  range.step = '.01';
  range.setAttribute('aria-label', 'Intro time');
  range.addEventListener('input', () => seek(Number(range.value)));
  panel.append(range);

  const ticks = document.createElement('div');
  ticks.className = 'intro-preview-cues';
  const cueButtons = marks.map(mark => {
    const tick = document.createElement('button');
    tick.type = 'button';
    tick.textContent = mark.id;
    tick.title = `${mark.id} · ${mark.seconds.toFixed(2)}s · ${mark.description}`;
    tick.setAttribute('aria-label', tick.title);
    tick.dataset.cue = mark.id;
    tick.addEventListener('click', () => seek(mark.seconds));
    ticks.append(tick);
    return tick;
  });
  panel.append(ticks);
  let cueLayoutFrame = 0;
  let previousCueWidth = 0;
  const layoutCues = () => {
    const width = ticks.clientWidth;
    if (!width || width === previousCueWidth) return;
    previousCueWidth = width;
    const ends: number[] = [];
    const widths = cueButtons.map(tick => tick.offsetWidth);
    const rowHeight = Math.max(...cueButtons.map(tick => tick.offsetHeight)) + 2;
    for (const [index, tick] of cueButtons.entries()) {
      const halfWidth = widths[index] / 2;
      const x = Math.max(halfWidth, Math.min(width - halfWidth, marks[index].seconds / duration * width));
      const left = x - halfWidth;
      const free = ends.findIndex(end => end + 3 <= left);
      const row = free < 0 ? ends.length : free;
      ends[row] = x + halfWidth;
      tick.style.left = `${x}px`;
      tick.style.top = `${row * rowHeight}px`;
    }
    const height = `${ends.length * rowHeight}px`;
    if (ticks.style.height !== height) ticks.style.height = height;
  };
  const arrangeCues = new ResizeObserver(() => {
    cancelAnimationFrame(cueLayoutFrame);
    cueLayoutFrame = requestAnimationFrame(layoutCues);
  });
  arrangeCues.observe(ticks);

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    callbacks.close();
  }

  function refresh() {
    panel.dataset.time = time.toFixed(3);
    panel.dataset.playing = String(playing);
    panel.dataset.speed = String(rate);
    timestamp.value = `${time.toFixed(2)} / ${duration.toFixed(2)}s`;
    range.value = String(time);
    playButton.textContent = playing ? 'Pause' : 'Play';
    audioButton.textContent = sound ? 'Mute soundtrack' : 'Enable soundtrack';
    audioButton.setAttribute('aria-pressed', String(sound));
  }
  function audioFailed() {
    sound = false;
    audioButton.title = 'Soundtrack unavailable. Try reloading the page.';
    score?.pause();
    refresh();
  }
  function setPlaying(value: boolean) {
    if (value && time >= duration) seek(0);
    playing = value;
    if (sound && score && value) {
      score.playbackRate = rate;
      score.currentTime = time;
      void score.play().catch((error: DOMException) => {
        if (playing && sound && error.name !== 'AbortError') audioFailed();
      });
    } else score?.pause();
    refresh();
  }
  function seek(target: number) {
    setPlaying(false);
    time = clamp(target);
    if (sound && score) score.currentTime = time;
    callbacks.seek();
    refresh();
  }
  function stepTo(target: number) {
    // Run input events on their exact timestamp, between the fixed rendering steps.
    while (action < actions.length && actions[action].at <= target + 1e-7) {
      const next = actions[action++];
      if (next.at > sampled) prologue.update(next.at - sampled, next.at);
      sampled = next.at;
      next.run();
    }
    prologue.update(Math.max(0, target - Math.max(start, sampled)), target);
    sampled = target;
  }

  callbacks.reset();
  document.body.append(panel);
  document.addEventListener('keydown', closeOnEscape);
  host.dataset.introPreview = 'true';
  refresh();
  return {
    get time() { return time; },
    tick(delta: number) {
      if (playing) {
        time = clamp(sound && score ? score.currentTime : time + delta * rate);
        if (time >= duration) setPlaying(false);
      }
      if (time + 1e-7 < sampled) {
        frame = -1;
        sampled = action = 0;
        callbacks.reset();
      }
      const next = () => poses[frame + 1] ?? Infinity;
      while (next() <= time + 1e-7) stepTo(poses[++frame]);
      refresh();
    },
    togglePanel() { panel.hidden = !panel.hidden; },
    pause() { setPlaying(false); },
    dispose() {
      playing = sound = false;
      score?.removeEventListener('error', audioFailed);
      score?.pause();
      score?.removeAttribute('src');
      score?.load();
      document.removeEventListener('keydown', closeOnEscape);
      arrangeCues.disconnect();
      cancelAnimationFrame(cueLayoutFrame);
      panel.remove();
      delete host.dataset.introPreview;
    },
  };
}
