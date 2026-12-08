import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { BIRTHDAY } from '../../../data/dossier.data';

/**
 * Portada de la tarjeta: un sobre con la vela encendida.
 *
 * Con `opening` se apaga la vela, la solapa se levanta, la carta asoma por
 * arriba y el sobre se retira. La tarjeta decide cuándo mostrar el interior
 * (ver `OPENING_MS`); este componente sólo pide abrirlo.
 */
@Component({
  selector: 'app-card-envelope',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './card-envelope.component.html',
  styleUrl: './card-envelope.component.scss',
})
export class CardEnvelopeComponent {
  protected readonly card = BIRTHDAY;

  /** La apertura está en marcha: corre la secuencia y el botón se retira. */
  readonly opening = input(false);

  /** La lectora pulsó «Abrir tarjeta». */
  readonly openCard = output<void>();
}
