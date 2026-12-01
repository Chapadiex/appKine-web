import { RouterLink } from '@angular/router';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { PortalTurnoResponse } from '../../../../api/generated/model/portal-turno-response';
import { Icono } from '../../../../shared/components/icono/icono';
import { enlaceAgregarAGoogleCalendar } from '../../../../shared/utils/enlace-de-calendario';
import { diaYHora } from '../../models/fechas';

/** Un turno del paciente: cuándo, qué, con quién y dónde; y cancelarlo si todavía se puede. */
@Component({
  selector: 'app-tarjeta-de-turno',
  imports: [Icono, RouterLink],
  templateUrl: './tarjeta-de-turno.html',
  styleUrl: './tarjeta-de-turno.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TarjetaDeTurno {
  readonly turno = input.required<PortalTurnoResponse>();
  /** Teléfono del centro, para cuando ya no se puede cancelar desde el portal. */
  readonly telefono = input<string | null | undefined>(null);
  readonly ocupado = input(false);
  /** Versión resumen (inicio): sin acciones, con un enlace a Mis turnos. */
  readonly resumen = input(false);
  readonly cancelar = output<PortalTurnoResponse>();

  protected readonly confirmando = signal(false);

  protected readonly cuando = computed(() => diaYHora(this.turno().inicio, this.turno().timezone));
  protected readonly cancelableHasta = computed(() =>
    diaYHora(this.turno().cancelableHasta, this.turno().timezone),
  );
  protected readonly vivo = computed(() =>
    ['RESERVADO', 'CONFIRMADO'].includes(this.turno().estado ?? ''),
  );
  protected readonly estado = computed(() => {
    switch (this.turno().estado) {
      case 'CONFIRMADO':
        return 'Confirmado';
      case 'CANCELADO':
        return 'Cancelado';
      case 'AUSENTE':
        return 'Ausente';
      default:
        return 'Reservado';
    }
  });
  protected readonly calendario = computed(() => {
    const t = this.turno();
    if (!t.inicio || !t.fin || !this.vivo()) {
      return null;
    }
    return enlaceAgregarAGoogleCalendar({
      titulo: `${t.ofertaNombre ?? 'Turno'} · ${t.consultorioNombre ?? ''}`.trim(),
      inicio: t.inicio,
      fin: t.fin,
      lugar: t.direccion ?? t.consultorioNombre ?? null,
    });
  });

  protected confirmar(): void {
    this.confirmando.set(false);
    this.cancelar.emit(this.turno());
  }
}
