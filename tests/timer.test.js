import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTimer } from '../src/timer.js';

describe('createTimer', () => {
  it('initializes with default Pomodoro state', () => {
    const timer = createTimer();
    assert.deepEqual(timer.getState(), {
      mode: 'work',
      remainingSeconds: 25 * 60,
      totalSeconds: 25 * 60,
      isRunning: false,
      completedWorkSessions: 0,
    });
  });

  it('supports custom durations and longBreakInterval', () => {
    const timer = createTimer({
      workMinutes: 10,
      shortBreakMinutes: 2,
      longBreakMinutes: 8,
      longBreakInterval: 2,
    });

    assert.deepEqual(timer.getState(), {
      mode: 'work',
      remainingSeconds: 600,
      totalSeconds: 600,
      isRunning: false,
      completedWorkSessions: 0,
    });
  });

  it('returns defensive copies from getState()', () => {
    const timer = createTimer();
    const state = timer.getState();
    state.remainingSeconds = 0;
    state.isRunning = true;
    state.mode = 'longBreak';

    assert.deepEqual(timer.getState(), {
      mode: 'work',
      remainingSeconds: 1500,
      totalSeconds: 1500,
      isRunning: false,
      completedWorkSessions: 0,
    });
  });

  it('validates invalid options', () => {
    assert.throws(() => createTimer({ workMinutes: 0 }), RangeError);
    assert.throws(() => createTimer({ shortBreakMinutes: -5 }), RangeError);
    assert.throws(() => createTimer({ longBreakMinutes: Number.NaN }), RangeError);
    assert.throws(() => createTimer({ longBreakInterval: 0 }), RangeError);
    assert.throws(() => createTimer({ longBreakInterval: 2.5 }), RangeError);
    assert.throws(() => createTimer({ onComplete: 'nope' }), TypeError);
  });

  it('starts, pauses, and only ticks while running', () => {
    const timer = createTimer({ workMinutes: 1 });

    // Ticking while paused is a no-op
    timer.tick(10);
    assert.equal(timer.getState().remainingSeconds, 60);

    timer.start();
    assert.equal(timer.getState().isRunning, true);

    timer.tick();
    assert.equal(timer.getState().remainingSeconds, 59);

    timer.tick(9);
    assert.equal(timer.getState().remainingSeconds, 50);

    timer.pause();
    assert.equal(timer.getState().isRunning, false);

    timer.tick(10);
    assert.equal(timer.getState().remainingSeconds, 50);
  });

  it('validates tick seconds argument', () => {
    const timer = createTimer({ workMinutes: 1 });
    timer.start();

    assert.throws(() => timer.tick(-1), RangeError);
    assert.throws(() => timer.tick(Number.NaN), RangeError);
    assert.throws(() => timer.tick(Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => timer.tick('1'), RangeError);

    // tick(0) is a no-op
    timer.tick(0);
    assert.equal(timer.getState().remainingSeconds, 60);
  });

  it('resets remainingSeconds and stops running while preserving mode and completedWorkSessions', () => {
    const timer = createTimer({ workMinutes: 1, shortBreakMinutes: 2 });

    timer.start();
    timer.tick(60); // completes work -> transitions to shortBreak
    assert.equal(timer.getState().mode, 'shortBreak');
    assert.equal(timer.getState().completedWorkSessions, 1);

    timer.start();
    timer.tick(30);
    assert.equal(timer.getState().remainingSeconds, 90);
    assert.equal(timer.getState().isRunning, true);

    timer.reset();
    assert.deepEqual(timer.getState(), {
      mode: 'shortBreak',
      remainingSeconds: 120,
      totalSeconds: 120,
      isRunning: false,
      completedWorkSessions: 1,
    });
  });

  it('switches modes with setMode() and rejects invalid modes', () => {
    const timer = createTimer({ workMinutes: 10, shortBreakMinutes: 3, longBreakMinutes: 12 });
    timer.start();
    timer.tick(100);

    timer.setMode('shortBreak');
    assert.deepEqual(timer.getState(), {
      mode: 'shortBreak',
      remainingSeconds: 180,
      totalSeconds: 180,
      isRunning: false,
      completedWorkSessions: 0,
    });

    timer.setMode('longBreak');
    assert.deepEqual(timer.getState(), {
      mode: 'longBreak',
      remainingSeconds: 720,
      totalSeconds: 720,
      isRunning: false,
      completedWorkSessions: 0,
    });

    timer.setMode('work');
    assert.deepEqual(timer.getState(), {
      mode: 'work',
      remainingSeconds: 600,
      totalSeconds: 600,
      isRunning: false,
      completedWorkSessions: 0,
    });

    assert.throws(() => timer.setMode('invalid'), RangeError);
  });

  it('skips between work and breaks without incrementing completedWorkSessions or calling onComplete', () => {
    const completions = [];
    const timer = createTimer({
      workMinutes: 1,
      shortBreakMinutes: 2,
      longBreakMinutes: 3,
      onComplete: (prev, next) => completions.push([prev, next]),
    });

    timer.start();
    timer.skip();
    assert.deepEqual(timer.getState(), {
      mode: 'shortBreak',
      remainingSeconds: 120,
      totalSeconds: 120,
      isRunning: false,
      completedWorkSessions: 0,
    });

    timer.skip();
    assert.deepEqual(timer.getState(), {
      mode: 'work',
      remainingSeconds: 60,
      totalSeconds: 60,
      isRunning: false,
      completedWorkSessions: 0,
    });

    timer.setMode('longBreak');
    timer.skip();
    assert.equal(timer.getState().mode, 'work');
    assert.equal(completions.length, 0);
  });

  it('auto-transitions work -> shortBreak -> work and work -> longBreak every longBreakInterval sessions', () => {
    const transitions = [];
    const timer = createTimer({
      workMinutes: 1,
      shortBreakMinutes: 2,
      longBreakMinutes: 5,
      longBreakInterval: 4,
      onComplete: (prevMode, nextMode) => {
        transitions.push({
          prevMode,
          nextMode,
          stateAtCallback: timer.getState(),
        });
      },
    });

    // Complete 3 work + shortBreak cycles
    for (let i = 1; i <= 3; i += 1) {
      timer.start();
      timer.tick(60);
      assert.deepEqual(timer.getState(), {
        mode: 'shortBreak',
        remainingSeconds: 120,
        totalSeconds: 120,
        isRunning: false,
        completedWorkSessions: i,
      });

      timer.start();
      timer.tick(120);
      assert.deepEqual(timer.getState(), {
        mode: 'work',
        remainingSeconds: 60,
        totalSeconds: 60,
        isRunning: false,
        completedWorkSessions: i,
      });
    }

    // 4th work session transitions to longBreak
    timer.start();
    timer.tick(60);
    assert.deepEqual(timer.getState(), {
      mode: 'longBreak',
      remainingSeconds: 300,
      totalSeconds: 300,
      isRunning: false,
      completedWorkSessions: 4,
    });

    // longBreak transitions back to work
    timer.start();
    timer.tick(300);
    assert.deepEqual(timer.getState(), {
      mode: 'work',
      remainingSeconds: 60,
      totalSeconds: 60,
      isRunning: false,
      completedWorkSessions: 4,
    });

    assert.deepEqual(
      transitions.map(({ prevMode, nextMode }) => [prevMode, nextMode]),
      [
        ['work', 'shortBreak'],
        ['shortBreak', 'work'],
        ['work', 'shortBreak'],
        ['shortBreak', 'work'],
        ['work', 'shortBreak'],
        ['shortBreak', 'work'],
        ['work', 'longBreak'],
        ['longBreak', 'work'],
      ]
    );

    // State at callback already reflects transitioned & paused state
    assert.equal(transitions[6].stateAtCallback.mode, 'longBreak');
    assert.equal(transitions[6].stateAtCallback.isRunning, false);
    assert.equal(transitions[6].stateAtCallback.completedWorkSessions, 4);
  });

  it('handles tick overshoot past 0 by cleanly transitioning', () => {
    const completions = [];
    const timer = createTimer({
      workMinutes: 1,
      shortBreakMinutes: 2,
      onComplete: (prev, next) => completions.push([prev, next]),
    });

    timer.start();
    timer.tick(95);

    assert.deepEqual(timer.getState(), {
      mode: 'shortBreak',
      remainingSeconds: 120,
      totalSeconds: 120,
      isRunning: false,
      completedWorkSessions: 1,
    });
    assert.deepEqual(completions, [['work', 'shortBreak']]);
  });

  it('notifies subscribers on state changes and supports unsubscribing', () => {
    const timer = createTimer({ workMinutes: 1 });
    const receivedA = [];
    const receivedB = [];

    const unsubA = timer.subscribe((s) => receivedA.push(s));
    const unsubB = timer.subscribe((s) => receivedB.push(s));

    timer.start();
    timer.start(); // idempotent, no extra notification
    timer.tick(5);
    timer.pause();
    timer.pause(); // idempotent, no extra notification

    assert.equal(receivedA.length, 3);
    assert.equal(receivedB.length, 3);
    assert.equal(receivedA[0].isRunning, true);
    assert.equal(receivedA[1].remainingSeconds, 55);
    assert.equal(receivedA[2].isRunning, false);

    unsubA();
    timer.reset();

    assert.equal(receivedA.length, 3);
    assert.equal(receivedB.length, 4);
    assert.equal(receivedB[3].remainingSeconds, 60);

    unsubB();
    timer.start();
    assert.equal(receivedB.length, 4);
  });

  it('rejects non-function subscriber', () => {
    const timer = createTimer();
    assert.throws(() => timer.subscribe(null), TypeError);
    assert.throws(() => timer.subscribe({}), TypeError);
  });
});
