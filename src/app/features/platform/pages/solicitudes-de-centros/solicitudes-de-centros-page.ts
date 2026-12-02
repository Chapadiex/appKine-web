import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ContadoresDePlataformaStore } from '../../../../core/services/contadores-de-plataforma.store';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Icono } from '../../../../shared/components/icono/icono';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import {
  ETIQUETA_PESTANAS_DE_PLATAFORMA,
  PESTANAS_DE_CENTROS,
} from '../../models/pestanas-de-plataforma';
import { RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA } from '../../models/rutas-de-plataforma';
import { CambiosDePlanPage } from '../cambios-de-plan/cambios-de-plan-page';
import { PedidosDePruebaPage } from '../pedidos-de-prueba/pedidos-de-prueba-page';

type Tipo = 'prueba' | 'plan';

/**
 * Bandeja única de solicitudes de centros (01/12/2026): los pedidos de prueba gratis de la página
 * pública y los pedidos de cambio de plan de los centros, que esperan una respuesta de la
 * plataforma. El tipo viaja en `?tipo=` para que las rutas viejas sigan llevando al mismo lugar.
 */
@Component({
  selector: 'app-solicitudes-de-centros-page',
  imports: [
    Ayuda,
    CabeceraDePagina,
    CambiosDePlanPage,
    Icono,
    PedidosDePruebaPage,
    Pestanas,
    RouterLink,
  ],
  templateUrl: './solicitudes-de-centros-page.html',
  styleUrl: './solicitudes-de-centros-page.css',
})
export class SolicitudesDeCentrosPage {
  private readonly router = inject(Router);
  private readonly contadores = inject(ContadoresDePlataformaStore);

  /** `?tipo=prueba|plan`. */
  readonly tipo = input<string | undefined>(undefined);

  protected readonly pestanasDePlataforma = PESTANAS_DE_CENTROS;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_PLATAFORMA;
  protected readonly rutaAlta = RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA;

  protected readonly tipoElegido = linkedSignal<Tipo>(() =>
    this.tipo() === 'plan' ? 'plan' : 'prueba',
  );

  protected readonly pedidos = computed(() => this.contadores.valor('pedidos-pendientes'));
  protected readonly cambios = computed(() => this.contadores.valor('cambios-pendientes'));

  protected elegir(tipo: Tipo): void {
    this.tipoElegido.set(tipo);
    this.router
      .navigate([], { queryParams: { tipo }, replaceUrl: true })
      .catch(() => undefined);
  }
}
