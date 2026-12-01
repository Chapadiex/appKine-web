import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { PortalDelPacienteService } from '../../api/generated/api/portal-del-paciente.service';
import { PortalInicioResponse } from '../../api/generated/model/portal-inicio-response';
import { RUTA_LOGIN } from '../../core/models/rutas';
import { AvisosStore } from '../../core/services/avisos.store';
import { SessionService } from '../../core/services/session.service';
import { esSinAcceso, mensajeDelPortal } from './models/portal-errors';

/**
 * Lo que el portal sabe del paciente al entrar: nombre, centro y las reglas para reservar y
 * cancelar. Vive mientras vive el shell (se provee en él): al salir del portal no queda nada.
 */
@Injectable()
export class PortalStore {
  private readonly api = inject(PortalDelPacienteService);
  private readonly session = inject(SessionService);
  private readonly avisos = inject(AvisosStore);
  private readonly router = inject(Router);

  readonly inicio = signal<PortalInicioResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      this.inicio.set(await firstValueFrom(this.api.getInicioDelPortal()));
    } catch (error) {
      if (esSinAcceso(error)) {
        await this.salirSinAcceso();
        return;
      }
      this.error.set(mensajeDelPortal(error));
    } finally {
      this.cargando.set(false);
    }
  }

  /** El centro quitó el acceso o apagó el portal: se cierra la sesión con un aviso claro. */
  async salirSinAcceso(): Promise<void> {
    this.avisos.error('Tu acceso al portal ya no está activo', {
      descripcion: 'Si creés que es un error, consultá con tu centro.',
    });
    try {
      await firstValueFrom(this.session.logout());
    } finally {
      await this.router.navigateByUrl(RUTA_LOGIN);
    }
  }
}
