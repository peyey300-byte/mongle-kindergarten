"use strict";

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  "cover", "start", "fullscreen", "reader", "spread", "artwork", "art", "counter", "narration", "reveal",
  "status", "questions", "question-title", "restart", "previous", "play", "replay", "next",
  "auto", "music", "effects", "volume",
].map((id) => [id, $(id)]));

const music = new Audio("public/audio/bgm.wav");
const backgroundLevel = .11;
music.loop = true;
music.preload = "auto";
const effects = new Audio();
const effectCues = {
  4: { file: "car", atEnd: true },
  11: { file: "block", next: "“우아,", lead: .24 },
  12: { file: "plate", next: "곰돌이들은", lead: .36 },
  13: { file: "bird", next: "“천천히", lead: .6 },
};
const artPrefetch = new Image();
const audioPrefetch = new Audio();
audioPrefetch.preload = "auto";
const holdDuration = 12_000;
const humanVoiceReady = pages.every((page) => {
  const recording = humanNarration[page.id];
  return typeof recording?.audio === "string" && recording.audio.trim() !== "" &&
    Array.isArray(recording.starts) && recording.starts.length === page.cues.length &&
    recording.starts.every((start, i, starts) => Number.isFinite(start) && start >= 0 &&
      (i === 0 || start >= starts[i - 1]));
});
if (humanVoiceReady) {
  for (const page of pages) {
    const { audio, starts } = humanNarration[page.id];
    page.audio = audio;
    page.cues = page.cues.map((cue, i) => ({ ...cue, start: starts[i] }));
    delete page.effectAt;
  }
}
// The focus follows the bear or group closest to the action in each painting.
const scenes = [
  [50, 67], [44, 67], [37, 51], [48, 60], [39, 60],
  [31, 58], [43, 61], [52, 40], [48, 60], [54, 59],
  [44, 50], [52, 52], [48, 60], [52, 56], [57, 62],
];
let index = 0;
let narration;
let state = "cover";
let words = [];
let lastVisible = 0;
let showWhole = false;
let effectPlayed = false;
let animation;
let holdTimer;
let remaining = holdDuration;
let deadline;
let fadeTimer;
let playAttempt = 0;

function applyVolume(musicLevel = backgroundLevel) {
  const level = Number(ui.volume.value);
  if (narration) narration.volume = level;
  music.volume = ui.music.checked ? level * musicLevel : 0;
  effects.volume = level * .38;
  music.muted = !ui.music.checked;
  effects.muted = !ui.effects.checked;
}

function playBackground() {
  applyVolume();
  if (ui.music.checked) music.play().catch(() => {});
}

function stopBackground() {
  clearInterval(fadeTimer);
  music.pause();
}

function fadeBackground() {
  clearInterval(fadeTimer);
  const started = performance.now();
  fadeTimer = setInterval(() => {
    const fraction = Math.max(0, 1 - (performance.now() - started) / 750);
    applyVolume(backgroundLevel * fraction);
    if (!fraction) stopBackground();
  }, 35);
}

function setState(next) {
  state = next;
  const active = ["playing", "holding", "loading"].includes(state);
  ui.spread.toggleAttribute("data-paused", ["paused", "holdPaused", "error"].includes(state));
  ui.play.textContent = state === "error" ? "다시 시도" : active ? "일시정지" : "재생";
  ui.play.disabled = state === "completed";
  ui.previous.disabled = index === 0;
  ui.next.disabled = index === pages.length - 1;
}

function paint(all = false) {
  const time = narration.currentTime;
  const count = all || showWhole ? words.length : pages[index].cues.filter(({ start }) => start <= time).length;
  if (count === lastVisible) return;
  words.forEach((word, i) => word.classList.toggle("pending", i >= count));
  lastVisible = count;
}

function soundEffect() {
  effectPlayed = true;
  if (!ui.effects.checked) return;
  effects.currentTime = 0;
  effects.play().catch(() => {});
}

function syncPlayback() {
  if (state !== "playing") return;
  paint();
  const page = pages[index];
  const effect = effectCues[page.id];
  if (effect?.next && !effectPlayed) {
    const cue = page.cues.find(({ text }) => text === effect.next);
    const start = page.effectAt ?? (cue ? cue.start - effect.lead : Infinity);
    if (narration.currentTime >= start) soundEffect();
  }
}

function frame() {
  if (state !== "playing") return;
  syncPlayback();
  animation = requestAnimationFrame(frame);
}

function complete() {
  setState("completed");
  fadeBackground();
  ui.questions.hidden = false;
  ui["question-title"].focus({ preventScroll: true });
}

function startHold() {
  clearTimeout(holdTimer);
  if (!ui.auto.checked) {
    setState("waiting");
    return;
  }
  setState("holding");
  deadline = performance.now() + remaining;
  holdTimer = setTimeout(() => showPage(index + 1, true), remaining);
}

function abortPage() {
  clearTimeout(holdTimer);
  cancelAnimationFrame(animation);
  if (narration) {
    narration.onended = null;
    narration.onerror = null;
    narration.ontimeupdate = null;
    narration.pause();
  }
  effects.pause();
}

function showFailure() {
  cancelAnimationFrame(animation);
  paint(true);
  setState("error");
  ui.status.textContent = "낭독을 불러오지 못했어요. 다시 시도하거나 글로 읽어 보세요.";
  ui.status.hidden = false;
  if (index === pages.length - 1) {
    fadeBackground();
    ui.questions.hidden = false;
  }
}

