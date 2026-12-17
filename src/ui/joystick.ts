export interface JoystickVector {
  x: number;
  y: number;
  active: boolean;
}

export class VirtualJoystick {
  private container: HTMLDivElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private pointerId: number | null = null;
  private originX = 0;
  private originY = 0;
  private maxRadius = 38;
  public vector: JoystickVector = { x: 0, y: 0, active: false };

  constructor(parent: HTMLElement) {
    this.container = document.createElement('div');
    this.container.style.cssText =
      'position:absolute;inset:0;pointer-events:none;z-index:15;';

    this.base = document.createElement('div');
    this.base.style.cssText =
      'position:absolute;width:88px;height:88px;border-radius:50%;border:2px solid rgba(255,255,255,0.8);background:rgba(60,47,39,0.22);display:none;transform:translate(-50%,-50%);';

    this.knob = document.createElement('div');
    this.knob.style.cssText =
      'position:absolute;width:40px;height:40px;border-radius:50%;background:rgba(255,249,239,0.92);border:2px solid #d9c3a3;left:50%;top:50%;transform:translate(-50%,-50%);';

    this.base.appendChild(this.knob);
    this.container.appendChild(this.base);
    parent.appendChild(this.container);

    this.bindEvents();
  }

  private bindEvents(): void {
    const onDown = (e: PointerEvent) => {
      // 왼쪽 아래 영역 터치 시에만 가상 조이스틱 활성화
      if (this.pointerId !== null) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('.interactive')) return;
      if (e.clientX > window.innerWidth * 0.55 || e.clientY < window.innerHeight * 0.35) return;

      this.pointerId = e.pointerId;
      this.originX = e.clientX;
      this.originY = e.clientY;
      this.base.style.left = `${this.originX}px`;
      this.base.style.top = `${this.originY}px`;
      this.base.style.display = 'block';
      this.knob.style.left = '50%';
      this.knob.style.top = '50%';
      this.vector = { x: 0, y: 0, active: true };
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.originX;
      const dy = e.clientY - this.originY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.maxRadius);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;

      this.knob.style.left = `${44 + kx}px`;
      this.knob.style.top = `${44 + ky}px`;

      if (dist > 6) {
        this.vector = {
          x: kx / this.maxRadius,
          y: ky / this.maxRadius,
          active: true,
        };
      } else {
        this.vector = { x: 0, y: 0, active: true };
      }
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== this.pointerId) return;
      this.pointerId = null;
      this.base.style.display = 'none';
      this.vector = { x: 0, y: 0, active: false };
    };

    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  setVisible(visible: boolean): void {
    this.container.style.display = visible ? 'block' : 'none';
    if (!visible) {
      this.pointerId = null;
      this.base.style.display = 'none';
      this.vector = { x: 0, y: 0, active: false };
    }
  }
}
