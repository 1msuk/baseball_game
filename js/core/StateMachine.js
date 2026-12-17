/**
 * StateMachine.js - 전환표 기반 유한 상태 머신.
 * 예약 작업(after)은 예약한 상태를 벗어나면 전부 폐기되므로
 * 이전 상태의 콜백이 다음 상태에서 중복 실행되는 일이 없다.
 */
(function (BB) {
  'use strict';

  class StateMachine {
    constructor(initial, transitions) {
      this.current = initial;
      this.time = 0; // 현재 상태에 머문 시간(초)
      this._table = transitions;
      this._handlers = new Map();
      this._timers = [];
      this._listeners = [];
      this._busy = false;
    }

    /** @param {{enter?:Function, update?:Function, exit?:Function}} handler */
    on(state, handler) { this._handlers.set(state, handler); return this; }

    onChange(fn) { this._listeners.push(fn); }

    can(next) { return (this._table[this.current] || []).includes(next); }

    /** @returns {boolean} 전환 성공 여부. 같은 상태로의 재진입과 전환 중 재귀 전환은 거부한다. */
    go(next, payload) {
      if (this._busy || !this.can(next)) return false;
      const prev = this.current;
      this._busy = true;
      try {
        this._handlers.get(prev)?.exit?.(next);
        this._timers.length = 0;
        this.current = next;
        this.time = 0;
        this._handlers.get(next)?.enter?.(payload, prev);
      } finally {
        this._busy = false;
      }
      this._listeners.forEach((fn) => fn(next, prev));
      return true;
    }

    /**
     * 사용자가 경기를 중단할 때만 쓰는 강제 전환. 전환표는 무시하지만
     * 종료 처리와 예약 작업 폐기는 go()와 똑같이 거치므로 이전 경기의 흔적이 남지 않는다.
     */
    abort(next, payload) {
      if (this._busy || this.current === next) return false;
      const table = this._table;
      this._table = { ...table, [this.current]: [next] };
      try { return this.go(next, payload); } finally { this._table = table; }
    }

    /** 현재 상태가 유지될 때만 sec초 뒤 실행된다. */
    after(sec, fn) { this._timers.push({ at: this.time + sec, fn }); }

    update(dt) {
      this.time += dt;
      const state = this.current;
      const due = this._timers.filter((t) => t.at <= this.time);
      this._timers = this._timers.filter((t) => t.at > this.time);
      for (const t of due) {
        t.fn();
        if (this.current !== state) return; // 전환됐다면 남은 작업은 무효
      }
      this._handlers.get(state)?.update?.(dt);
    }
  }

  BB.StateMachine = StateMachine;
})(globalThis.BB = globalThis.BB || {});
