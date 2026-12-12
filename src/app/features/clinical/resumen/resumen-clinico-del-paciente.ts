import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { PERMISO_HC_WRITE } from '../../../core/models/permisos';
import {
  AvisoDelResumen,
  LineaDeTurnoDelResumen,
} from '../../../core/resumen-clinico/resumen-clinico';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { conOrigen } from '../../../shared/navegacion/origen';
import { TendenciaMini } from '../evolucion/components/graficos/tendencia-mini/tendencia-mini';
import { errorDeCausa } from '../models/historia-errors';
import { rutaDeLaHistoria } from './armado-del-resumen';
import { AntecedentesDelResumen } from './components/antecedentes-del-resumen/antecedentes-del-resumen';
import { CasosAnterioresDelResumen } from './components/casos-anteriores-del-resumen/casos-anteriores-del-resumen';
import { ParaHoyDelResumen } from './components/para-hoy-del-resumen/para-hoy-del-resumen';
import { LineaDeTurno } from './components/linea-de-turno/linea-de-turno';
import { EstadoDelResumen, ResumenClinicoApi } from './resumen-clinico-api';

/**
 * Las tarjetas clínicas del Resumen del paciente (vista profesional, maqueta aprobada del
 * 12/12/2026): el caso en tratamiento con sus tres cifras y el turno como una línea, «Para hoy»,
 * «Antecedentes» y «Casos anteriores». La ficha pone la grilla de seis columnas; el host no genera
 * caja y cada tarjeta toma su ancho según lo que haya. Lo vacío no ocupa una tarjeta: sin
 * pendientes, el caso usa todo el ancho; sin casos anteriores, los antecedentes; sin ninguno de los
 * dos, queda una sola línea.
 *
 * <p>Las lecturas van sin motivo de acceso. Si el servidor lo pide o niega el acceso, las tarjetas
 * se reemplazan por una línea con enlace a la historia clínica, que es donde se declara el motivo.
 */
