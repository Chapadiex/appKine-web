import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ResumenDeFinanciador } from '../../../../api/generated/model/resumen-de-financiador';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import {
  ETIQUETA_PESTANAS_DE_ECONOMIA,
  pestanasDeEconomia,
} from '../../models/pestanas-de-economia';
import { PESTANAS_DE_PRESENTACIONES } from '../../models/pestanas-de-presentaciones';
import { errorSinContexto, traducirErrorPresentacion } from '../../models/presentacion-errors';
import { PresentacionesApi } from '../../services/presentaciones-api';

type Carga = { tipo: 'cargando' } | { tipo: 'listo' } | { tipo: 'error'; mensaje: string };

type Mostrar = 'todas' | 'deben' | 'al-dia';

/** Lo que falta cobrar de una obra social: un saldo positivo es deuda. */
export function debe(fila: ResumenDeFinanciador): boolean {
  return (fila.saldo ?? 0) > 0;
}

/**
 * Que obra social esta al dia y cual debe: una fila por obra social con lo presentado, lo cobrado,
 * lo debitado o retenido y el saldo. Al tocar una se abre su estado de cuenta, donde se registra el
 * pago. De toda la organizacion, igual que el estado de cuenta (contrato 0.235.0).
 */
@Component({
  selector: 'app-obras-sociales-page',
  imports: [
    CabeceraDePagina,
    Ayuda,
    Alerta,
    EstadoVacio,
    Filtros,
    Icono,
    Pestanas,
    ColumnaOrdenable,
    PieDeTabla,
    RouterLink,
  ],
  templateUrl: './obras-sociales-page.html',
  styleUrls: ['../../billing.css', '../../economia.css', './obras-sociales-page.css'],
})
export class ObrasSocialesPage {
  protected readonly pestanas = pestanasDeEconomia(inject(PermissionsStore));
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_ECONOMIA;
  protected readonly subpestanas = PESTANAS_DE_PRESENTACIONES;

  private readonly api = inject(PresentacionesApi);
  private readonly tenant = inject(TenantContextStore);

  protected readonly carga = signal<Carga>({ tipo: 'cargando' });
  protected readonly filas = signal<readonly ResumenDeFinanciador[]>([]);
  protected readonly busqueda = signal('');
  protected readonly mostrar = signal<Mostrar>('todas');
  protected readonly debe = debe;

  protected readonly totalAdeudado = computed(() =>
    this.filas().reduce((suma, fila) => suma + Math.max(0, fila.saldo ?? 0), 0),
  );
  protected readonly cuantasDeben = computed(() => this.filas().filter(debe).length);

  protected readonly visibles = computed(() => {
    const texto = normalizar(this.busqueda());
    const mostrar = this.mostrar();
    return this.filas().filter(
      (fila) =>
        (mostrar === 'todas' || (mostrar === 'deben') === debe(fila)) &&
        (texto === '' || normalizar(fila.financiadorNombre ?? '').includes(texto)),
    );
  });

  protected readonly tabla = tablaLocal(this.visibles, {
    columnas: {
      obraSocial: (fila) => fila.financiadorNombre,
      presentado: (fila) => fila.totalPresentado,
      cobrado: (fila) => fila.totalCobrado,
      descontado: (fila) => descontado(fila),
      saldo: (fila) => fila.saldo,
      sinPresentar: (fila) => fila.sinPresentar,
    },
  });

  constructor() {
    effect(() => {
      // Al cambiar de sede se vuelve a leer: la pantalla no guarda nada de la anterior.
      this.tenant.consultorioId();
      untracked(() => this.cargar());
    });
  }

  protected cargar(): void {
    const consultorioId = this.tenant.consultorioId();
    if (consultorioId === null) {
      this.carga.set({ tipo: 'error', mensaje: errorSinContexto().mensaje });
      return;
    }
    this.carga.set({ tipo: 'cargando' });
    this.api.estadosDeCuenta(consultorioId).subscribe({
      next: (filas) => {
        this.filas.set(filas);
        this.carga.set({ tipo: 'listo' });
      },
      error: (error: unknown) => {
        this.filas.set([]);
        this.carga.set({ tipo: 'error', mensaje: traducirErrorPresentacion(error).mensaje });
      },
    });
  }

  protected cambiarBusqueda(evento: Event): void {
    this.busqueda.set((evento.target as HTMLInputElement).value);
  }

  protected cambiarMostrar(evento: Event): void {
    this.mostrar.set((evento.target as HTMLSelectElement).value as Mostrar);
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.mostrar.set('todas');
  }

  protected importe(valor: number | undefined): string {
    return importeEnPalabras(valor, 'ARS');
  }

  protected descontado(fila: ResumenDeFinanciador): number {
    return descontado(fila);
  }
}

/** Debitado mas retenido: lo que la obra social no va a pagar. */
function descontado(fila: ResumenDeFinanciador): number {
  return (fila.totalDebitado ?? 0) + (fila.totalRetenido ?? 0);
}

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
