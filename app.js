const DEFAULT_PRESETS = {
  max: {
    hangTime: 10,
    restTime: 120,
    sets: 6,
  },
  repeater: {
    hangTime: 7,
    shortRestTime: 3,
    reps: 6,
    sets: 5,
    longRestTime: 150,
  },
};

const STORAGE_KEY = "hangboard_presets_v1";

const state = {
  mode: null,
  phase: "idle",
  setIndex: 1,
  repIndex: 1,
  remainingMs: 0,
  durationMs: 0,
  running: false,
  timerId: null,
  lastTick: null,
  lastSecondBeep: null,
};

let presets = loadPresets();
let audioContext = null;

const elements = {
  home: document.getElementById("home-screen"),
  timer: document.getElementById("timer-screen"),
  complete: document.getElementById("complete-screen"),
  phase: document.getElementById("phase-label"),
  countdown: document.getElementById("countdown"),
  setProgress: document.getElementById("set-progress"),
  repProgress: document.getElementById("rep-progress"),
  startBtn: document.getElementById("start-btn"),
  pause: document.getElementById("pause-btn"),
  resume: document.getElementById("resume-btn"),
  end: document.getElementById("end-btn"),
  restartRep: document.getElementById("restart-rep"),
  restartSet: document.getElementById("restart-set"),
  restartWorkout: document.getElementById("restart-workout"),
  backHome: document.getElementById("back-home"),
  summaryMax: document.getElementById("summary-max"),
  summaryRepeater: document.getElementById("summary-repeater"),
  settingsSheet: document.getElementById("settings-sheet"),
  openSettings: document.getElementById("open-settings"),
  closeSettings: document.getElementById("close-settings"),
  saveSettings: document.getElementById("save-settings"),
  resetSettings: document.getElementById("reset-settings"),
  maxHang: document.getElementById("max-hang"),
  maxRest: document.getElementById("max-rest"),
  maxSets: document.getElementById("max-sets"),
  repHang: document.getElementById("rep-hang"),
  repRest: document.getElementById("rep-rest"),
  repReps: document.getElementById("rep-reps"),
  repSets: document.getElementById("rep-sets"),
  repLongRest: document.getElementById("rep-long-rest"),
};

function loadPresets() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      return { ...DEFAULT_PRESETS, ...JSON.parse(saved) };
    }
  } catch (error) {
    console.warn("Failed to load presets", error);
  }
  return { ...DEFAULT_PRESETS };
}

function savePresets() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
}

function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return String(secs).padStart(2, "0");
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function updateSummary() {
  const max = presets.max;
  elements.summaryMax.textContent = `${max.sets} sets · ${max.hangTime}s hang · ${formatTime(max.restTime)} rest`;

  const rep = presets.repeater;
  elements.summaryRepeater.textContent = `${rep.sets} sets · ${rep.reps} reps · ${rep.hangTime}s/${rep.shortRestTime}s · ${formatTime(rep.longRestTime)} rest`;
}

function openSettings() {
  elements.settingsSheet.classList.remove("hidden");
  fillSettingsFields();
}

function closeSettings() {
  elements.settingsSheet.classList.add("hidden");
}

function fillSettingsFields() {
  elements.maxHang.value = presets.max.hangTime;
  elements.maxRest.value = presets.max.restTime;
  elements.maxSets.value = presets.max.sets;

  elements.repHang.value = presets.repeater.hangTime;
  elements.repRest.value = presets.repeater.shortRestTime;
  elements.repReps.value = presets.repeater.reps;
  elements.repSets.value = presets.repeater.sets;
  elements.repLongRest.value = presets.repeater.longRestTime;
}

function applySettings() {
  presets = {
    max: {
      hangTime: clampNumber(elements.maxHang.value, 1, 90),
      restTime: clampNumber(elements.maxRest.value, 10, 600),
      sets: clampNumber(elements.maxSets.value, 1, 20),
    },
    repeater: {
      hangTime: clampNumber(elements.repHang.value, 1, 30),
      shortRestTime: clampNumber(elements.repRest.value, 1, 30),
      reps: clampNumber(elements.repReps.value, 1, 20),
      sets: clampNumber(elements.repSets.value, 1, 20),
      longRestTime: clampNumber(elements.repLongRest.value, 30, 600),
    },
  };
  savePresets();
  updateSummary();
}

