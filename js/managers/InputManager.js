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
      this.rotated = false;  // 세로로 든 휴대폰에서 화면을 90도 눕혀 그리는 중인지
      this._finger = null;   // 조준점이 따라가는 손가락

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
        if (e.code === 'KeyV') this._push('review'); // 비디오 판독 요청
        const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code); // 수비할 때 구종 선택
        if (n >= 0) this._push('pitchType', true, false, BB.ACE_PITCHES[n]);
        if (e.code === 'KeyM') this._push('mute');
        if (e.code === 'Enter') this._push('start');
      }, opt);
    }

    /**
     * @param {boolean} key 마우스가 아니라 키보드나 화면 버튼에서 온 입력인지
     * @param {boolean} tap 손가락으로 화면을 직접 누른 입력인지
     */
    _push(type, key = false, tap = false, value = null) {
      if (this._queue.length < 8) this._queue.push({ type, key, tap, value, x: this.pointer.x, y: this.pointer.y });
    }

    /**
     * 터치 조작. 화면을 누르면 그 자리가 곧 조준점이고 바로 스윙(격투에서는 공격)한다.
     * 누른 채 움직이면 조준점이 손가락을 따라가므로 번트에서 배트 위치를 고칠 수 있다.
     * 가장 나중에 닿은 손가락만 따라가 다른 손가락이 화면에 얹혀 있어도 입력이 막히지 않는다.
     */
    _bindTouch(opt) {
      document.addEventListener('pointerdown', (e) => {
        this.touch = e.pointerType === 'touch';
        if (!this.touch || e.target.closest('button, label, input, .cover, .panel, #title')) return;
        this._finger = e.pointerId;
        this._move(e);
        this._push('primary', false, true);
      }, opt);
      document.addEventListener('pointermove', (e) => { if (e.pointerId === this._finger) this._move(e); }, opt);
      const end = (e) => { if (e.pointerId === this._finger) this._finger = null; };
      document.addEventListener('pointerup', end, opt);
      document.addEventListener('pointercancel', end, opt);
    }

    /** 화면 픽셀을 1280x720 논리 좌표로 변환한다. */
    _move(e) {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const u = this.rotated ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      const v = this.rotated ? (r.right - e.clientX) / r.width : (e.clientY - r.top) / r.height;
      // 손가락은 구장 밖 여백을 누를 수도 있어 화면 안으로 제한한다.
      this.pointer.x = BB.M.clamp(u, 0, 1) * this.view.W;
      this.pointer.y = BB.M.clamp(v, 0, 1) * this.view.H;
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
