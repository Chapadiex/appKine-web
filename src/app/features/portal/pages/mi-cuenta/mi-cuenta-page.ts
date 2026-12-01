import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { RUTA_LOGIN } from '../../../../core/models/rutas';
import { SessionService } from '../../../../core/services/session.service';
import { InstalarApp } from '../../components/instalar-app/instalar-app';
import { PortalStore } from '../../portal.store';

/** Mi cuenta: cerrar sesión, cambiar la contraseña e instalar la app en el teléfono. */
@Component({
  selector: 'app-portal-mi-cuenta',
  imports: [RouterLink, InstalarApp],
  templateUrl: './mi-cuenta-page.html',
  styleUrl: '../portal-pagina.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiCuentaPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly store = inject(PortalStore);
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
