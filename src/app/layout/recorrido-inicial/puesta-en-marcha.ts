import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';

import { CalendarioDeSedeService } from '../../api/generated/api/calendario-de-sede.service';
import { ColaboradoresService } from '../../api/generated/api/colaboradores.service';
import { DisponibilidadProfesionalService } from '../../api/generated/api/disponibilidad-profesional.service';
import { FinanciadoresYPlanesService } from '../../api/generated/api/financiadores-y-planes.service';
import { ServiciosYOfertasService } from '../../api/generated/api/servicios-y-ofertas.service';
import { MembershipResponseRoleCodeEnum } from '../../api/generated/model/membership-response';
import { PERMISO_TENANT_READ } from '../../core/models/permisos';
import { ContratacionStore } from '../../core/services/contratacion.store';
import { PermissionsStore } from '../../core/services/permissions.store';
import { TenantContextStore } from '../../core/services/tenant-context.store';
import { RUTA_HORARIOS } from '../../features/resource/models/rutas-de-horarios';

/** `null`: no se pudo averiguar (sin permiso o sin red). El paso se muestra igual, sin marca. */
type Estado = boolean | null;

interface Paso {
  readonly titulo: string;
  /** Qué falta, dicho con el dato que falta. */
  readonly falta: string;
  readonly ruta: string;
  readonly estado: Estado;
}

/** Cuántos profesionales se miran para saber si alguno tiene horario cargado. */
const PROFESIONALES_A_MIRAR = 5;

/**
 * "Para empezar a atender" (01/12/2026, RQ-CFG-01): los cinco pasos de la puesta en marcha del
 * centro, cada uno con hecho o pendiente y el enlace a su pantalla. Vive en la Guía rápida y no en
 * el arranque: lee cinco listados, y sólo se piden cuando la persona abre la guía.
 *
 * <p>Es orientación y no un bloqueo. Un paso que no se pudo leer queda sin marca: decir "falta"
 * por un error de red mandaría a cargar algo que ya está.
 */
