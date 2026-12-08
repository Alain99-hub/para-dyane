import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { RevealObserverService } from '../../../core/services/reveal-observer.service';
import { prefersReducedMotion } from '../../../core/utils/motion';

interface Mote {
  x: number;
  y: number;
  /** Velocidad del estallido; se frena sola hasta quedar en la deriva normal. */
  vx: number;
  vy: number;
  radius: number;
  drift: number;
  rise: number;
  alpha: number;
  phase: number;
  heart: boolean;
  tint: number;
}

/** Punto (px, relativo al lienzo) desde el que estallan las motas. */
export interface BurstOrigin {
  readonly x: number;
  readonly y: number;
}

const TINTS = ['233, 194, 124', '232, 120, 143', '255, 243, 230'] as const;
const HEART_FILL = 'rgb(232, 120, 143)';

/** Motas que salen disparadas en el estallido y cuánto se frenan por fotograma. */
const BURST_COUNT = 24;
const BURST_DRAG = 0.935;

/** Lado (px) del sprite de brillo pre-renderizado: cubre el halo mayor a 2x. */
const SPRITE_SIZE = 64;

/**
 * Motas de luz cálidas que acompañan a la tarjeta y al veredicto final.
 *
 * Discretas a propósito: unas pocas partículas a la deriva y algún corazón
 * diminuto entre ellas, nada de lluvia de emojis. Con `burst` estallan una vez
 * desde un punto y luego se quedan flotando con las demás.
 *
 * Rendimiento: el bucle vive fuera de la zona de Angular, el tamaño se mide
 * sólo cuando cambia (ResizeObserver) y el halo de cada color se dibuja una
 * sola vez en un sprite. Se detiene cuando la sección sale de pantalla.
 */
