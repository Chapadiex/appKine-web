import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { OfertaResponse } from '../../../api/generated/model/oferta-response';
import { Turno } from '../../../api/generated/model/turno';
import { TurnoDelDia } from '../../../api/generated/model/turno-del-dia';
import { Alerta } from '../../../shared/components/alerta/alerta';
import { ErrorAgenda, traducirErrorAgenda } from '../models/agenda-errors';
import { SchedulingApi } from '../services/scheduling-api';

/**
 * Cambiar la práctica de un turno desde la recepción (turno por práctica, contrato 0.222.0).
 *
 * <p>Cada turno es de una práctica y esa práctica es lo que se cobra: si el paciente venía a una
 * sesión y corresponde una evaluación, la recepción la cambia antes de que se cierre la atención.
 * El horario no cambia. Se ofrecen sólo las prácticas de la misma sede; la del turno queda afuera.
 *
 * <p>Con la atención cerrada el servidor responde 409 `turno-con-atencion-cerrada`: la deuda ya se
 * devengó y se corrige anulándola. Una versión vieja (`concurrent-modification`) cae en el mensaje
 * de conflicto de la agenda, que pide releer.
 */
@Component({
  selector: 'app-cambio-de-practica',
  imports: [Alerta],
  templateUrl: './cambio-de-practica.html',
  styleUrl: './flujo.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CambioDePractica {
  private readonly api = inject(SchedulingApi);

  readonly consultorioId = input.required<number>();
  readonly turno = input.required<TurnoDelDia>();

  /** El turno con la práctica nueva y su versión. Quien lo abrió relee la fila y la cuenta. */
  readonly cambiado = output<Turno>();
  readonly volver = output<void>();

  protected readonly practicas = signal<readonly OfertaResponse[]>([]);
  protected readonly leyendo = signal(true);
  protected readonly elegida = signal<number | null>(null);
  protected readonly enviando = signal(false);
  protected readonly error = signal<ErrorAgenda | null>(null);

  /** Las de la sede menos la que el turno ya tiene. */
  protected readonly opciones = computed(() =>
    this.practicas().filter((oferta) => oferta.id !== this.turno().ofertaId),
  );

  protected readonly actual = computed(
    () => this.turno().practicaNombre || this.turno().ofertaNombre || '',
  );

  private readonly leer = effect(() => {
    const consultorioId = this.consultorioId();
    untracked(() => {
      this.leyendo.set(true);
      this.api.ofertasAgendables(consultorioId).subscribe({
        next: (lista) => {
          this.practicas.set(lista);
          this.leyendo.set(false);
        },
        error: (error: unknown) => {
          this.leyendo.set(false);
          this.error.set(traducirErrorAgenda(error));
        },
      });
    });
  });

  protected rotulo(oferta: OfertaResponse): string {
    const nombre = oferta.nombreComercial ?? '';
    return oferta.duracionMinutos ? `${nombre} · ${oferta.duracionMinutos} min` : nombre;
  }

  protected elegir(valor: string): void {
    const id = Number(valor);
    this.elegida.set(Number.isFinite(id) && id > 0 ? id : null);
  }

  protected confirmar(): void {
    const turno = this.turno();
    const ofertaId = this.elegida();
    if (ofertaId === null || turno.id === undefined || this.enviando()) {
      return;
    }
    this.enviando.set(true);
    this.error.set(null);
    this.api
      .cambiarPractica(this.consultorioId(), turno.id, {
        ofertaId,
        expectedVersion: turno.version ?? 0,
      })
      .subscribe({
        next: (actualizado) => {
          this.enviando.set(false);
          this.cambiado.emit(actualizado);
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          this.error.set(traducirErrorAgenda(error));
        },
      });
  }
}
