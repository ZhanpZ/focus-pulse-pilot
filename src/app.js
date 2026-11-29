import { createTimer, MODES, DEFAULT_OPTIONS } from './timer.js';
import { createTaskStore } from './tasks.js';

const MODE_LABELS = Object.freeze({
  [MODES.WORK]: 'Focus',
  [MODES.SHORT_BREAK]: 'Short Break',
  [MODES.LONG_BREAK]: 'Long Break',
});

const RING_RADIUS = 116;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// DOM references
const els = {
  body: document.body,
  modeTabs: Array.from(document.querySelectorAll('.mode-tab')),
  ringProgress: document.getElementById('ring-progress'),
  timerModeLabel: document.getElementById('timer-mode-label'),
  timerDisplay: document.getElementById('timer-display'),
  sessionCount: document.getElementById('session-count'),
  cycleDots: Array.from(document.querySelectorAll('.cycle-dot')),
  btnToggle: document.getElementById('btn-toggle'),
  btnToggleLabel: document.getElementById('btn-toggle-label'),
  btnReset: document.getElementById('btn-reset'),
  btnSkip: document.getElementById('btn-skip'),
  activeTaskBanner: document.getElementById('active-task-banner'),
  activeTaskTitle: document.getElementById('active-task-title'),
  activeTaskPomo: document.getElementById('active-task-pomo'),
  btnClearActive: document.getElementById('btn-clear-active'),
  taskForm: document.getElementById('task-form'),
  taskInput: document.getElementById('task-input'),
  taskList: document.getElementById('task-list'),
  tasksEmpty: document.getElementById('tasks-empty'),
  taskCounter: document.getElementById('task-counter'),
  toast: document.getElementById('toast'),
};

// Configure SVG ring geometry
els.ringProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
els.ringProgress.style.strokeDashoffset = '0';

// Audio chime (Web Audio API, gracefully no-op if unavailable or blocked)
let audioCtx = null;

function playChime(isWorkComplete = true) {
  try {
    const AudioContextCtor =
      window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return;

    if (!audioCtx) {
      audioCtx = new AudioContextCtor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const notes = isWorkComplete ? [523.25, 659.25, 783.99] : [440, 554.37];

    notes.forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);

      const start = now + idx * 0.12;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start(start);
      osc.stop(start + 0.7);
    });
  } catch {
    // Audio playback may be blocked by browser policy; fail silently.
  }
}

// Toast helper
let toastTimeoutId = null;

function showToast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.hidden = false;
  if (toastTimeoutId !== null) {
    clearTimeout(toastTimeoutId);
  }
  toastTimeoutId = window.setTimeout(() => {
    els.toast.hidden = true;
    toastTimeoutId = null;
  }, 3200);
}