@Component({
  selector: 'app-particles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #surface aria-hidden="true"></canvas>`,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
      display: block;
    }

    canvas {
      width: 100%;
      height: 100%;
    }

    @media (prefers-reduced-motion: reduce) {
      :host {
        display: none;
      }
    }
  `,
})
export class ParticlesComponent {
  private readonly zone = inject(NgZone);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly observer = inject(RevealObserverService);

  /** El lienzo sólo se anima mientras esté activo. */
  readonly active = input(false);
  readonly count = input(34);
  /** Al recibir un punto, las motas estallan desde ahí (una vez por valor). */
  readonly burst = input<BurstOrigin | null>(null);

  private readonly surface = viewChild.required<ElementRef<HTMLCanvasElement>>('surface');
  private readonly inView = signal(false);

  private motes: Mote[] = [];
  private sprites: HTMLCanvasElement[] = [];
  private width = 0;
  private height = 0;
  private frame = 0;
  private pendingBurst: BurstOrigin | null = null;
  private resizeObserver?: ResizeObserver;

  constructor() {
    effect(() => {
      if (this.active() && this.inView() && !prefersReducedMotion()) {
        this.start();
      } else {
        this.stop();
      }
    });

    effect(() => {
      const origin = this.burst();
      if (origin) {
        untracked(() => this.queueBurst(origin));
      }
    });

    // Fuera de pantalla no se pinta nada: se pausa el bucle y se retoma al volver.
    afterNextRender(() =>
      this.observer.observe(
        this.host.nativeElement,
        (entry) => this.inView.set(entry.isIntersecting),
        0,
      ),
    );

    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.resizeObserver?.disconnect();
      this.observer.unobserve(this.host.nativeElement);
    });
  }

  private start(): void {
    if (this.frame) {
      return;
    }

    const canvas = this.surface().nativeElement;
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }

    if (!this.motes.length) {
      this.resize(canvas);
      this.seed();
    }

    if (!this.resizeObserver && typeof ResizeObserver !== 'undefined') {
      // La primera notificación llega con el mismo tamaño: sólo se resiembra si cambió.
      this.resizeObserver = new ResizeObserver(() => {
        if (this.resize(canvas)) {
          this.seed();
        }
      });
      this.resizeObserver.observe(this.host.nativeElement);
    }

    if (this.pendingBurst) {
      this.spawnBurst(this.pendingBurst);
      this.pendingBurst = null;
    }

    this.zone.runOutsideAngular(() => {
      const render = () => {
        this.draw(context);
        this.frame = requestAnimationFrame(render);
      };
      this.frame = requestAnimationFrame(render);
    });
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Ajusta el lienzo al tamaño del host. Devuelve `true` si el tamaño cambió. */
  private resize(canvas: HTMLCanvasElement): boolean {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = this.host.nativeElement.getBoundingClientRect();

    if (width === this.width && height === this.height) {
      return false;
    }

    this.width = width;
    this.height = height;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));

    const context = canvas.getContext('2d');
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    return true;
  }

  private seed(): void {
    const { width, height } = this;
    if (!width || !height) {
      return;
    }

    const total = Math.round(this.count() * Math.min(1, width / 900 + 0.35));

    this.motes = Array.from({ length: total }, (_, index) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: 0,
      vy: 0,
      radius: 0.8 + Math.random() * 2.2,
      drift: (Math.random() - 0.5) * 0.14,
      rise: 0.09 + Math.random() * 0.26,
      alpha: 0.18 + Math.random() * 0.42,
      phase: Math.random() * Math.PI * 2,
      // Sólo uno de cada siete es un corazón, y minúsculo.
      heart: index % 7 === 3,
      tint: index % TINTS.length,
    }));
  }

  private queueBurst(origin: BurstOrigin): void {
    if (prefersReducedMotion()) {
      return;
    }

    if (this.frame) {
      this.spawnBurst(origin);
    } else {
      // El lienzo aún no arrancó (o está en pausa): estalla en cuanto empiece.
      this.pendingBurst = origin;
    }
  }

  /** Un anillo de motas y corazones sale disparado y se suma a la deriva. */
  private spawnBurst(origin: BurstOrigin): void {
    const burst = Array.from({ length: BURST_COUNT }, (_, index): Mote => {
      const angle = (index / BURST_COUNT) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 3.2 + Math.random() * 4.6;

      return {
        x: origin.x,
        y: origin.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.8,
        radius: 1.2 + Math.random() * 2,
        drift: (Math.random() - 0.5) * 0.14,
        rise: 0.12 + Math.random() * 0.22,
        alpha: 0.45 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        heart: index % 3 === 0,
        tint: index % TINTS.length,
      };
    });

    this.motes.push(...burst);
  }

  private draw(context: CanvasRenderingContext2D): void {
    const { width, height } = this;
    if (!width || !height) {
      return;
    }

    context.clearRect(0, 0, width, height);

    for (const mote of this.motes) {
      mote.x += mote.vx;
      mote.y += mote.vy;
      mote.vx *= BURST_DRAG;
      mote.vy *= BURST_DRAG;

      mote.y -= mote.rise;
      mote.phase += 0.012;
      mote.x += mote.drift + Math.sin(mote.phase) * 0.18;

      if (mote.y < -12) {
        mote.y = height + 12;
        mote.x = Math.random() * width;
      }
      if (mote.x < -12) {
        mote.x = width + 12;
      } else if (mote.x > width + 12) {
        mote.x = -12;
      }

      const twinkle = 0.65 + Math.sin(mote.phase * 1.6) * 0.35;
      const alpha = mote.alpha * twinkle;

      if (mote.heart) {
        this.drawHeart(context, mote, alpha);
      } else {
        this.drawMote(context, mote, alpha);
      }
    }

    context.globalAlpha = 1;
  }

  private drawMote(context: CanvasRenderingContext2D, mote: Mote, alpha: number): void {
    const size = mote.radius * 8;

    context.globalAlpha = alpha;
    context.drawImage(this.sprite(mote.tint), mote.x - size / 2, mote.y - size / 2, size, size);
  }

  private drawHeart(context: CanvasRenderingContext2D, mote: Mote, alpha: number): void {
    const size = mote.radius * 1.9;

    context.save();
    context.translate(mote.x, mote.y);
    context.rotate(Math.sin(mote.phase) * 0.18);
    context.globalAlpha = alpha * 0.75;
    context.fillStyle = HEART_FILL;

    context.beginPath();
    context.moveTo(0, size * 0.85);
    context.bezierCurveTo(-size * 1.5, -size * 0.2, -size * 0.5, -size * 1.2, 0, -size * 0.35);
    context.bezierCurveTo(size * 0.5, -size * 1.2, size * 1.5, -size * 0.2, 0, size * 0.85);
    context.closePath();
    context.fill();
    context.restore();
  }

  /** Halo radial de un color, dibujado una sola vez y reutilizado con `drawImage`. */
  private sprite(tint: number): HTMLCanvasElement {
    let sprite = this.sprites[tint];

    if (!sprite) {
      sprite = document.createElement('canvas');
      sprite.width = SPRITE_SIZE;
      sprite.height = SPRITE_SIZE;

      const context = sprite.getContext('2d');
      if (context) {
        const half = SPRITE_SIZE / 2;
        const glow = context.createRadialGradient(half, half, 0, half, half, half);
        glow.addColorStop(0, `rgba(${TINTS[tint]}, 1)`);
        glow.addColorStop(1, `rgba(${TINTS[tint]}, 0)`);
        context.fillStyle = glow;
        context.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      }

      this.sprites[tint] = sprite;
    }

    return sprite;
  }
}