function resetSettings() {
  presets = { ...DEFAULT_PRESETS };
  savePresets();
  fillSettingsFields();
  updateSummary();
}

function clampNumber(value, min, max) {
  const parsed = Number(value);
  if (Number.isNaN(parsed)) return min;
  return Math.min(Math.max(parsed, min), max);
}

function showScreen(target) {
  elements.home.classList.add("hidden");
  elements.timer.classList.add("hidden");
  elements.complete.classList.add("hidden");
  target.classList.remove("hidden");
}

function startWorkout(mode) {
  state.mode = mode;
  state.phase = "idle";
  state.setIndex = 1;
  state.repIndex = 1;
  state.running = false;
  state.remainingMs = 0;
  state.durationMs = 0;
  state.lastSecondBeep = null;
  showScreen(elements.timer);
  showStartButton(true);
  updateControls();
  updateTimerUI();
}

function beginCountdown() {
  state.running = true;
  showStartButton(false);
  setupPhase("countdown");
  updateControls();
  requestAnimationFrame(tick);
}

function setupPhase(phase) {
  state.phase = phase;
  const duration = getPhaseDuration(phase);
  state.durationMs = duration * 1000;
  state.remainingMs = state.durationMs;
  state.lastTick = performance.now();
  state.lastSecondBeep = null;
  updateTimerUI();
}

function getPhaseDuration(phase) {
  if (phase === "countdown") return 10;
  if (state.mode === "max") {
    if (phase === "hang") return presets.max.hangTime;
    return presets.max.restTime;
  }

  if (phase === "hang") return presets.repeater.hangTime;
  if (phase === "short-rest") return presets.repeater.shortRestTime;
  return presets.repeater.longRestTime;
}

function updateTimerUI() {
  elements.phase.textContent = phaseLabel(state.phase);
  const secondsLeft = Math.max(0, Math.ceil(state.remainingMs / 1000));
  elements.countdown.textContent = formatTime(secondsLeft);
  elements.setProgress.textContent = `Set ${state.setIndex} / ${getTotalSets()}`;
  if (state.mode === "repeater") {
    elements.repProgress.classList.remove("muted");
    elements.repProgress.textContent = `Rep ${state.repIndex} / ${presets.repeater.reps}`;
  } else {
    elements.repProgress.classList.add("muted");
    elements.repProgress.textContent = "Rep 1 / 1";
  }
}

function phaseLabel(phase) {
  if (phase === "idle") return "READY";
  if (phase === "countdown") return "GET READY";
  if (phase === "hang") return "HANG";
  if (phase === "short-rest") return "REST";
  if (phase === "long-rest") return "REST";
  return "READY";
}

function getTotalSets() {
  return state.mode === "max" ? presets.max.sets : presets.repeater.sets;
}

function tick() {
  if (!state.running) return;
  const now = performance.now();
  const delta = now - state.lastTick;
  state.remainingMs -= delta;
  state.lastTick = now;

  if (state.remainingMs <= 0) {
    advancePhase();
  } else {
    updateTimerUI();
  }

  const secondsLeft = Math.max(0, Math.ceil(state.remainingMs / 1000));
  if (secondsLeft > 0 && secondsLeft <= 3 && secondsLeft !== state.lastSecondBeep) {
    state.lastSecondBeep = secondsLeft;
    beepCountdown(secondsLeft);
  }

  state.timerId = requestAnimationFrame(tick);
}

