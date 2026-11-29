import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskStore } from '../src/tasks.js';

function createMockStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { getItem: 0, setItem: 0 };
  return {
    data,
    calls,
    getItem(key) {
      calls.getItem += 1;
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      calls.setItem += 1;
      data.set(key, String(value));
    },
  };
}

describe('createTaskStore', () => {
  it('initializes with empty state when storage is empty or omitted', () => {
    const store = createTaskStore();
    assert.deepEqual(store.getState(), {
      tasks: [],
      activeTaskId: null,
    });
  });

  it('uses globalThis.localStorage when available and storage is omitted', () => {
    const mockLocalStorage = createMockStorage();
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage'
    );

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockLocalStorage,
      configurable: true,
      writable: true,
    });

    try {
      const store = createTaskStore('custom_key');
      const task = store.addTask('Ship FocusPulse');
      assert.equal(mockLocalStorage.calls.getItem, 1);
      assert.equal(mockLocalStorage.calls.setItem, 1);

      const persisted = JSON.parse(mockLocalStorage.data.get('custom_key'));
      assert.equal(persisted.tasks.length, 1);
      assert.equal(persisted.tasks[0].id, task.id);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      } else {
        delete globalThis.localStorage;
      }
    }
  });

  it('adds tasks with trimmed titles and defaults completed=false, pomodoros=0', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);

    const task = store.addTask('   Write unit tests   ');
    assert.ok(task);
    assert.equal(typeof task.id, 'string');
    assert.ok(task.id.length > 0);
    assert.equal(task.title, 'Write unit tests');
    assert.equal(task.completed, false);
    assert.equal(task.pomodoros, 0);

    const state = store.getState();
    assert.equal(state.tasks.length, 1);
    assert.deepEqual(state.tasks[0], task);
    assert.equal(state.activeTaskId, null);
  });

  it('rejects empty, whitespace-only, or non-string titles cleanly without mutating state', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    let notifications = 0;
    store.subscribe(() => {
      notifications += 1;
    });

    assert.equal(store.addTask(''), null);
    assert.equal(store.addTask('   \t\n  '), null);
    assert.equal(store.addTask(null), null);
    assert.equal(store.addTask(undefined), null);
    assert.equal(store.addTask(123), null);

    assert.deepEqual(store.getState(), { tasks: [], activeTaskId: null });
    assert.equal(storage.calls.setItem, 0);
    assert.equal(notifications, 0);
  });

  it('toggles task completion and returns null for unknown ids', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    const task = store.addTask('Review PR');

    const toggledOn = store.toggleTask(task.id);
    assert.equal(toggledOn.completed, true);
    assert.equal(store.getState().tasks[0].completed, true);

    const toggledOff = store.toggleTask(task.id);
    assert.equal(toggledOff.completed, false);
    assert.equal(store.getState().tasks[0].completed, false);

    assert.equal(store.toggleTask('non-existent'), null);
  });

  it('deletes tasks and auto-clears activeTaskId when active task is deleted', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    const t1 = store.addTask('Task 1');
    const t2 = store.addTask('Task 2');

    store.setActiveTask(t1.id);
    assert.equal(store.getState().activeTaskId, t1.id);

    // Deleting a non-active task preserves activeTaskId
    assert.equal(store.deleteTask(t2.id), true);
    assert.equal(store.getState().activeTaskId, t1.id);
    assert.equal(store.getState().tasks.length, 1);

    // Deleting the active task clears activeTaskId
    assert.equal(store.deleteTask(t1.id), true);
    assert.equal(store.getState().activeTaskId, null);
    assert.equal(store.getState().tasks.length, 0);

    // Deleting unknown task returns false
    assert.equal(store.deleteTask('missing'), false);
  });

  it('sets and clears activeTaskId and rejects unknown task ids', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    const t1 = store.addTask('Task 1');

    assert.equal(store.setActiveTask('unknown-id'), false);
    assert.equal(store.getState().activeTaskId, null);

    assert.equal(store.setActiveTask(t1.id), true);
    assert.equal(store.getState().activeTaskId, t1.id);

    assert.equal(store.setActiveTask(null), true);
    assert.equal(store.getState().activeTaskId, null);
  });

  it('increments pomodoro count for existing tasks and returns null for unknown ids', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    const task = store.addTask('Deep work');

    const after1 = store.incrementPomodoro(task.id);
    assert.equal(after1.pomodoros, 1);

    const after2 = store.incrementPomodoro(task.id);
    assert.equal(after2.pomodoros, 2);
    assert.equal(store.getState().tasks[0].pomodoros, 2);

    assert.equal(store.incrementPomodoro('unknown'), null);
  });

  it('persists state on every mutation and hydrates across store instances', () => {
    const storage = createMockStorage();
    const store1 = createTaskStore('focuspulse_tasks', storage);

    const t1 = store1.addTask('Hydrate test 1');
    const t2 = store1.addTask('Hydrate test 2');
    store1.toggleTask(t1.id);
    store1.setActiveTask(t2.id);
    store1.incrementPomodoro(t2.id);

    assert.equal(storage.calls.setItem, 5);

    const store2 = createTaskStore('focuspulse_tasks', storage);
    assert.deepEqual(store2.getState(), store1.getState());
  });

  it('handles corrupt JSON and malformed persisted state safely on init', () => {
    const corruptStorage = createMockStorage({
      focuspulse_tasks: '{not valid json!!!',
    });
    const store1 = createTaskStore('focuspulse_tasks', corruptStorage);
    assert.deepEqual(store1.getState(), { tasks: [], activeTaskId: null });

    const malformedStorage = createMockStorage({
      focuspulse_tasks: JSON.stringify({
        tasks: [
          null,
          { id: '', title: 'Missing id' },
          { id: '1', title: '   ' },
          { id: '2', title: '  Valid task  ', completed: 1, pomodoros: -5 },
          { id: '2', title: 'Duplicate id should be ignored' },
          { id: '3', title: 'Good', completed: false, pomodoros: 3 },
        ],
        activeTaskId: 'deleted-id',
      }),
    });
    const store2 = createTaskStore('focuspulse_tasks', malformedStorage);
    assert.deepEqual(store2.getState(), {
      tasks: [
        { id: '2', title: 'Valid task', completed: true, pomodoros: 0 },
        { id: '3', title: 'Good', completed: false, pomodoros: 3 },
      ],
      activeTaskId: null,
    });
  });

  it('notifies subscribers with state snapshots and supports unsubscribe', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    const snapshots = [];

    const unsubscribe = store.subscribe((state) => {
      snapshots.push(state);
    });

    const task = store.addTask('Notify me');
    store.incrementPomodoro(task.id);
    unsubscribe();
    store.toggleTask(task.id);

    assert.equal(snapshots.length, 2);
    assert.equal(snapshots[0].tasks[0].pomodoros, 0);
    assert.equal(snapshots[1].tasks[0].pomodoros, 1);

    assert.throws(() => store.subscribe('not-a-fn'), TypeError);
  });

  it('returns defensive copies from getState() so external mutation cannot corrupt store', () => {
    const storage = createMockStorage();
    const store = createTaskStore('focuspulse_tasks', storage);
    store.addTask('Immutable state');

    const snapshot = store.getState();
    snapshot.tasks[0].title = 'Hacked';
    snapshot.tasks.push({ id: 'x', title: 'Injected', completed: false, pomodoros: 0 });
    snapshot.activeTaskId = 'x';

    const fresh = store.getState();
    assert.equal(fresh.tasks.length, 1);
    assert.equal(fresh.tasks[0].title, 'Immutable state');
    assert.equal(fresh.activeTaskId, null);
  });
});
