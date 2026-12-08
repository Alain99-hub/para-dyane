import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';

import { AudioService } from '../../../core/services/audio.service';
import { prefersReducedMotion } from '../../../core/utils/motion';
import { injectVisibility } from '../../../core/utils/visibility';

/** Instante del impacto dentro de `stamp-in` (retardo + 78 % de 720 ms, ver SCSS). */
const IMPACT_MS = 450 + 560;

/** Sello de caucho que se estampa sobre el documento al entrar en pantalla. */
@Component({
  selector: 'app-stamp',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stamp.component.html',
  styleUrl: './stamp.component.scss',
})
export class StampComponent {
  private readonly audio = inject(AudioService);

  readonly label = input.required<string>();
  readonly sub = input<string | null>(null);
  /** `resolved` usa la paleta cálida del cierre; `alert` la roja del informe. */
  readonly tone = input<'resolved' | 'alert'>('resolved');
  /**
   * Compuerta externa: el sello no cae hasta que su contenedor está a la vista
   * (si no, podría estamparse mientras el cierre sigue invisible).
   */
  readonly armed = input(true);

  /** El sello tocó el papel: momento para que el entorno acuse el golpe. */
  readonly landed = output<void>();

  private readonly visible = injectVisibility(0.4);
  protected readonly stamped = computed(() => this.visible() && this.armed());

  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      if (!this.stamped()) {
        return;
      }

      untracked(() => {
        this.audio.play('stamp');

        if (!prefersReducedMotion()) {
          this.timer = setTimeout(() => this.landed.emit(), IMPACT_MS);
        }
      });
    });

    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }
}
