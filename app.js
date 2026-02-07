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

const presets = { ...DEFAULT_PRESETS };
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
  editParams: document.getElementById("edit-params"),
  pause: document.getElementById("pause-btn"),
  resume: document.getElementById("resume-btn"),
  end: document.getElementById("end-btn"),
  restartRep: document.getElementById("restart-rep"),
  restartSet: document.getElementById("restart-set"),
  restartWorkout: document.getElementById("restart-workout"),
  backHome: document.getElementById("back-home"),
  summaryMax: document.getElementById("summary-max"),
  summaryRepeater: document.getElementById("summary-repeater"),
  editSheet: document.getElementById("edit-sheet"),
  editTitle: document.getElementById("edit-title"),
  editBody: document.getElementById("edit-body"),
  saveEdit: document.getElementById("save-edit"),
  cancelEdit: document.getElementById("cancel-edit"),
  ringProgress: document.querySelector(".ring-progress"),
  wakeToggle: document.getElementById("wake-toggle"),
  timerDisplay: document.getElementById("timer-display"),
};

let draftConfig = null;
const ringState = {
  circumference: 0,
};
let wakeLock = null;
let wakeRequested = false;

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

function getConfig() {
  return state.mode === "max" ? presets.max : presets.repeater;
}

function openEditSheet() {
  if (!state.mode) return;
  if (state.running) {
    pauseTimer();
  }
  draftConfig = { ...getConfig() };
  renderEditFields();
  elements.editTitle.textContent = state.mode === "max" ? "Edit Max Hangs" : "Edit Repeaters";
  elements.editSheet.classList.remove("hidden");
}

function closeEditSheet() {
  elements.editSheet.classList.add("hidden");
  draftConfig = null;
}

function renderEditFields() {
  const fields = [];
  if (state.mode === "max") {
    fields.push(inputField("Hang (sec)", "hangTime", draftConfig.hangTime, 1, 90));
    fields.push(inputField("Rest (sec)", "restTime", draftConfig.restTime, 10, 600));
    fields.push(inputField("Sets", "sets", draftConfig.sets, 1, 20));
  } else {
    fields.push(inputField("Hang (sec)", "hangTime", draftConfig.hangTime, 1, 30));
    fields.push(inputField("Short Rest (sec)", "shortRestTime", draftConfig.shortRestTime, 1, 30));
    fields.push(inputField("Reps", "reps", draftConfig.reps, 1, 20));
    fields.push(inputField("Sets", "sets", draftConfig.sets, 1, 20));
    fields.push(inputField("Set Rest (sec)", "longRestTime", draftConfig.longRestTime, 30, 600));
  }
  elements.editBody.innerHTML = fields.join("");
}

function inputField(label, key, value, min, max) {
  return `
    <label class="edit-field">
      ${label}
      <input type="number" min="${min}" max="${max}" value="${value}" data-key="${key}" />
    </label>
  `;
}

function applyEdits() {
  if (!draftConfig) return;
  elements.editBody.querySelectorAll("input[data-key]").forEach((input) => {
    const key = input.dataset.key;
    const min = Number(input.min || 1);
    const max = Number(input.max || 999);
    const parsed = Number(input.value);
    const safeValue = Number.isNaN(parsed) ? min : Math.min(Math.max(parsed, min), max);
    draftConfig[key] = safeValue;
  });

  if (state.mode === "max") {
    presets.max = { ...presets.max, ...draftConfig };
  } else {
    presets.repeater = { ...presets.repeater, ...draftConfig };
  }

  updateSummary();
  if (state.phase === "idle") {
    updateTimerUI();
  }
  closeEditSheet();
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
  updateRing();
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

function initRing() {
  if (!elements.ringProgress) return;
  const radius = Number(elements.ringProgress.getAttribute("r")) || 90;
  ringState.circumference = 2 * Math.PI * radius;
  elements.ringProgress.style.strokeDasharray = `${ringState.circumference}`;
  elements.ringProgress.style.strokeDashoffset = `${ringState.circumference}`;
}

function updateRing() {
  if (!elements.ringProgress || ringState.circumference === 0) return;
  if (state.durationMs <= 0) {
    elements.ringProgress.style.strokeDashoffset = `${ringState.circumference}`;
    return;
  }
  const progress = Math.max(0, Math.min(1, state.remainingMs / state.durationMs));
  const offset = ringState.circumference * (1 - progress);
  elements.ringProgress.style.strokeDashoffset = `${offset}`;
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
  releaseWakeLock();
  showScreen(elements.home);
}

function completeWorkout() {
  stopTimer();
  releaseWakeLock();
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
    elements.timerDisplay.classList.add("hidden");
  } else {
    elements.startBtn.classList.add("hidden");
    elements.timerDisplay.classList.remove("hidden");
  }
}

function attachListeners() {
  document.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      button.classList.remove("tap-animate");
      void button.offsetWidth;
      button.classList.add("tap-animate");
    });
    button.addEventListener("animationend", () => {
      button.classList.remove("tap-animate");
    });
  });

  document.querySelectorAll("[data-start]").forEach((button) => {
    button.addEventListener("click", () => {
      startWorkout(button.dataset.start);
    });
  });

  elements.startBtn.addEventListener("click", () => {
    ensureAudio();
    beginCountdown();
  });

  elements.editParams.addEventListener("click", openEditSheet);
  elements.cancelEdit.addEventListener("click", closeEditSheet);
  elements.saveEdit.addEventListener("click", applyEdits);

  elements.wakeToggle.addEventListener("click", toggleWakeLock);

  elements.pause.addEventListener("click", pauseTimer);
  elements.resume.addEventListener("click", resumeTimer);
  elements.end.addEventListener("click", endWorkout);
  elements.restartRep.addEventListener("click", restartRep);
  elements.restartSet.addEventListener("click", restartSet);
  elements.restartWorkout.addEventListener("click", () => {
    startWorkout(state.mode || "max");
  });
  elements.backHome.addEventListener("click", () => showScreen(elements.home));

}

async function toggleWakeLock() {
  if (!("wakeLock" in navigator)) {
    elements.wakeToggle.textContent = "Wake Lock N/A";
    elements.wakeToggle.disabled = true;
    return;
  }

  if (wakeLock) {
    await releaseWakeLock();
    return;
  }

  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeRequested = true;
    updateWakeButton();
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
      updateWakeButton();
    });
  } catch (error) {
    wakeLock = null;
    wakeRequested = false;
    updateWakeButton();
  }
}

async function releaseWakeLock() {
  try {
    if (wakeLock) {
      await wakeLock.release();
    }
  } catch (_) {
  } finally {
    wakeLock = null;
    wakeRequested = false;
    updateWakeButton();
  }
}

function updateWakeButton() {
  if (!elements.wakeToggle) return;
  const enabled = !!wakeLock;
  elements.wakeToggle.setAttribute("aria-pressed", enabled ? "true" : "false");
  elements.wakeToggle.textContent = enabled ? "Wake Lock On" : "Wake Lock Off";
}

updateSummary();
initRing();
attachListeners();
updateWakeButton();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

if ("wakeLock" in navigator) {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && wakeRequested && !wakeLock) {
      navigator.wakeLock.request("screen").then((lock) => {
        wakeLock = lock;
        updateWakeButton();
        wakeLock.addEventListener("release", () => {
          wakeLock = null;
          updateWakeButton();
        });
      }).catch(() => {});
    }
  });
}