@Component({
  selector: 'app-resumen-clinico-del-paciente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AntecedentesDelResumen,
    CasosAnterioresDelResumen,
    LineaDeTurno,
    ParaHoyDelResumen,
    RouterLink,
    TendenciaMini,
  ],
  styleUrl: './resumen-clinico-del-paciente.css',
  template: `
    @switch (estado().tipo) {
      @case ('cargando') {
        <section class="tarjeta resumen__caso ancho-completo" aria-labelledby="resumen-caso-titulo">
          <h2 id="resumen-caso-titulo">Caso</h2>
          <p class="estado estado--cargando" role="status">Cargando el resumen clínico…</p>
        </section>
      }
      @case ('acceso-con-motivo') {
        <section class="tarjeta resumen__caso ancho-completo" aria-labelledby="resumen-caso-titulo">
          <h2 id="resumen-caso-titulo">Resumen clínico</h2>
          <p class="resumen__aviso">
            Para ver lo clínico hay que declarar el motivo de acceso.
            <a class="enlace" [routerLink]="rutaHistoria()" [state]="origen()"
              >Abrir la historia clínica</a
            >
          </p>
        </section>
      }
      @case ('error') {
        <section class="tarjeta resumen__caso ancho-completo" aria-labelledby="resumen-caso-titulo">
          <h2 id="resumen-caso-titulo">Resumen clínico</h2>
          <p class="estado estado--error" role="alert">{{ mensajeDeError() }}</p>
          <button type="button" class="boton boton--secundario" (click)="reintentar()">
            Reintentar
          </button>
        </section>
      }
      @default {
        @if (datos(); as d) {
          @if (d.caso; as caso) {
            <section
              class="tarjeta resumen__caso"
              [class.ancho-caso]="hayParaHoy()"
              [class.ancho-completo]="!hayParaHoy()"
              aria-labelledby="resumen-caso-titulo"
            >
              <div class="tarjeta__cabecera">
                <h2 id="resumen-caso-titulo" class="resumen__titulo">
                  <span class="marca-estado marca-estado--activa">En tratamiento</span>
                  {{ caso.titulo }}
                </h2>
                <a
                  class="enlace"
                  [routerLink]="caso.ruta"
                  [state]="origen()"
                  [attr.aria-label]="'Abrir el caso: ' + caso.titulo"
                  >Abrir el caso</a
                >
              </div>
              <p class="resumen__nota">{{ caso.nota }}</p>
              <app-linea-de-turno [turno]="turno()" [alVerElTurno]="alVerElTurno()" />
              <dl class="resumen__cifras">
                <div class="resumen__cifra">
                  <dt>{{ caso.sesiones.rotulo }}</dt>
                  <dd class="resumen__valor">{{ caso.sesiones.valor }}</dd>
                  @if (caso.sesiones.detalle; as detalle) {
                    <dd class="resumen__detalle">{{ detalle }}</dd>
                  }
                </div>
                <div class="resumen__cifra">
                  <dt>{{ caso.dolor.rotulo }}</dt>
                  <dd class="resumen__valor">{{ caso.dolor.valor }}</dd>
                  @if (caso.dolor.puntos.length > 1) {
                    <dd class="resumen__detalle">
                      <app-tendencia-mini
                        nombre="Dolor"
                        [puntos]="caso.dolor.puntos"
                        [esDolor]="true"
                        [mostrarNumero]="false"
                        [ancho]="120"
                        [alto]="28"
                      />
                    </dd>
                  }
                </div>
                <div class="resumen__cifra">
                  <dt>{{ caso.meta.rotulo }}</dt>
                  <dd class="resumen__valor">{{ caso.meta.valor }}</dd>
                  @if (caso.meta.detalle; as detalle) {
                    <dd class="resumen__detalle">{{ detalle }}</dd>
                  }
                </div>
              </dl>
              @if (caso.ultimaSesion; as ultima) {
                <p class="resumen__ultima" [attr.title]="ultima.texto">
                  <span class="resumen__detalle">Última sesión, {{ ultima.fecha }}:</span>
                  {{ ultima.texto }}
                </p>
              }
              @if (cobertura(); as cobertura) {
                <p class="resumen__detalle resumen__cobertura">{{ cobertura }}</p>
              }
              @if (!hayParaHoy()) {
                <p class="resumen__detalle resumen__nada">Nada pendiente para hoy.</p>
              }
            </section>
          } @else {
            <section
              class="tarjeta resumen__caso"
              [class.ancho-caso]="hayParaHoy()"
              [class.ancho-completo]="!hayParaHoy()"
              aria-labelledby="resumen-caso-titulo"
            >
              <h2 id="resumen-caso-titulo">Sin caso en tratamiento</h2>
              <p class="resumen__nota">
                Abrí un caso para registrar la evaluación y las sesiones de este paciente.
              </p>
              <app-linea-de-turno [turno]="turno()" [alVerElTurno]="alVerElTurno()" />
              @if (puedeAbrirCaso()) {
                <p class="resumen__acciones">
                  <a class="boton boton--chico" [routerLink]="rutaHistoria()" [state]="origen()"
                    >Abrir un caso</a
                  >
                </p>
              }
            </section>
          }
          @if (hayParaHoy()) {
            <app-para-hoy-del-resumen
              class="ancho-hoy"
              [items]="itemsParaHoy()"
              [urlDelResumen]="urlDelResumen()"
            />
          }
          @if (d.antecedentes.length > 0) {
            <app-antecedentes-del-resumen
              [class.ancho-mitad]="d.casosAnteriores.length > 0"
              [class.ancho-completo]="d.casosAnteriores.length === 0"
              [antecedentes]="d.antecedentes"
              [enDosColumnas]="d.casosAnteriores.length === 0"
              [rutaDeLaHistoria]="rutaHistoria()"
              [urlDelResumen]="urlDelResumen()"
            />
          }
          @if (d.casosAnteriores.length > 0) {
            <app-casos-anteriores-del-resumen
              [class.ancho-mitad]="d.antecedentes.length > 0"
              [class.ancho-completo]="d.antecedentes.length === 0"
              [casos]="d.casosAnteriores"
              [rutaDeLaHistoria]="rutaHistoria()"
              [urlDelResumen]="urlDelResumen()"
            />
          }
          @if (d.antecedentes.length === 0 && d.casosAnteriores.length === 0) {
            <p class="resumen__linea-vacia ancho-completo">
              <span class="resumen__detalle-suave">Sin antecedentes ni casos anteriores</span>
              @if (puedeAbrirCaso()) {
                ·
                <a class="enlace" [routerLink]="rutaHistoria()" [state]="origen()"
                  >Agregar antecedente</a
                >
              }
            </p>
          }
        }
      }
    }

    <!-- El turno es una línea dentro del caso: para el profesional es un dato menor. -->
  `,
})
export class ResumenClinicoDelPaciente {
  readonly personaId = input.required<number>();
  readonly avisosExtra = input<readonly AvisoDelResumen[]>([]);
  /** El nombre del financiador («OSDE») o null si es particular. */
  readonly financiador = input<string | null>(null);
  readonly urlDelResumen = input.required<string>();
  readonly turno = input<LineaDeTurnoDelResumen | undefined>(undefined);
  readonly alVerElTurno = input<() => void>(() => undefined);

