import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { PortalDelPacienteService } from '../../../../api/generated/api/portal-del-paciente.service';
import { PortalTratamientoResponse } from '../../../../api/generated/model/portal-tratamiento-response';
import { MarcaStore } from '../../../../core/services/marca.store';
import { Icono } from '../../../../shared/components/icono/icono';
import { TarjetaDeTurno } from '../../components/tarjeta-de-turno/tarjeta-de-turno';
import { mensajeDelPortal } from '../../models/portal-errors';

/** Cómo va el tratamiento: sesiones hechas de las previstas, por práctica. Nada clínico. */
@Component({
  selector: 'app-portal-tratamiento',
  imports: [TarjetaDeTurno, Icono],
  templateUrl: './tratamiento-page.html',
  styleUrl: '../portal-pagina.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TratamientoPage implements OnInit {
  private readonly api = inject(PortalDelPacienteService);
  protected readonly marca = inject(MarcaStore);

  protected readonly tratamientos = signal<PortalTratamientoResponse[]>([]);
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.tratamientos.set(await firstValueFrom(this.api.listarTratamientosDelPortal()));
    } catch (error) {
      this.error.set(mensajeDelPortal(error));
    } finally {
      this.cargando.set(false);
    }
  }

  protected porcentaje(realizadas = 0, planificadas = 0): number {
    return planificadas > 0 ? Math.min(100, Math.round((realizadas / planificadas) * 100)) : 0;
  }
}
