import {
  DestroyRef,
  Directive,
  ElementRef,
  NgZone,
  OnInit,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';

import { RevealObserverService } from '../services/reveal-observer.service';
import { prefersReducedMotion } from '../utils/motion';

/** Glifos de relleno mientras el texto se descifra. */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=/<>';

/** Cada cuánto cambian los glifos aleatorios: más rápido sería ruido, no lectura. */
const TICK_MS = 45;

/**
 * Descifra el texto al entrar en pantalla: cada carácter muestra glifos
 * aleatorios hasta que se resuelve, de izquierda a derecha.
 *
 * Es el gesto de las fases frías del expediente (máquina descifrando); las
 * fases cálidas usan fundidos suaves. El texto real está siempre en el DOM
 * antes y después, y en `aria-label` mientras dura el efecto. Con
 * `prefers-reduced-motion` no se anima.
 *
 * @example
 * ```html
 * <h2 class="phase-title" [appScramble]="phase.title"></h2>
 * ```
 */
@Directive({
  selector: '[appScramble]',
})
export class ScrambleDirective implements OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly observer = inject(RevealObserverService);
  private readonly zone = inject(NgZone);

  readonly text = input.required<string>({ alias: 'appScramble' });
  /** Compuerta externa: el descifrado espera hasta que sea `true`. */
  readonly play = input(true);
  readonly startDelay = input(0);
  /** Milisegundos por carácter (con un mínimo para textos cortos). */
  readonly speed = input(30);

  private readonly visible = signal(false);
  private frame = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private started = false;

  constructor() {
    effect(() => {
      const ready = this.visible() && this.play();

      if (!ready || this.started) {
        return;
      }

      this.started = true;
      untracked(() => {
        this.timer = setTimeout(() => this.run(this.text()), this.startDelay());
      });
    });

    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.frame);
      clearTimeout(this.timer);
      this.observer.unobserve(this.host.nativeElement);
    });
  }

  ngOnInit(): void {
    const element = this.host.nativeElement;
    // El texto real ocupa su sitio desde el principio: es lo que queda si no se anima.
    element.textContent = this.text();

    if (prefersReducedMotion()) {
      this.started = true;
      return;
    }

    this.observer.observe(
      element,
      (entry) => {
        if (entry.isIntersecting) {
          this.visible.set(true);
          this.observer.unobserve(element);
        }
      },
      0,
    );
  }

  private run(text: string): void {
    const element = this.host.nativeElement;
    const characters = [...text];
    const duration = Math.max(520, characters.length * this.speed());

    // Los glifos no miden lo mismo que las letras: se fija la altura para que
    // un cambio de línea momentáneo no empuje el resto de la página.
    element.style.minHeight = `${element.getBoundingClientRect().height}px`;
    element.setAttribute('aria-label', text);

    this.zone.runOutsideAngular(() => {
      const start = performance.now();
      let lastTick = -1;

      const step = (now: number) => {
        const elapsed = now - start;

        if (elapsed >= duration) {
          this.finish(text);
          return;
        }

        const tick = Math.floor(elapsed / TICK_MS);
        if (tick !== lastTick) {
          lastTick = tick;
          element.textContent = characters
            .map((char, index) => {
              const resolveAt = duration * (0.2 + 0.8 * (index / characters.length));
              return char.trim() === '' || elapsed >= resolveAt ? char : randomGlyph(char);
            })
            .join('');
        }

        this.frame = requestAnimationFrame(step);
      };

      this.frame = requestAnimationFrame(step);
    });
  }

  private finish(text: string): void {
    const element = this.host.nativeElement;
    element.textContent = text;
    element.style.minHeight = '';
    element.removeAttribute('aria-label');
  }
}

/** Glifo aleatorio que respeta mayúsculas y minúsculas para no alterar tanto el ancho. */
function randomGlyph(original: string): string {
  const glyph = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  return original === original.toLowerCase() ? glyph.toLowerCase() : glyph;
}
