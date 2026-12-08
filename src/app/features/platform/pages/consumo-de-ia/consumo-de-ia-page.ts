import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { IAIntegradaPlataformaService } from '../../../../api/generated/api/ia-integrada-plataforma.service';
import { ClienteDeIa, ClienteDeIaEstadoEnum } from '../../../../api/generated/model/cliente-de-ia';
import { PantallaDeConsumoDeIa } from '../../../../api/generated/model/pantalla-de-consumo-de-ia';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { BarraDeUso } from '../../../../shared/components/barra-de-uso/barra-de-uso';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { formatearCupo, formatearDolares, nombreDelMes } from '../../../../shared/utils/dolares';
import {
  ETIQUETA_PESTANAS_DE_PLATAFORMA,
  PESTANAS_DE_COBROS,
} from '../../models/pestanas-de-plataforma';
import { RUTA_SUSCRIPCIONES_DE_PLATAFORMA } from '../../models/rutas-de-plataforma';

type Estado = 'cargando' | 'listo' | 'error';
type Filtro = 'TODOS' | ClienteDeIaEstadoEnum;

interface MarcaDeEstado {
  readonly texto: string;
  readonly clase: 'activa' | 'suspendida' | 'revocada';
}

const MARCAS: Readonly<Record<ClienteDeIaEstadoEnum, MarcaDeEstado>> = {
  [ClienteDeIaEstadoEnum.ACTIVO]: { texto: 'Activo', clase: 'activa' },
  [ClienteDeIaEstadoEnum.CERCA_DEL_CUPO]: { texto: 'Cerca del cupo', clase: 'suspendida' },
  [ClienteDeIaEstadoEnum.CUPO_AGOTADO]: { texto: 'Cupo agotado', clase: 'revocada' },
  [ClienteDeIaEstadoEnum.FALTA_LA_CLAVE]: { texto: 'Falta la clave', clase: 'suspendida' },
};

/**
 * Plataforma → Cobros → Consumo de IA (F4, contrato 0.224.0): una fila por cliente con IA integrada
 * en el mes elegido, con consultas, costo estimado por AKINE (el que controla el cupo), costo
 * oficial de Anthropic (con demora), cupo, uso y estado. Los clientes con su key no figuran:
 * la plataforma no ve su consumo.
 */
@Component({
  selector: 'app-consumo-de-ia-page',
  imports: [
    RouterLink,
    Alerta,
    Ayuda,
    BarraDeUso,
    CabeceraDePagina,
    ColumnaOrdenable,
    EstadoVacio,
    Filtros,
    Icono,
    Pestanas,
    PieDeTabla,
  ],
  templateUrl: './consumo-de-ia-page.html',
  styleUrl: './consumo-de-ia-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConsumoDeIaPage {
  private readonly api = inject(IAIntegradaPlataformaService);

  protected readonly pestanas = PESTANAS_DE_COBROS;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_PLATAFORMA;
  protected readonly rutaDeFicha = RUTA_SUSCRIPCIONES_DE_PLATAFORMA;
  protected readonly dolares = formatearDolares;
  protected readonly cupo = formatearCupo;

  protected readonly estado = signal<Estado>('cargando');
  protected readonly pantalla = signal<PantallaDeConsumoDeIa | null>(null);
  protected readonly mensajeError = signal<string | null>(null);
  /** El mes pedido (AAAA-MM); vacío es el en curso, que es lo que el servidor devuelve solo. */
  protected readonly mes = signal('');
  protected readonly busqueda = signal('');
  protected readonly filtroEstado = signal<Filtro>('TODOS');

  protected readonly mesMostrado = computed(() => this.pantalla()?.mes ?? this.mes());
  protected readonly nombreDelMes = computed(() => nombreDelMes(this.mesMostrado()));
  protected readonly hayFiltros = computed(
    () => this.busqueda().trim() !== '' || this.filtroEstado() !== 'TODOS',
  );
  protected readonly filtrosAvanzadosActivos = computed(() =>
    Number(this.filtroEstado() !== 'TODOS'),
  );

  /** "1 sin clave · 1 cupo agotado": lo que hay que mirar primero. Vacío si no hay nada. */
  protected readonly requierenAtencion = computed(() => {
    const clientes = this.pantalla()?.clientes ?? [];
    const cuenta = (e: ClienteDeIaEstadoEnum): number =>
      clientes.filter((c) => c.estado === e).length;
    return [
      { n: cuenta(ClienteDeIaEstadoEnum.FALTA_LA_CLAVE), texto: 'sin clave' },
      { n: cuenta(ClienteDeIaEstadoEnum.CUPO_AGOTADO), texto: 'cupo agotado' },
      { n: cuenta(ClienteDeIaEstadoEnum.CERCA_DEL_CUPO), texto: 'cerca del cupo' },
    ]
      .filter(({ n }) => n !== 0)
      .map(({ n, texto }) => `${n} ${texto}`);
  });

  private readonly clientesFiltrados = computed<readonly ClienteDeIa[]>(() => {
    const buscado = normalizar(this.busqueda());
    const estado = this.filtroEstado();
    return (this.pantalla()?.clientes ?? []).filter(
      (c) =>
        (estado === 'TODOS' || c.estado === estado) &&
        (buscado === '' || normalizar(c.nombre).includes(buscado)),
    );
  });

  protected readonly tabla = tablaLocal(this.clientesFiltrados, {
    columnas: {
      cliente: (c) => c.nombre,
      consultas: (c) => c.consultas,
      estimado: (c) => c.costoEstimadoUsd,
      oficial: (c) => c.costoOficialUsd,
      cupo: (c) => c.cupoUsd,
      uso: (c) => c.porcentajeDelCupo,
      estado: (c) => MARCAS[c.estado].texto,
    },
  });

  constructor() {
    this.cargar();
  }

  protected cargar(): void {
    this.estado.set('cargando');
    const mes = this.mes();
    this.api.getConsumoDeIaDePlataforma(mes === '' ? {} : { mes }).subscribe({
      next: (pantalla) => {
        this.pantalla.set(pantalla);
        this.estado.set('listo');
      },
      error: (error: unknown) => {
        this.mensajeError.set(
          error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.',
        );
        this.estado.set('error');
      },
    });
  }

  protected cambiarMes(valor: string): void {
    if (/^\d{4}-\d{2}$/.test(valor) && valor !== this.mes()) {
      this.mes.set(valor);
      this.cargar();
    }
  }

  protected limpiarFiltros(): void {
    this.busqueda.set('');
    this.filtroEstado.set('TODOS');
  }

  protected marca(cliente: ClienteDeIa): MarcaDeEstado {
    return MARCAS[cliente.estado];
  }
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}