  private readonly api = inject(ResumenClinicoApi);
  private readonly contexto = inject(TenantContextStore);
  private readonly permisos = inject(PermissionsStore);

  protected readonly estado = signal<EstadoDelResumen>({ tipo: 'cargando' });
  private readonly intento = signal(0);
  private pedido: Subscription | null = null;

  protected readonly datos = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'lista' ? estado.datos : null;
  });
  protected readonly mensajeDeError = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'error' ? estado.error.mensaje : '';
  });
  protected readonly rutaHistoria = computed(() => rutaDeLaHistoria(this.personaId()));
  protected readonly origen = computed(() => conOrigen('Volver al Resumen', this.urlDelResumen()));
  /** «Cubre OSDE». La autorización (X de Y sesiones usadas) no la da la API: no se inventa. */
  protected readonly cobertura = computed(() => {
    const nombre = this.financiador()?.trim();
    return nombre ? (/^cubre\s/i.test(nombre) ? nombre : `Cubre ${nombre}`) : null;
  });
  protected readonly hayParaHoy = computed(() => this.itemsParaHoy().length > 0);
  protected readonly puedeAbrirCaso = computed(() => this.permisos.tiene(PERMISO_HC_WRITE));
  /** Lo del servidor y, al final, lo que sabe la ficha (credencial vencida, etc.). */
  protected readonly itemsParaHoy = computed(() => [
    ...(this.datos()?.itemsParaHoy ?? []),
    ...this.avisosExtra(),
  ]);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pedido?.unsubscribe());
    // Otra persona, otro contexto o un reintento: se vuelve a leer desde cero.
    effect(() => {
      const personaId = this.personaId();
      this.contexto.contextEpoch();
      this.intento();
      untracked(() => this.cargar(personaId));
    });
  }

  protected reintentar(): void {
    this.intento.update((n) => n + 1);
  }

  private cargar(personaId: number): void {
    this.pedido?.unsubscribe();
    const consultorioId = this.contexto.consultorioId();
    if (consultorioId === null) {
      this.estado.set({ tipo: 'error', error: errorDeCausa('sin-contexto') });
      return;
    }
    this.estado.set({ tipo: 'cargando' });
    this.pedido = this.api
      .cargar(personaId, consultorioId)
      .subscribe((estado) => this.estado.set(estado));
  }
}
