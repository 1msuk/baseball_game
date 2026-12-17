/**
 * InputManager.js - 마우스·키보드 입력.
 * DOM 이벤트는 큐에만 쌓고, 고정 스텝 업데이트가 한 번씩 꺼내 쓴다.
 * 상태 전환 시 flush()로 비워 이전 화면의 클릭이 다음 화면으로 새지 않게 한다.
 */
(function (BB) {
  'use strict';

  class InputManager {
    constructor(canvas, view) {
      this.canvas = canvas;
      this.view = view;
      this.pointer = { x: view.W * 0.5, y: view.H * 0.62, inside: false };
      this._queue = [];
      this._abort = new AbortController();
      const opt = { signal: this._abort.signal };

      canvas.addEventListener('pointermove', (e) => this._move(e), opt);
      canvas.addEventListener('pointerleave', () => { this.pointer.inside = false; }, opt);
      canvas.addEventListener('pointerdown', (e) => {
        this._move(e);
        if (e.button === 0) this._push('primary');
        if (e.button === 2) this._push('secondary');
      }, opt);
      canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt);
      window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        if (e.code === 'Escape' || e.code === 'KeyP') { this._push('pause'); return; }
        // 버튼·라디오에 초점이 있을 때 Space/Enter는 원래 동작(누르기, 고르기)에 맡긴다.
        if (e.target instanceof HTMLButtonElement || (e.target instanceof HTMLInputElement && e.code === 'Space')) return;
        if (e.code === 'Space') { e.preventDefault(); this._push('secondary'); }
        if (e.code === 'KeyM') this._push('mute');
        if (e.code === 'Enter') this._push('start');
      }, opt);
    }

    _push(type) {
      if (this._queue.length < 8) this._queue.push({ type, x: this.pointer.x, y: this.pointer.y });
    }

    /** 화면 픽셀을 1280x720 논리 좌표로 변환한다. */
    _move(e) {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      this.pointer.x = ((e.clientX - r.left) / r.width) * this.view.W;
      this.pointer.y = ((e.clientY - r.top) / r.height) * this.view.H;
      this.pointer.inside = true;
    }

    /** HTML 버튼도 같은 큐를 거치게 해 입력 경로를 하나로 유지한다. */
    inject(type) { this._push(type); }

    drain() { return this._queue.splice(0); }
    flush() { this._queue.length = 0; }
    dispose() { this._abort.abort(); }
  }

  BB.InputManager = InputManager;
})(globalThis.BB = globalThis.BB || {});
