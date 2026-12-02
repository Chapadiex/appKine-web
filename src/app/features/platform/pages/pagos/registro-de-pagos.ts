import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { PlataformaService } from '../../../../api/generated/api/plataforma.service';
import { MovimientoDePlataformaResponse } from '../../../../api/generated/model/movimiento-de-plataforma-response';
import { MovimientosDePlataformaResponse } from '../../../../api/generated/model/movimientos-de-plataforma-response';
import { Icono } from '../../../../shared/components/icono/icono';
import { Paginacion } from '../../../../shared/components/paginacion/paginacion';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { formatearFecha } from '../../../../shared/utils/instantes';
import { RUTA_SUSCRIPCIONES_DE_PLATAFORMA } from '../../models/rutas-de-plataforma';

type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'error' }
  | { readonly tipo: 'listo'; readonly datos: MovimientosDePlataformaResponse };

/**
 * Registro de pagos de la plataforma (01/12/2026): cobros de la suscripción (manuales y de Mercado
 * Pago) y cargos de ajuste de todos los centros, con los totales del filtro. Cada centro abre su
 * panel en Centros y suscripciones.
 */
@Component({
  selector: 'app-registro-de-pagos',
  imports: [Icono, Paginacion, RouterLink],
  templateUrl: './registro-de-pagos.html',
  styleUrl: './registro-de-pagos.css',
})
export class RegistroDePagos implements OnInit {
  private readonly plataforma = inject(PlataformaService);

  protected readonly rutaCentros = RUTA_SUSCRIPCIONES_DE_PLATAFORMA;
  protected readonly busqueda = signal('');
  protected readonly tipo = signal('');
  protected readonly origen = signal('');

  /**
   * Cómo se muestra el origen de un movimiento. Recibe texto y no el enum generado: el contrato 0.212.0
   * declara MANUAL y MERCADO_PAGO, pero un cobro del débito automático llega como DEBITO_AUTOMATICO.
   */
  protected origenDe(origen: string | undefined): {
    nombre: string;
    globo: string;
    automatico: boolean;
  } {
    if (origen === 'DEBITO_AUTOMATICO') {
      return {
        nombre: 'Débito automático',
        globo: 'Automático: débito mensual de Mercado Pago',
        automatico: true,
      };
    }
    if (origen === 'MERCADO_PAGO') {
      return {
        nombre: 'Mercado Pago',
        globo: 'Automático: pagado por Mercado Pago',
        automatico: true,
      };
    }
    return { nombre: 'Manual', globo: 'Manual: lo cargó la plataforma', automatico: false };
  }
  protected readonly estadoFiltro = signal('');
  protected readonly desde = signal('');
  protected readonly hasta = signal('');
  protected readonly pagina = signal(0);
  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  /** Filas por página: 10 por defecto, como el resto de las tablas; se cambia desde el pie. */
  protected readonly porPagina = signal(10);

  protected cambiarPorPagina(cantidad: number): void {
    this.porPagina.set(cantidad);
    this.buscar(0);
  }

  protected readonly datos = computed(() => {
    const e = this.estado();
    return e.tipo === 'listo' ? e.datos : null;
  });

  private pedido: Subscription | null = null;

  ngOnInit(): void {
    this.buscar(0);
  }

  protected buscar(pagina = 0): void {
    this.pagina.set(pagina);
    this.estado.set({ tipo: 'cargando' });
    this.pedido?.unsubscribe();
    const q = this.busqueda().trim();
    this.pedido = this.plataforma
      .listMovimientosDePlataforma({
        ...(q ? { q } : {}),
        ...(this.tipo() ? { tipo: this.tipo() as 'COBRO' | 'CARGO' } : {}),
        ...(this.origen()
          ? { origen: this.origen() as 'MANUAL' | 'MERCADO_PAGO' | 'DEBITO_AUTOMATICO' }
          : {}),
        ...(this.estadoFiltro()
          ? { estado: this.estadoFiltro() as 'VIGENTE' | 'ANULADO' | 'PENDIENTE' | 'PAGADO' }
          : {}),
        ...(this.desde() ? { desde: this.desde() } : {}),
        ...(this.hasta() ? { hasta: this.hasta() } : {}),
        page: pagina,
        size: this.porPagina(),
      })
      .subscribe({
        next: (datos) => this.estado.set({ tipo: 'listo', datos }),
        error: () => this.estado.set({ tipo: 'error' }),
      });
  }

  /** Un filtro cambió: vuelve a la primera página. */
  protected filtrar(campo: 'tipo' | 'origen' | 'estado' | 'desde' | 'hasta', valor: string): void {
    ({
      tipo: this.tipo,
      origen: this.origen,
      estado: this.estadoFiltro,
      desde: this.desde,
      hasta: this.hasta,
    })[campo].set(valor);
    this.buscar(0);
  }

  protected limpiar(): void {
    this.busqueda.set('');
    this.tipo.set('');
    this.origen.set('');
    this.estadoFiltro.set('');
    this.desde.set('');
    this.hasta.set('');
    this.buscar(0);
  }

  protected fecha(valor: string | undefined): string {
    return formatearFecha(valor) || '—';
  }

  protected dolares(valor: number | undefined | null): string {
    if (valor === undefined || valor === null) return '—';
    return `US$ ${valor.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  protected pesos(valor: number | undefined | null): string {
    return valor === undefined || valor === null ? '—' : `$ ${formatearImporte(valor)}`;
  }

  protected importe(m: MovimientoDePlataformaResponse): string {
    if (m.importeArs !== undefined && m.importeArs !== null) return this.pesos(m.importeArs);
    const descuento = m.descuentoPorcentaje ? ` (−${m.descuentoPorcentaje} %)` : '';
    return this.dolares(m.importeUsd) + descuento;
  }

  protected concepto(m: MovimientoDePlataformaResponse): string {
    if (m.tipo === 'CARGO') return m.detalle ?? 'Cargo de ajuste';
    return m.meses === 1 ? 'Cobro de 1 mes' : `Cobro de ${m.meses ?? '?'} meses`;
  }

  protected marcaDeEstado(m: MovimientoDePlataformaResponse): { clase: string; texto: string } {
    switch (m.estado) {
      case 'VIGENTE':
        return { clase: 'marca-estado--activa', texto: 'Cobrado' };
      case 'PAGADO':
        return { clase: 'marca-estado--activa', texto: 'Pagado' };
      case 'PENDIENTE':
        return { clase: 'marca-estado--suspendida', texto: 'Pendiente' };
      default:
        return { clase: 'marca-estado--neutra', texto: 'Anulado' };
    }
  }
}
