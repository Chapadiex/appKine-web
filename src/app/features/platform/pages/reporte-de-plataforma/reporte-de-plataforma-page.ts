import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';

import { PlataformaService } from '../../../../api/generated/api/plataforma.service';
import { ReportePlataformaResponse } from '../../../../api/generated/model/reporte-plataforma-response';
import { ReporteCantidadResponse } from '../../../../api/generated/model/reporte-cantidad-response';
import { PlanesService } from '../../../../api/generated/api/planes.service';
import { PlanResponse } from '../../../../api/generated/model/plan-response';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import {
  BarraDeGrafico,
  GraficoDeBarras,
} from '../../../../shared/components/grafico-de-barras/grafico-de-barras';
import { Icono, NombreDeIcono } from '../../../../shared/components/icono/icono';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { Torta } from '../../components/torta/torta';
import { nombreVisibleDePlan, planesOfrecidos } from '../../models/contratacion';

type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'error' }
  | { readonly tipo: 'listo'; readonly datos: ReportePlataformaResponse };

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const ROTULOS: Readonly<Record<string, string>> = {
  PRUEBA: 'En prueba',
  ACTIVA: 'Activa',
  SUSPENDIDA: 'Suspendida',
  CANCELADA: 'Cancelada',
  KINESIOLOGIA: 'Kinesiología',
  ACTIVIDADES: 'Actividades',
  AMBOS: 'Ambos servicios',
  CON_IA: 'Con IA integrada',
  CON_IA_PROPIA: 'Con IA (su key)',
  SIN_IA: 'Sin IA',
};

/** Una fila de un reparto: rótulo, cantidad y su parte del total, para la barra horizontal. */
interface Parte {
  readonly rotulo: string;
  readonly cantidad: number;
  readonly porcentaje: number;
}

/**
 * Reporte de la plataforma en un solo tablero (01/12/2026, skill `dataviz`): indicadores del momento,
 * ingresos y vencidos por mes, altas y bajas, centros por tipo, embudo de pruebas, vencimientos y
 * cargos pendientes. Los filtros de arriba recortan todo; el rango de meses, las series.
 */
@Component({
  selector: 'app-reporte-de-plataforma-page',
  imports: [Ayuda, CabeceraDePagina, GraficoDeBarras, Icono, Torta],
  templateUrl: './reporte-de-plataforma-page.html',
  styleUrl: './reporte-de-plataforma-page.css',
})
export class ReporteDePlataformaPage implements OnInit {
  private readonly plataforma = inject(PlataformaService);
  private readonly catalogoDePlanes = inject(PlanesService);

  protected readonly desde = signal('');
  protected readonly hasta = signal('');
  protected readonly plan = signal('');
  protected readonly servicio = signal('');
  protected readonly ia = signal('');
  protected readonly planes = signal<readonly PlanResponse[]>([]);
  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  /** La tarjeta ampliada (a todo el ancho y más alta), o ninguna. */
  protected readonly ampliada = signal<string | null>(null);

  protected ampliar(id: string): void {
    this.ampliada.update((actual) => (actual === id ? null : id));
  }
  private pedido: Subscription | null = null;

  protected readonly datos = computed(() => {
    const e = this.estado();
    return e.tipo === 'listo' ? e.datos : null;
  });

  ngOnInit(): void {
    this.catalogoDePlanes.listPlans().subscribe({
      next: (planes) => this.planes.set(planesOfrecidos(planes)),
      error: () => this.planes.set([]),
    });
    this.cargar();
  }

  protected filtrar(campo: 'desde' | 'hasta' | 'plan' | 'servicio' | 'ia', valor: string): void {
    ({
      desde: this.desde,
      hasta: this.hasta,
      plan: this.plan,
      servicio: this.servicio,
      ia: this.ia,
    })[campo].set(valor);
    this.cargar();
  }

  protected limpiar(): void {
    for (const s of [this.desde, this.hasta, this.plan, this.servicio, this.ia]) s.set('');
    this.cargar();
  }

