import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { PortalDelPacienteService } from '../../../../api/generated/api/portal-del-paciente.service';
import { PortalClasesResponse } from '../../../../api/generated/model/portal-clases-response';
import { Icono } from '../../../../shared/components/icono/icono';
import { diaYHora } from '../../models/fechas';
import { mensajeDelPortal } from '../../models/portal-errors';

/** Clases del paciente: las próximas, cómo vino en los últimos 90 días y sus pases. Solo lectura. */
@Component({
  selector: 'app-portal-clases',
  imports: [Icono],
  templateUrl: './clases-page.html',
  styleUrl: '../portal-pagina.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClasesPage implements OnInit {
  private readonly api = inject(PortalDelPacienteService);

  protected readonly clases = signal<PortalClasesResponse | null>(null);
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly cuando = (instante: string | undefined) => diaYHora(instante, undefined);

  async ngOnInit(): Promise<void> {
    try {
      this.clases.set(await firstValueFrom(this.api.listarClasesDelPortal()));
    } catch (error) {
      this.error.set(mensajeDelPortal(error));
    } finally {
      this.cargando.set(false);
    }
  }

  protected resultado(r: string | undefined): {
    texto: string;
    icono: 'exito' | 'advertencia' | 'error';
  } {
    switch (r) {
      case 'PRESENTE':
        return { texto: 'Presente', icono: 'exito' };
      case 'PRESENTE_TARDE':
        return { texto: 'Llegaste tarde', icono: 'advertencia' };
      default:
        return { texto: 'Ausente', icono: 'error' };
    }
  }
}
