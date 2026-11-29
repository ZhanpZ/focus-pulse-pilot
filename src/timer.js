export const MODES = Object.freeze({
  WORK: 'work',
  SHORT_BREAK: 'shortBreak',
  LONG_BREAK: 'longBreak',
});

export const DEFAULT_OPTIONS = Object.freeze({
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
});

function assertPositiveNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
}

function assertPositiveInteger(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer`);
  }
}

export function createTimer(options = {}) {
  const {
    workMinutes = DEFAULT_OPTIONS.workMinutes,
    shortBreakMinutes = DEFAULT_OPTIONS.shortBreakMinutes,
    longBreakMinutes = DEFAULT_OPTIONS.longBreakMinutes,
    longBreakInterval = DEFAULT_OPTIONS.longBreakInterval,
    onComplete,
  } = options;

  assertPositiveNumber(workMinutes, 'workMinutes');
  assertPositiveNumber(shortBreakMinutes, 'shortBreakMinutes');
  assertPositiveNumber(longBreakMinutes, 'longBreakMinutes');
  assertPositiveInteger(longBreakInterval, 'longBreakInterval');

  if (onComplete !== undefined && typeof onComplete !== 'function') {
    throw new TypeError('onComplete must be a function');
  }

  const durations = {
    [MODES.WORK]: Math.round(workMinutes * 60),
    [MODES.SHORT_BREAK]: Math.round(shortBreakMinutes * 60),
    [MODES.LONG_BREAK]: Math.round(longBreakMinutes * 60),
  };

  const state = {
    mode: MODES.WORK,
    remainingSeconds: durations[MODES.WORK],
    totalSeconds: durations[MODES.WORK],
    isRunning: false,
    completedWorkSessions: 0,
  };

  const listeners = new Set();

  function getState() {
    return { ...state };
  }

  function notify() {
    const snapshot = getState();
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  }

  function applyMode(nextMode) {
    state.mode = nextMode;
    state.totalSeconds = durations[nextMode];
    state.remainingSeconds = durations[nextMode];
    state.isRunning = false;
  }

  function start() {
    if (!state.isRunning) {
      state.isRunning = true;
      notify();
    }
    return getState();
  }

  function pause() {
    if (state.isRunning) {
      state.isRunning = false;
      notify();
    }
    return getState();
  }

  function reset() {
    state.isRunning = false;
    state.remainingSeconds = state.totalSeconds;
    notify();
    return getState();
  }

  function setMode(mode) {
    if (!Object.prototype.hasOwnProperty.call(durations, mode)) {
      throw new RangeError(
        `Invalid mode "${mode}". Expected one of: ${Object.keys(durations).join(', ')}`
      );
    }
    applyMode(mode);
    notify();
    return getState();
  }

  function skip() {
    const nextMode = state.mode === MODES.WORK ? MODES.SHORT_BREAK : MODES.WORK;
    applyMode(nextMode);
    notify();
    return getState();
  }

  function tick(seconds = 1) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
      throw new RangeError('seconds must be a non-negative finite number');
    }

    if (!state.isRunning || seconds === 0) {
      return getState();
    }

    state.remainingSeconds -= seconds;

    if (state.remainingSeconds <= 0) {
      const prevMode = state.mode;
      let nextMode;

      if (prevMode === MODES.WORK) {
        state.completedWorkSessions += 1;
        nextMode =
          state.completedWorkSessions % longBreakInterval === 0
            ? MODES.LONG_BREAK
            : MODES.SHORT_BREAK;
      } else {
        nextMode = MODES.WORK;
      }

      applyMode(nextMode);
      notify();

      if (onComplete) {
        onComplete(prevMode, nextMode);
      }

      return getState();
    }

    notify();
    return getState();
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('listener must be a function');
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    start,
    pause,
    reset,
    skip,
    setMode,
    tick,
    getState,
    subscribe,
  };
}
