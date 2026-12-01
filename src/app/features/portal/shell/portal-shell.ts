import { ChangeDetectionStrategy, Component, OnInit, inject, isDevMode } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { MarcaStore } from '../../../core/services/marca.store';
import { Icono } from '../../../shared/components/icono/icono';
import { PortalStore } from '../portal.store';

/**
 * El shell del portal del paciente: cabecera con la marca del centro, la pantalla, y una
 * navegación inferior fija de cuatro destinos, al alcance del pulgar. Pensado para el teléfono;
 * en escritorio, una columna centrada.
 */
@Component({
  selector: 'app-portal-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icono],
  providers: [PortalStore],
  templateUrl: './portal-shell.html',
  styleUrl: './portal-shell.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortalShell implements OnInit {
  protected readonly store = inject(PortalStore);
  protected readonly marca = inject(MarcaStore);

  protected readonly destinos = [
    { ruta: '/portal', etiqueta: 'Inicio', icono: 'organizacion', exacta: true },
    { ruta: '/portal/turnos', etiqueta: 'Turnos', icono: 'calendario', exacta: false },
    { ruta: '/portal/tratamiento', etiqueta: 'Tratamiento', icono: 'pacientes', exacta: false },
    { ruta: '/portal/clases', etiqueta: 'Clases', icono: 'actividades', exacta: false },
  ] as const;

  ngOnInit(): void {
    this.store.cargar();
    // PWA: un service worker mínimo, sin caché de datos (public/sw.js). Se registra acá y no en el
    // shell de la app para no sumar a la carga inicial; sólo en producción, porque en desarrollo
    // interferiría con la recarga en caliente.
    if (!isDevMode() && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }
}
