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

      this.touch = false;    // 마지막 입력이 터치였는지
      this.absolute = false; // 터치한 지점을 바로 가리킬지(격투), 밀어서 조준할지(타석)
      this.rotated = false;  // 세로로 든 휴대폰에서 화면을 90도 눕혀 그리는 중인지
      this._drag = null;

      canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') this._move(e); }, opt);
      canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') this.pointer.inside = false; }, opt);
      canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') return;
        this._move(e);
        if (e.button === 0) this._push('primary');
        if (e.button === 2) this._push('secondary');
      }, opt);
      this._bindTouch(opt);
      canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt);
      window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        if (e.code === 'Escape' || e.code === 'KeyP') { this._push('pause'); return; }
        // 버튼·라디오에 초점이 있을 때 Space/Enter는 원래 동작(누르기, 고르기)에 맡긴다.
        if (e.target instanceof HTMLButtonElement || (e.target instanceof HTMLInputElement && e.code === 'Space')) return;
        if (e.code === 'Space') { e.preventDefault(); this._push('secondary', true); }
        if (e.code === 'KeyB') this._push('bunt');
        if (e.code === 'KeyM') this._push('mute');
        if (e.code === 'Enter') this._push('start');
      }, opt);
    }

    /** @param {boolean} key 마우스가 아니라 키보드나 화면 버튼에서 온 입력인지 */
    _push(type, key = false) {
      if (this._queue.length < 8) this._queue.push({ type, key, x: this.pointer.x, y: this.pointer.y });
    }

    /**
     * 터치 조작. 화면 어디든 밀면 노트북 터치패드처럼 조준점이 상대적으로 움직인다.
     * 손가락이 공을 가리지 않고, 다른 손가락으로 버튼을 동시에 누를 수 있다.
     */
    _bindTouch(opt) {
      document.addEventListener('pointerdown', (e) => {
        this.touch = e.pointerType === 'touch';
        if (!this.touch || this._drag || e.target.closest('button, label, input, .cover, .panel, #title')) return;
        if (this.absolute) { this._move(e); this._push('primary'); return; }
        this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }, opt);
      document.addEventListener('pointermove', (e) => {
        const d = this._drag;
        if (!d || e.pointerId !== d.id) return;
        const k = (this.view.W / (this.canvas.clientWidth || this.view.W)) * 1.1, { clamp } = BB.M;
        const mx = e.clientX - d.x, my = e.clientY - d.y;
        // 화면이 시계 방향으로 90도 누워 있으면 손가락의 아래쪽이 게임의 오른쪽이다.
        const [gx, gy] = this.rotated ? [my, -mx] : [mx, my];
        this.pointer.x = clamp(this.pointer.x + gx * k, 0, this.view.W);
        this.pointer.y = clamp(this.pointer.y + gy * k, 0, this.view.H);
        this.pointer.inside = true;
        d.x = e.clientX; d.y = e.clientY;
      }, opt);
      const end = (e) => { if (this._drag?.id === e.pointerId) this._drag = null; };
      document.addEventListener('pointerup', end, opt);
      document.addEventListener('pointercancel', end, opt);
    }

    /** 화면 픽셀을 1280x720 논리 좌표로 변환한다. */
    _move(e) {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const u = this.rotated ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      const v = this.rotated ? (r.right - e.clientX) / r.width : (e.clientY - r.top) / r.height;
      this.pointer.x = u * this.view.W;
      this.pointer.y = v * this.view.H;
      this.pointer.inside = true;
    }

    /** HTML 버튼도 같은 큐를 거치게 해 입력 경로를 하나로 유지한다. */
    inject(type) { this._push(type, true); }

    drain() { return this._queue.splice(0); }
    flush() { this._queue.length = 0; }
    dispose() { this._abort.abort(); }
  }

  BB.InputManager = InputManager;
})(globalThis.BB = globalThis.BB || {});