  protected cargar(): void {
    this.estado.set({ tipo: 'cargando' });
    this.pedido?.unsubscribe();
    const servicio = this.servicio();
    this.pedido = this.plataforma
      .getReporteDePlataforma({
        ...(this.desde() ? { desde: this.desde() } : {}),
        ...(this.hasta() ? { hasta: this.hasta() } : {}),
        ...(this.plan() ? { plan: this.plan() } : {}),
        ...(servicio === 'KINESIOLOGIA' || servicio === 'ACTIVIDADES' ? { servicio } : {}),
        ...(this.ia() ? { ia: this.ia() === 'si' } : {}),
      })
      .subscribe({
        next: (datos) => this.estado.set({ tipo: 'listo', datos }),
        error: () => this.estado.set({ tipo: 'error' }),
      });
  }

  // ---- Series por mes, para el gráfico de barras compartido ----------------------------

  protected serie(
    campo: 'cobradoUsd' | 'cobradoArs' | 'vencidoUsd' | 'altas' | 'bajas',
    moneda: 'usd' | 'ars' | null,
  ): BarraDeGrafico[] {
    return (this.datos()?.meses ?? []).map((m) => {
      const valor = Number(m[campo] ?? 0);
      return {
        etiqueta: this.mesCorto(m.mes),
        detalle: this.mesLargo(m.mes),
        valor,
        texto:
          moneda === 'usd'
            ? this.dolares(valor)
            : moneda === 'ars'
              ? this.pesos(valor)
              : String(valor),
      };
    });
  }

  protected totalDe(
    campo: 'cobradoUsd' | 'cobradoArs' | 'vencidoUsd' | 'altas' | 'bajas' | 'subidas' | 'bajadas',
  ): number {
    return (this.datos()?.meses ?? []).reduce((s, m) => s + Number(m[campo] ?? 0), 0);
  }

  // ---- Repartos (foto de hoy) -----------------------------------------------------------

  protected partes(lista: readonly ReporteCantidadResponse[] | undefined, planes = false): Parte[] {
    const total = (lista ?? []).reduce((s, c) => s + (c.cantidad ?? 0), 0);
    return (lista ?? []).map((c) => ({
      rotulo: planes ? nombreVisibleDePlan(c.clave) : (ROTULOS[c.clave ?? ''] ?? c.clave ?? ''),
      cantidad: c.cantidad ?? 0,
      porcentaje: total === 0 ? 0 : Math.round(((c.cantidad ?? 0) / total) * 100),
    }));
  }

  protected embudo(): Parte[] {
    const e = this.datos()?.embudo;
    if (!e) return [];
    // El tope es el mayor de los cuatro: en prueba hoy puede superar a los pedidos del rango.
    const tope = Math.max(e.pedidos ?? 0, e.aprobados ?? 0, e.enPrueba ?? 0, e.convertidos ?? 0, 1);
    return [
      { rotulo: 'Pedidos recibidos', cantidad: e.pedidos ?? 0 },
      { rotulo: 'Aprobados', cantidad: e.aprobados ?? 0 },
      { rotulo: 'En prueba hoy', cantidad: e.enPrueba ?? 0 },
      { rotulo: 'Pasaron a pago', cantidad: e.convertidos ?? 0 },
    ].map((p) => ({ ...p, porcentaje: Math.round((p.cantidad / tope) * 100) }));
  }

  protected conversion(): string {
    const e = this.datos()?.embudo;
    if (!e?.aprobados) return '—';
    return `${Math.round(((e.convertidos ?? 0) / e.aprobados) * 100)} %`;
  }

  protected iconoDeTramo(dias: number | undefined): NombreDeIcono {
    return (dias ?? 0) <= 30 ? 'advertencia' : 'calendario';
  }

  // ---- Formatos -------------------------------------------------------------------------

  protected dolares(valor: number | undefined | null): string {
    if (valor === undefined || valor === null) return '—';
    return `US$ ${Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  protected pesos(valor: number | undefined | null): string {
    return valor === undefined || valor === null ? '—' : `$ ${formatearImporte(Number(valor))}`;
  }

  private mesCorto(mes: string | undefined): string {
    const [anio, m] = (mes ?? '').split('-');
    return `${MESES[Number(m) - 1] ?? m} ${anio?.slice(2) ?? ''}`;
  }

  private mesLargo(mes: string | undefined): string {
    const [anio, m] = (mes ?? '').split('-');
    return `${MESES[Number(m) - 1] ?? m} ${anio ?? ''}`;
  }

  protected readonly nombreDePlan = nombreVisibleDePlan;
}
