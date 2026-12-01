import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { PortalDelPacienteService } from '../../../../api/generated/api/portal-del-paciente.service';
import { PortalTurnoResponse } from '../../../../api/generated/model/portal-turno-response';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { MarcaStore } from '../../../../core/services/marca.store';
import { Icono } from '../../../../shared/components/icono/icono';
import { TarjetaDeTurno } from '../../components/tarjeta-de-turno/tarjeta-de-turno';
import { mensajeDelPortal } from '../../models/portal-errors';
import { PortalStore } from '../../portal.store';

type Cuando = 'PROXIMOS' | 'PASADOS';

/** Los turnos del paciente en todas las sedes: los que vienen y los de los últimos meses. */
@Component({
  selector: 'app-portal-turnos',
  imports: [RouterLink, TarjetaDeTurno, Icono],
  templateUrl: './turnos-page.html',
  styleUrl: '../portal-pagina.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TurnosPage implements OnInit {
  private readonly api = inject(PortalDelPacienteService);
  private readonly avisos = inject(AvisosStore);
  private readonly store = inject(PortalStore);
  protected readonly marca = inject(MarcaStore);

  protected readonly cuando = signal<Cuando>('PROXIMOS');
  protected readonly turnos = signal<PortalTurnoResponse[]>([]);
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly cancelando = signal<number | null>(null);

  ngOnInit(): void {
    this.cargar();
  }

  protected elegir(cuando: Cuando): void {
    if (this.cuando() !== cuando) {
      this.cuando.set(cuando);
      this.cargar();
    }
  }

  protected async cancelar(turno: PortalTurnoResponse): Promise<void> {
    if (turno.id === undefined || this.cancelando() !== null) {
      return;
    }
    this.cancelando.set(turno.id);
    try {
      await firstValueFrom(this.api.cancelarTurnoDelPortal({ turnoId: turno.id }));
      this.avisos.exito('Turno cancelado');
      await this.cargar();
      this.store.cargar();
    } catch (error) {
      this.avisos.error('No se pudo cancelar', { descripcion: mensajeDelPortal(error) });
    } finally {
      this.cancelando.set(null);
    }
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      this.turnos.set(
        await firstValueFrom(this.api.listarTurnosDelPortal({ cuando: this.cuando() })),
      );
    } catch (error) {
      this.error.set(mensajeDelPortal(error));
    } finally {
      this.cargando.set(false);
    }
  }
}