// Formatting helper
function formatTime(totalSeconds) {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Initialize stores
const taskStore = createTaskStore();

const timer = createTimer({
  ...DEFAULT_OPTIONS,
  onComplete(prevMode, nextMode) {
    const isWork = prevMode === MODES.WORK;
    if (isWork) {
      const { activeTaskId } = taskStore.getState();
      if (activeTaskId) {
        taskStore.incrementPomodoro(activeTaskId);
      }
      playChime(true);
      showToast(
        nextMode === MODES.LONG_BREAK
          ? 'Focus complete! Time for a long break.'
          : 'Focus complete! Take a short break.'
      );
    } else {
      playChime(false);
      showToast('Break complete. Ready for your next focus session.');
    }
  },
});

// Drift-compensated interval ticker
let tickIntervalId = null;
let lastTickAt = null;

function startTicker() {
  if (tickIntervalId !== null) return;
  lastTickAt = Date.now();
  tickIntervalId = window.setInterval(() => {
    const now = Date.now();
    const elapsedSeconds = Math.floor((now - lastTickAt) / 1000);
    if (elapsedSeconds >= 1) {
      lastTickAt += elapsedSeconds * 1000;
      timer.tick(elapsedSeconds);
    }
  }, 250);
}

function stopTicker() {
  if (tickIntervalId !== null) {
    clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
  lastTickAt = null;
}

// Render timer state
function renderTimer(state) {
  const formatted = formatTime(state.remainingSeconds);
  const modeLabel = MODE_LABELS[state.mode] || 'Focus';

  els.body.dataset.mode = state.mode;
  els.timerModeLabel.textContent = modeLabel;
  els.timerDisplay.textContent = formatted;
  document.title = `${formatted} · ${modeLabel} — FocusPulse`;

  // Progress ring
  const progress =
    state.totalSeconds > 0
      ? Math.max(0, Math.min(1, state.remainingSeconds / state.totalSeconds))
      : 0;
  const offset = RING_CIRCUMFERENCE * (1 - progress);
  els.ringProgress.style.strokeDashoffset = `${offset}`;

  // Mode tabs
  for (const tab of els.modeTabs) {
    const isActive = tab.dataset.mode === state.mode;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  }

  // Start / Pause button
  els.btnToggleLabel.textContent = state.isRunning ? 'Pause' : 'Start';
  els.btnToggle.setAttribute(
    'aria-label',
    state.isRunning ? 'Pause timer' : 'Start timer'
  );

  // Completed sessions & 4-session cycle dots
  const completed = state.completedWorkSessions;
  els.sessionCount.textContent = `${completed} ${completed === 1 ? 'session' : 'sessions'}`;

  const cyclePos = completed % DEFAULT_OPTIONS.longBreakInterval;
  const filledCount =
    completed > 0 && cyclePos === 0 && state.mode === MODES.LONG_BREAK
      ? DEFAULT_OPTIONS.longBreakInterval
      : cyclePos;

  els.cycleDots.forEach((dot, idx) => {
    dot.classList.toggle('is-filled', idx < filledCount);
  });

  // Sync ticker lifecycle
  if (state.isRunning) {
    startTicker();
  } else {
    stopTicker();
  }
}

// Render task queue & active task banner
function createDeleteIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5.5 5.5l9 9M14.5 5.5l-9 9');
  svg.appendChild(path);
  return svg;
}

function renderTasks(state) {
  const { tasks, activeTaskId } = state;
  const activeTask = tasks.find((t) => t.id === activeTaskId) || null;

  // Active task banner
  els.activeTaskBanner.classList.toggle('has-task', Boolean(activeTask));
  if (activeTask) {
    els.activeTaskTitle.textContent = activeTask.title;
    els.activeTaskTitle.classList.remove('is-empty');
    els.activeTaskPomo.textContent = String(activeTask.pomodoros);
    els.activeTaskPomo.title = `${activeTask.pomodoros} ${
      activeTask.pomodoros === 1 ? 'pomodoro' : 'pomodoros'
    } completed`;
    els.activeTaskPomo.hidden = false;
    els.btnClearActive.hidden = false;
  } else {
    els.activeTaskTitle.textContent = 'Select a task from the queue to focus on';
    els.activeTaskTitle.classList.add('is-empty');
    els.activeTaskPomo.hidden = true;
    els.btnClearActive.hidden = true;
  }

  // Task counter
  const remaining = tasks.filter((t) => !t.completed).length;
  els.taskCounter.textContent =
    tasks.length === 0
      ? '0 tasks'
      : `${remaining} remaining · ${tasks.length} total`;

  // Empty state
  els.tasksEmpty.hidden = tasks.length > 0;

  // Task list items
  const fragment = document.createDocumentFragment();
  for (const task of tasks) {
    const li = document.createElement('li');
    li.className = 'task-item';
    if (task.id === activeTaskId) li.classList.add('is-active');
    if (task.completed) li.classList.add('is-completed');
    li.dataset.id = task.id;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'task-checkbox';
    checkbox.checked = task.completed;
    checkbox.setAttribute('aria-label', `Mark "${task.title}" as complete`);

    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = task.title;

    const badge = document.createElement('span');
    badge.className = 'pomo-badge';
    badge.textContent = String(task.pomodoros);
    badge.title = `${task.pomodoros} ${
      task.pomodoros === 1 ? 'pomodoro' : 'pomodoros'
    } completed`;

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'task-delete';
    deleteBtn.setAttribute('aria-label', `Delete "${task.title}"`);
    deleteBtn.appendChild(createDeleteIcon());

    li.append(checkbox, title, badge, deleteBtn);
    fragment.appendChild(li);
  }

  els.taskList.replaceChildren(fragment);
}

// Event wiring: Timer controls
els.modeTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const mode = tab.dataset.mode;
    if (mode) {
      timer.setMode(mode);
    }
  });
});

function toggleTimer() {
  const { isRunning } = timer.getState();
  if (isRunning) {
    timer.pause();
  } else {
    timer.start();
  }
}

els.btnToggle.addEventListener('click', toggleTimer);
els.btnReset.addEventListener('click', () => timer.reset());
els.btnSkip.addEventListener('click', () => timer.skip());
els.btnClearActive.addEventListener('click', () => taskStore.setActiveTask(null));

// Event wiring: Tasks
els.taskForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = els.taskInput.value.trim();
  if (!title) return;

  const added = taskStore.addTask(title);
  if (added) {
    els.taskInput.value = '';
    if (!taskStore.getState().activeTaskId) {
      taskStore.setActiveTask(added.id);
    }
  }
});

els.taskList.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const item = target.closest('.task-item');
  if (!item) return;
  const id = item.dataset.id;
  if (!id) return;

  if (target.closest('.task-delete')) {
    taskStore.deleteTask(id);
    return;
  }

  if (target.closest('.task-checkbox')) {
    taskStore.toggleTask(id);
    return;
  }

  taskStore.setActiveTask(id);
});

// Keyboard shortcuts: Space (start/pause), R (reset)
function isEditableTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"]')
  );
}

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (isEditableTarget(event.target)) return;

  if (event.code === 'Space' || event.key === ' ') {
    if (event.target instanceof Element && event.target.closest('button, a')) {
      return;
    }
    event.preventDefault();
    toggleTimer();
    return;
  }

  if (event.key === 'r' || event.key === 'R') {
    event.preventDefault();
    timer.reset();
  }
});

// Subscribe & initial render
timer.subscribe(renderTimer);
taskStore.subscribe(renderTasks);

renderTimer(timer.getState());
renderTasks(taskStore.getState());