function advancePhase() {
  if (state.phase === "countdown") {
    buzz("go");
    setupPhase("hang");
    updateTimerUI();
    return;
  }
  if (state.mode === "max") {
    if (state.phase === "hang") {
      buzz("end");
      if (state.setIndex >= presets.max.sets) {
        completeWorkout();
        return;
      }
      setupPhase("long-rest");
      buzz("rest");
    } else {
      state.setIndex += 1;
      setupPhase("hang");
      buzz("start");
    }
  } else {
    if (state.phase === "hang") {
      buzz("end");
      if (state.repIndex >= presets.repeater.reps) {
        if (state.setIndex >= presets.repeater.sets) {
          completeWorkout();
          return;
        }
        setupPhase("long-rest");
        buzz("rest");
      } else {
        setupPhase("short-rest");
        buzz("rest");
      }
    } else if (state.phase === "short-rest") {
      state.repIndex += 1;
      setupPhase("hang");
      buzz("start");
    } else {
      state.setIndex += 1;
      state.repIndex = 1;
      setupPhase("hang");
      buzz("start");
    }
  }
  updateTimerUI();
}

function pauseTimer() {
  state.running = false;
  updateControls();
}

function resumeTimer() {
  if (state.running) return;
  state.running = true;
  state.lastTick = performance.now();
  updateControls();
  requestAnimationFrame(tick);
}

function restartRep() {
  if (state.mode === "max") {
    setupPhase("hang");
  } else {
    if (state.phase !== "hang") {
      state.phase = "hang";
    }
    setupPhase("hang");
  }
  buzz("start");
}

function restartSet() {
  state.repIndex = 1;
  setupPhase("hang");
  buzz("start");
}

function endWorkout() {
  stopTimer();
  showScreen(elements.home);
}

function completeWorkout() {
  stopTimer();
  showScreen(elements.complete);
  buzz("complete");
}

function stopTimer() {
  state.running = false;
  if (state.timerId) cancelAnimationFrame(state.timerId);
  state.timerId = null;
  showStartButton(false);
}

function updateControls() {
  elements.pause.disabled = !state.running;
  elements.resume.disabled = state.running;
}

function ensureAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
}

function beep(frequency = 880, duration = 0.15) {
  ensureAudio();
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = frequency;
  gain.gain.value = 0.0001;
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start();

  gain.gain.exponentialRampToValueAtTime(0.08, audioContext.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + duration);
  oscillator.stop(audioContext.currentTime + duration + 0.02);
}

function beepCountdown(second) {
  const toneMap = {
    3: 760,
    2: 760,
    1: 760,
  };
  beep(toneMap[second] || 700, 0.1);
}

function buzz(type) {
  if (navigator.vibrate) {
    const pattern = type === "complete" ? [200, 80, 200] : [80];
    navigator.vibrate(pattern);
  }
  if (type === "start") beep(950, 0.16);
  if (type === "rest") beep(720, 0.14);
  if (type === "end") beep(520, 0.14);
  if (type === "go") beep(1120, 0.2);
  if (type === "complete") beep(1050, 0.18);
}

function showStartButton(show) {
  if (show) {
    elements.startBtn.classList.remove("hidden");
    elements.countdown.classList.add("hidden");
  } else {
    elements.startBtn.classList.add("hidden");
    elements.countdown.classList.remove("hidden");
  }
}

function attachListeners() {
  document.querySelectorAll("[data-start]").forEach((button) => {
    button.addEventListener("click", () => {
      startWorkout(button.dataset.start);
    });
  });

  elements.startBtn.addEventListener("click", () => {
    ensureAudio();
    beginCountdown();
  });

  elements.pause.addEventListener("click", pauseTimer);
  elements.resume.addEventListener("click", resumeTimer);
  elements.end.addEventListener("click", endWorkout);
  elements.restartRep.addEventListener("click", restartRep);
  elements.restartSet.addEventListener("click", restartSet);
  elements.restartWorkout.addEventListener("click", () => {
    startWorkout(state.mode || "max");
  });
  elements.backHome.addEventListener("click", () => showScreen(elements.home));

  elements.openSettings.addEventListener("click", openSettings);
  elements.closeSettings.addEventListener("click", closeSettings);
  elements.saveSettings.addEventListener("click", () => {
    applySettings();
    closeSettings();
  });
  elements.resetSettings.addEventListener("click", resetSettings);
}

updateSummary();
attachListeners();
