function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

function resolveStorage(storage) {
  if (
    storage &&
    typeof storage.getItem === 'function' &&
    typeof storage.setItem === 'function'
  ) {
    return storage;
  }

  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function' &&
      typeof globalThis.localStorage.setItem === 'function'
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Accessing globalThis.localStorage may throw in restricted environments.
  }

  return createMemoryStorage();
}

function cloneState(state) {
  return {
    tasks: state.tasks.map((task) => ({ ...task })),
    activeTaskId: state.activeTaskId,
  };
}

function hydrateState(storage, storageKey) {
  const emptyState = { tasks: [], activeTaskId: null };

  let raw;
  try {
    raw = storage.getItem(storageKey);
  } catch {
    return emptyState;
  }

  if (typeof raw !== 'string' || raw.length === 0) {
    return emptyState;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyState;
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) {
    return emptyState;
  }

  const seenIds = new Set();
  const tasks = [];

  for (const item of parsed.tasks) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.id !== 'string' || item.id.trim().length === 0) continue;
    if (typeof item.title !== 'string') continue;

    const title = item.title.trim();
    if (title.length === 0) continue;
    if (seenIds.has(item.id)) continue;

    seenIds.add(item.id);
    const pomodoros =
      typeof item.pomodoros === 'number' &&
      Number.isInteger(item.pomodoros) &&
      item.pomodoros >= 0
        ? item.pomodoros
        : 0;

    tasks.push({
      id: item.id,
      title,
      completed: Boolean(item.completed),
      pomodoros,
    });
  }

  const activeTaskId =
    typeof parsed.activeTaskId === 'string' && seenIds.has(parsed.activeTaskId)
      ? parsed.activeTaskId
      : null;

  return { tasks, activeTaskId };
}

let fallbackIdCounter = 0;

function generateId() {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `task_${Date.now()}_${fallbackIdCounter}`;
}

export function createTaskStore(storageKey = 'focuspulse_tasks', storage = null) {
  const backingStorage = resolveStorage(storage);
  let state = hydrateState(backingStorage, storageKey);
  const listeners = new Set();

  function persist() {
    try {
      backingStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Ignore storage write errors (e.g., quota exceeded or private mode).
    }
  }

  function notify() {
    const snapshot = cloneState(state);
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  }

  function commit() {
    persist();
    notify();
  }

  function addTask(title) {
    if (typeof title !== 'string') {
      return null;
    }

    const trimmed = title.trim();
    if (trimmed.length === 0) {
      return null;
    }

    const task = {
      id: generateId(),
      title: trimmed,
      completed: false,
      pomodoros: 0,
    };

    state = {
      ...state,
      tasks: [...state.tasks, task],
    };

    commit();
    return { ...task };
  }

  function toggleTask(id) {
    const index = state.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }

    const updatedTask = {
      ...state.tasks[index],
      completed: !state.tasks[index].completed,
    };

    const nextTasks = state.tasks.slice();
    nextTasks[index] = updatedTask;

    state = {
      ...state,
      tasks: nextTasks,
    };

    commit();
    return { ...updatedTask };
  }

  function deleteTask(id) {
    const exists = state.tasks.some((task) => task.id === id);
    if (!exists) {
      return false;
    }

    state = {
      tasks: state.tasks.filter((task) => task.id !== id),
      activeTaskId: state.activeTaskId === id ? null : state.activeTaskId,
    };

    commit();
    return true;
  }

  function setActiveTask(id) {
    if (id === null || id === undefined) {
      if (state.activeTaskId !== null) {
        state = {
          ...state,
          activeTaskId: null,
        };
        commit();
      }
      return true;
    }

    const exists = state.tasks.some((task) => task.id === id);
    if (!exists) {
      return false;
    }

    if (state.activeTaskId !== id) {
      state = {
        ...state,
        activeTaskId: id,
      };
      commit();
    }

    return true;
  }

  function incrementPomodoro(id) {
    const index = state.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }

    const updatedTask = {
      ...state.tasks[index],
      pomodoros: state.tasks[index].pomodoros + 1,
    };

    const nextTasks = state.tasks.slice();
    nextTasks[index] = updatedTask;

    state = {
      ...state,
      tasks: nextTasks,
    };

    commit();
    return { ...updatedTask };
  }

  function getState() {
    return cloneState(state);
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Listener must be a function');
    }

    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    addTask,
    toggleTask,
    deleteTask,
    setActiveTask,
    incrementPomodoro,
    getState,
    subscribe,
  };
}