function activate() {
  if (state === "holdPaused" || state === "waiting") {
    playBackground();
    if (effectPlayed && ui.effects.checked && effects.currentTime > 0 && !effects.ended) {
      effects.play().catch(() => {});
    }
    if (state === "waiting" && !ui.auto.checked) {
      showPage(index, true);
      return;
    }
    startHold();
    return;
  }
  if (state === "error" || narration.error) {
    showPage(index, true);
    return;
  }
  const audio = narration;
  const attempt = ++playAttempt;
  setState("loading");
  playBackground();
  audio.play().then(() => {
    if (playAttempt !== attempt || narration !== audio || state !== "loading") return;
    ui.status.hidden = true;
    setState("playing");
    frame();
    const next = pages[index + 1];
    if (next) {
      artPrefetch.src = next.image;
      audioPrefetch.src = next.audio;
    }
  }).catch((error) => {
    if (playAttempt !== attempt || narration !== audio || state !== "loading") return;
    if (error.name === "NotAllowedError") {
      setState("paused");
      ui.status.textContent = "재생 버튼을 눌러 낭독을 시작해 주세요.";
      ui.status.hidden = false;
    } else {
      showFailure();
    }
  });
}

function showPage(next, play) {
  abortPage();
  clearInterval(fadeTimer);
  index = Math.max(0, Math.min(pages.length - 1, next));
  const page = pages[index];
  effectPlayed = false;
  const effect = effectCues[page.id];
  if (effect) effects.src = "public/audio/" + effect.file + ".wav";
  remaining = page.holdMs ?? holdDuration;
  ui.status.hidden = true;
  ui.questions.hidden = true;
  ui.art.src = page.image;
  ui.art.alt = page.alt;
  const [focusX, focusY] = scenes[index];
  ui.artwork.style.setProperty("--picture", "url('" + page.image + "')");
  ui.artwork.style.setProperty("--focus-x", focusX + "%");
  ui.artwork.style.setProperty("--focus-y", focusY + "%");
  ui.artwork.style.setProperty("--motion-duration", (5.2 + (index % 3) * .7) + "s");
  ui.counter.textContent = (index + 1) + " / " + pages.length + "쪽";
  words = page.cues.map(({ text }, i) => {
    const span = document.createElement("span");
    span.className = "pending";
    span.textContent = text + (i < page.cues.length - 1 ? " " : "");
    return span;
  });
  ui.narration.replaceChildren(...words);
  lastVisible = -1;
  narration = new Audio(page.audio);
  narration.preload = "auto";
  narration.onerror = showFailure;
  narration.ontimeupdate = syncPlayback;
  narration.onended = () => {
    cancelAnimationFrame(animation);
    paint(true);
    if (effect?.atEnd && !effectPlayed) soundEffect();
    if (index === pages.length - 1) complete();
    else startHold();
  };
  applyVolume();
  if (showWhole) paint(true);
  ui.spread.classList.remove("turn");
  void ui.spread.offsetWidth;
  ui.spread.classList.add("turn");
  setState("paused");
  if (play) activate();
}

function togglePlayback() {
  if (state === "holding") {
    remaining = Math.max(0, deadline - performance.now());
    clearTimeout(holdTimer);
    setState("holdPaused");
  } else if (state === "playing" || state === "loading") {
    narration.pause();
    cancelAnimationFrame(animation);
    setState("paused");
  } else {
    activate();
    if (state === "loading" && effectPlayed && ui.effects.checked &&
      effects.currentTime > 0 && !effects.ended) effects.play().catch(() => {});
    return;
  }
  stopBackground();
  effects.pause();
}

function move(delta) {
  const active = ["playing", "loading", "holding", "waiting"].includes(state);
  if (!active) stopBackground();
  showPage(index + delta, active);
}

ui.start.onclick = () => {
  ui.cover.hidden = true;
  ui.reader.hidden = false;
  showPage(0, true);
  ui.counter.focus({ preventScroll: true });
};
ui.previous.onclick = () => move(-1);
ui.next.onclick = () => move(1);
ui.play.onclick = togglePlayback;
ui.replay.onclick = () => showPage(index, true);
ui.restart.onclick = () => {
  music.currentTime = 0;
  showPage(0, true);
  ui.counter.focus({ preventScroll: true });
};
ui.auto.onchange = () => {
  if (state === "holding" && !ui.auto.checked) {
    remaining = Math.max(0, deadline - performance.now());
    clearTimeout(holdTimer);
    setState("waiting");
  } else if (state === "waiting" && ui.auto.checked) {
    startHold();
  }
};
ui.music.onchange = () => {
  applyVolume();
  if (ui.music.checked && ["playing", "loading", "holding", "waiting"].includes(state)) playBackground();
};
ui.effects.onchange = () => applyVolume();
ui.volume.oninput = () => applyVolume();
ui.reveal.onclick = () => {
  showWhole = !showWhole;
  ui.reveal.setAttribute("aria-pressed", String(showWhole));
  ui.reveal.textContent = showWhole ? "낭독에 맞춰 보기" : "전체 문장 보기";
  paint(["holding", "holdPaused", "waiting", "error", "completed"].includes(state));
};
if (document.fullscreenEnabled) {
  ui.fullscreen.hidden = false;
  ui.fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      ui.fullscreen.hidden = true;
    }
  };
  document.addEventListener("fullscreenchange", () => {
    ui.fullscreen.textContent = document.fullscreenElement ? "전체 화면 닫기" : "전체 화면";
  });
}