@Component({
  selector: 'app-puesta-en-marcha',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="puesta" aria-labelledby="puesta-titulo">
      <h3 id="puesta-titulo" class="puesta__titulo">
        Para empezar a atender
        @if (resumen(); as r) {
          <span class="puesta__resumen">{{ r }}</span>
        }
      </h3>
      @if (pasos(); as lista) {
        <ol class="puesta__lista">
          @for (p of lista; track p.titulo) {
            <li>
              <a class="puesta__paso" [routerLink]="p.ruta" (click)="navega.emit()">
                <span
                  class="puesta__marca"
                  [class.puesta__marca--hecho]="p.estado === true"
                  [class.puesta__marca--falta]="p.estado === false"
                  aria-hidden="true"
                  >{{ p.estado === true ? '✓' : $index + 1 }}</span
                >
                <span class="puesta__texto">
                  <b>{{ p.titulo }}</b>
                  @if (p.estado === false) {
                    <span>Falta: {{ p.falta }}</span>
                  } @else if (p.estado === true) {
                    <span>Hecho</span>
                  }
                </span>
              </a>
            </li>
          }
        </ol>
      } @else {
        <p class="puesta__cargando">Revisando qué falta…</p>
      }
    </section>
  `,
  styles: `
    .puesta {
      margin-top: var(--esp-5);
      padding-top: var(--esp-5);
      border-top: var(--borde-fino) solid var(--color-borde);
    }

    .puesta__titulo {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--esp-3);
      margin: 0 0 var(--esp-3);
      font-size: var(--tipo-base);
    }

    .puesta__resumen,
    .puesta__cargando {
      margin: 0;
      color: var(--color-texto-suave);
      font-size: var(--tipo-sm);
      font-weight: var(--peso-normal);
    }

    .puesta__lista {
      display: grid;
      gap: var(--esp-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .puesta__paso {
      display: flex;
      align-items: center;
      gap: var(--esp-4);
      min-height: 2.75rem;
      padding: var(--esp-2) var(--esp-3);
      border-radius: var(--radio-md);
      color: var(--color-texto);
      text-decoration: none;
    }

    .puesta__paso:hover {
      background: var(--color-hover);
    }

    .puesta__marca {
      display: grid;
      flex-shrink: 0;
      place-items: center;
      width: 1.5rem;
      height: 1.5rem;
      border: var(--borde-fino) solid var(--color-borde);
      border-radius: 50%;
      color: var(--color-texto-suave);
      font-size: var(--tipo-xs);
      font-weight: var(--peso-medio);
    }

    .puesta__marca--hecho {
      border-color: var(--color-exito);
      background: var(--color-exito);
      color: var(--color-superficie);
    }

    .puesta__marca--falta {
      border-color: var(--color-acento);
      color: var(--color-texto-fuerte);
    }

    .puesta__texto {
      display: grid;
      gap: 0.125rem;
    }

    .puesta__texto span {
      color: var(--color-texto-suave);
      font-size: var(--tipo-sm);
    }
  `,
})
export class PuestaEnMarcha {
  private readonly tenant = inject(TenantContextStore);
  private readonly contratacion = inject(ContratacionStore);
  private readonly calendarios = inject(CalendarioDeSedeService);
  private readonly colaboradores = inject(ColaboradoresService);
  private readonly disponibilidad = inject(DisponibilidadProfesionalService);
  private readonly ofertas = inject(ServiciosYOfertasService);
  private readonly financiadores = inject(FinanciadoresYPlanesService);
  private readonly permisos = inject(PermissionsStore);

  /** La persona eligió un paso: la guía se cierra y la deja en esa pantalla. */
  readonly navega = output<void>();

  protected readonly pasos = signal<readonly Paso[] | null>(null);
  protected readonly resumen = computed(() => {
    const lista = this.pasos();
    if (lista === null) {
      return null;
    }
    const hechos = lista.filter((p) => p.estado === true).length;
    return `${hechos} de ${lista.length}`;
  });

  constructor() {
    const orgId = this.tenant.organizationId();
    const sedeId = this.tenant.consultorioId();
    if (orgId === null || sedeId === null) {
      this.pasos.set([]);
      return;
    }
    forkJoin({
      sede: this.sedeConHorario(sedeId),
      profesionales: this.profesionalesConHorario(orgId, sedeId),
      precios: this.actividadesConPrecio(sedeId),
      obras: this.obrasSociales(),
    }).subscribe(({ sede, profesionales, precios, obras }) => {
      const c = this.contratacion.contratacion();
      const pasos: Paso[] = [
        {
          titulo: 'Sede y horario de atención',
          falta: 'el horario de atención de la sede',
          ruta: `/organizacion/sedes/${sedeId}/editar`,
          estado: sede,
        },
        {
          titulo: 'Profesionales y sus horarios',
          falta: 'un profesional con horario cargado en esta sede',
          ruta: RUTA_HORARIOS,
          estado: profesionales,
        },
        {
          titulo: 'Actividades y precios',
          falta: 'una actividad publicada con su precio',
          ruta: '/servicios/ofertas',
          estado: precios,
        },
      ];
      // Un centro que sólo da actividades no trabaja con obras sociales: no se le pide.
      if (this.contratacion.tiene('KINESIOLOGIA')) {
        pasos.push({
          titulo: 'Obras sociales y planes',
          falta: 'una obra social (si atendés sólo particulares, no hace falta)',
          ruta: '/contratacion/financiadores',
          estado: obras,
        });
      }
      // La suscripción exige `tenant:read`: quien administra solo la sede no la puede abrir.
      if (this.permisos.tiene(PERMISO_TENANT_READ)) {
        pasos.push({
          titulo: 'Suscripción',
          falta: 'el pago del plan: el centro está en período de prueba',
          ruta: '/organizacion/suscripcion',
          estado: c === null ? null : Boolean(c.pagadoHasta),
        });
      }
      this.pasos.set(pasos);
    });
  }

  private sedeConHorario(consultorioId: number): Observable<Estado> {
    const hoy = new Date();
    const desde = hoy.toISOString().slice(0, 10);
    const hasta = new Date(hoy.getTime() + 86_400_000).toISOString().slice(0, 10);
    return this.calendarios
      .getCalendarioSede({ consultorioId, desde, hasta })
      .pipe(map((c) => (c.horarioGeneral?.length ?? 0) > 0))
      .pipe(sinDato);
  }

  private profesionalesConHorario(orgId: number, consultorioId: number): Observable<Estado> {
    return this.colaboradores.listMemberships({ orgId, page: 0, size: 50 }).pipe(
      switchMap((pagina) => {
        const ids = (pagina.content ?? [])
          .filter(
            (m) => m.roleCode === MembershipResponseRoleCodeEnum.PROFESIONAL && m.id !== undefined,
          )
          .slice(0, PROFESIONALES_A_MIRAR)
          .map((m) => m.id as number);
        if (ids.length === 0) {
          return of(false);
        }
        return forkJoin(
          ids.map((membershipId) =>
            this.disponibilidad
              .listBloquesDisponibilidad({ consultorioId, membershipId })
              .pipe(map((bloques) => bloques.length > 0)),
          ),
        ).pipe(map((conHorario) => conHorario.some(Boolean)));
      }),
      sinDato,
    );
  }

  private actividadesConPrecio(consultorioId: number): Observable<Estado> {
    return this.ofertas.listOfertas({ consultorioId, estado: 'ACTIVO' }).pipe(
      map((ofertas) => ofertas.some((o) => o.precioBase !== undefined && o.precioBase !== null)),
      sinDato,
    );
  }

  private obrasSociales(): Observable<Estado> {
    return this.financiadores
      .listFinanciadores({ estado: 'ACTIVO' })
      .pipe(map((lista) => lista.length > 0))
      .pipe(sinDato);
  }
}

/** Un listado que falla (sin permiso, sin red) deja el paso sin marca, no "pendiente". */
function sinDato(origen: Observable<boolean>): Observable<Estado> {
  return origen.pipe(catchError(() => of<Estado>(null)));
}
