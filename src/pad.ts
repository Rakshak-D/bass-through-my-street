/** Arrow keys, WASD or a thumb: one steering answer, x right and y away from you, each -1 to 1. */
export class Steering {
  private keys = new Set<string>();
  private thumb: [number, number] = [0, 0];
  private knob: HTMLElement;
  /** Fires on the first push, whatever it came from. */
  onStart: () => void = () => {};
  /** The speaker in the middle was pressed. */
  onMiddle: () => void = () => {};

  constructor(private pad: HTMLElement) {
    this.knob = pad.querySelector('.knob')!;
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      let x = (e.clientX - r.left) / r.width * 2 - 1, y = 1 - (e.clientY - r.top) / r.height * 2;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      this.thumb = len < (this.thumb[0] || this.thumb[1] ? 0.14 : 0.4) ? [0, 0] : [x, y];
      this.show();
      if (this.thumb[0] || this.thumb[1]) this.onStart();
    };
    let down = 0, middle = false;
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      pad.classList.add('held');
      down = performance.now();
      move(e);
      middle = !this.thumb[0] && !this.thumb[1];
    });
    pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) move(e); });
    const drop = () => { this.thumb = [0, 0]; pad.classList.remove('held'); this.show(); };
    pad.addEventListener('pointerup', () => {
      const short = 190 - (performance.now() - down);
      if (this.thumb[0] || this.thumb[1]) middle = false;
      if (middle) this.onMiddle();
      // A quick tap on an arrow still goes somewhere: one good step.
      if (short > 0 && !middle) setTimeout(drop, short); else drop();
    });
    pad.addEventListener('pointercancel', drop);
    addEventListener('blur', () => { this.keys.clear(); drop(); });
  }

  static readonly KEYS: Record<string, string> = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', KeyQ: 'turnl', KeyE: 'turnr',
  };

  key(code: string, down: boolean): boolean {
    const k = Steering.KEYS[code];
    if (!k) return false;
    if (down) this.keys.add(k); else this.keys.delete(k);
    this.show();
    if (down && !k.startsWith('turn')) this.onStart();
    return true;
  }

  private show() {
    const [x, y] = this.push();
    this.knob.style.transform = `translate(${x * 26}px, ${-y * 26}px)`;
    for (const [name, on] of [['up', y > 0.3], ['down', y < -0.3], ['left', x < -0.3], ['right', x > 0.3]] as const) this.pad.querySelector(`.${name}`)!.classList.toggle('on', on);
  }

  push(): [number, number] {
    const has = (k: string) => (this.keys.has(k) ? 1 : 0);
    const x = has('right') - has('left') + this.thumb[0], y = has('up') - has('down') + this.thumb[1];
    const len = Math.hypot(x, y);
    return len > 1 ? [x / len, y / len] : [x, y];
  }

  /** Lets go of everything. */
  release() {
    this.keys.clear();
    this.thumb = [0, 0];
    this.show();
  }

  turn() {
    return (this.keys.has('turnr') ? 1 : 0) - (this.keys.has('turnl') ? 1 : 0);
  }
}
