import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { MarcaStore } from '../../../../core/services/marca.store';
import { Icono } from '../../../../shared/components/icono/icono';
import { TarjetaDeTurno } from '../../components/tarjeta-de-turno/tarjeta-de-turno';
import { diaYHora } from '../../models/fechas';
import { PortalStore } from '../../portal.store';

/** Lo primero que ve el paciente: su próximo turno, cómo va su tratamiento y sus clases. */
@Component({
  selector: 'app-portal-inicio',
  imports: [RouterLink, TarjetaDeTurno, Icono],
  templateUrl: './inicio-page.html',
  styleUrl: '../portal-pagina.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InicioPage {
  protected readonly store = inject(PortalStore);
  protected readonly marca = inject(MarcaStore);

  protected readonly inicio = this.store.inicio;
  protected readonly avance = computed(() => {
    const servicios = (this.inicio()?.tratamientos ?? []).flatMap((t) => t.servicios ?? []);
    const realizadas = servicios.reduce((s, x) => s + (x.realizadas ?? 0), 0);
    const planificadas = servicios.reduce((s, x) => s + (x.planificadas ?? 0), 0);
    return planificadas > 0 ? { realizadas, planificadas } : null;
  });
  protected readonly proximaClase = computed(() => {
    const clase = this.inicio()?.proximaClase;
    return clase ? `${clase.titulo} · ${diaYHora(clase.inicio, undefined)}` : null;
  });
}
