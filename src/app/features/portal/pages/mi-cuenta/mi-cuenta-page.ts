import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { RUTA_LOGIN } from '../../../../core/models/rutas';
import { PreferenciasStore } from '../../../../core/services/preferencias.store';
import { SessionService } from '../../../../core/services/session.service';
import { Icono } from '../../../../shared/components/icono/icono';
import { InstalarApp } from '../../components/instalar-app/instalar-app';
import { PortalStore } from '../../portal.store';

/**
 * Mi cuenta: reglas del centro, tema claro u oscuro (claro por defecto), cambiar la contraseña,
 * instalar la app y cerrar sesión.
 */
@Component({
  selector: 'app-portal-mi-cuenta',
  imports: [RouterLink, InstalarApp, Icono],
  templateUrl: './mi-cuenta-page.html',
  styleUrl: '../portal-pagina.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiCuentaPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly store = inject(PortalStore);
  protected readonly preferencias = inject(PreferenciasStore);
  protected readonly saliendo = signal(false);

  protected async salir(): Promise<void> {
    this.saliendo.set(true);
    try {
      await firstValueFrom(this.session.logout());
    } finally {
      await this.router.navigateByUrl(RUTA_LOGIN);
    }
  }
}
