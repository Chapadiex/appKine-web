import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap, timer } from 'rxjs';

import { Icono } from '../../../../shared/components/icono/icono';
import {
  CADA_FRASE_MS,
  CANCELAR_DESDE_MS,
  SILENCIO_MS,
  fraseDeCompania,
  vistaDeLaEspera,
} from '../../models/espera-del-asistente';
import { AsistenteApi } from '../../services/asistente-api';

/** Cada cuánto se pregunta por el progreso; el primero, apenas sale la consulta. */
const PRIMER_PEDIDO_MS = 400;
const CADA_PEDIDO_MS = 800;
const TIC_MS = 250;

/**
 * La espera de una respuesta del asistente: lo que está haciendo, paso a paso, con los ya hechos
 * tildados, y una frase de compañía cuando un paso tarda. Como ver a alguien trabajar en el pedido.
 *
 * El lector de pantalla oye sólo los pasos reales, una vez cada uno; las frases de compañía y la
 * animación son visuales. Con movimiento reducido no se anima nada.
 */
@Component({
  selector: 'app-espera-del-asistente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icono],
  templateUrl: './espera-del-asistente.html',
  styleUrl: './espera-del-asistente.css',
})
export class EsperaDelAsistente implements OnInit {
  private readonly api = inject(AsistenteApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly consultorioId = input.required<number>();
  readonly consultaId = input.required<string>();
  /** La persona dejó de esperar: la charla corta la consulta. */
  readonly cancelar = output<void>();

  private readonly pasos = signal<readonly string[]>([]);
  protected readonly vista = computed(() => vistaDeLaEspera(this.pasos()));
  protected readonly compania = signal<string | null>(null);
  protected readonly puedeCancelar = signal(false);

  private readonly inicio = Date.now();
  private ultimoCambio = this.inicio;
  private ultimaFrase = 0;
  private frases = 0;

  ngOnInit(): void {
    timer(PRIMER_PEDIDO_MS, CADA_PEDIDO_MS)
      .pipe(
        switchMap(() =>
          this.api
            .progreso(this.consultorioId(), this.consultaId())
            .pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((progreso) => {
        if (progreso && progreso.pasos.length > this.pasos().length) {
          this.pasos.set(progreso.pasos);
          this.ultimoCambio = Date.now();
          this.compania.set(null);
        }
      });

    const tic = setInterval(() => this.alPasarElTiempo(Date.now()), TIC_MS);
    this.destroyRef.onDestroy(() => clearInterval(tic));
  }

  /** Un paso que tarda suma una frase de compañía, y cambia cada pocos segundos sin repetir. */
  private alPasarElTiempo(ahora: number): void {
    if (ahora - this.inicio >= CANCELAR_DESDE_MS && !this.puedeCancelar()) {
      this.puedeCancelar.set(true);
    }
    if (ahora - this.ultimoCambio < SILENCIO_MS) {
      return;
    }
    if (this.compania() === null || ahora - this.ultimaFrase >= CADA_FRASE_MS) {
      this.compania.set(fraseDeCompania(this.frases++));
      this.ultimaFrase = ahora;
    }
  }
}
