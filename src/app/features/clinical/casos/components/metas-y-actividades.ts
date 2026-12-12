import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Observable, Subscription, forkJoin } from 'rxjs';

import { ActividadDelCasoResponse } from '../../../../api/generated/model/actividad-del-caso-response';
import { CasoClinico } from '../../../../api/generated/model/caso-clinico';
import {
  MedicionDefinicionResponse,
  MedicionDefinicionResponseTipoEnum,
} from '../../../../api/generated/model/medicion-definicion-response';
import {
  MetaDelCasoResponse,
  MetaDelCasoResponseLateralidadEnum,
} from '../../../../api/generated/model/meta-del-caso-response';
import { RegistrarMetaDelCasoRequestLateralidadEnum } from '../../../../api/generated/model/registrar-meta-del-caso-request';
import { AkineHttpError, esSinPermiso } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_HC_WRITE } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Icono } from '../../../../shared/components/icono/icono';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { LADOS_DE_META, diaEnPalabras, zonaTieneLado } from '../../models/etiquetas-de-casos';
import { numeroDe, valorLegible } from '../../models/examen-y-tratamiento';
import { ClinicalApi } from '../../services/clinical-api';
import { Justificacion } from '../../services/historia-clinica-api';
import { ErrorCaso, traducirErrorCaso } from '../casos-errors';
import { MetasYActividadesApi } from '../metas-y-actividades-api';

/** Hasta cuantas actividades vivas admite un caso (contrato 0.239.0). */
export const MAXIMO_DE_ACTIVIDADES = 3;
const LARGO_DE_ACTIVIDAD = 80;

const CAUSAS_DE_ADVERTENCIA: ReadonlySet<string> = new Set([
  'version-vieja',
  'conflicto',
  'meta-duplicada',
  'actividades-completas',
  'actividad-duplicada',
]);

/** Donde se muestra un rechazo: arriba del bloque que lo mando (UX-12). */
type Bloque = 'metas' | 'actividades';

/** La meta que se esta cargando o editando: `'nueva'` o la que ya existe. */
type MetaEnEdicion = 'nueva' | MetaDelCasoResponse;

/**
 * «Metas y actividades» del caso (0.239.0, D4 del plan de la evolucion del paciente).
 *
 * <p><b>Metas</b>: el valor al que se quiere llegar en una medida numerica del catalogo, con lado y
 * fecha opcional. La medida y el lado no se editan: para eso se saca la meta y se carga otra.
 *
 * <p><b>Actividades del paciente</b>: hasta 3 que el paciente eligio. En cada sesion se registra
 * cuanto puede hacerlas, de 0 a 10.
 *
 * <p>Leer pide lo mismo que el caso; escribir, `hc:write` (el boton se oculta sin el, y el backend
 * rechaza igual). En un caso cerrado se leen y no se tocan.
 */
@Component({
  selector: 'app-metas-y-actividades',
  imports: [Alerta, Ayuda, Icono, NgTemplateOutlet, PermisoDirective],
  templateUrl: './metas-y-actividades.html',
  styleUrls: ['../../pages/historia-clinica/historia-clinica.css', './metas-y-actividades.css'],
})
export class MetasYActividades {
  private readonly api = inject(MetasYActividadesApi);
  private readonly clinica = inject(ClinicalApi);
  private readonly avisos = inject(AvisosStore);
  private readonly contexto = inject(TenantContextStore);

  readonly caso = input.required<CasoClinico>();
  readonly justificacion = input<Justificacion>(null);

  protected readonly permisoEscritura = PERMISO_HC_WRITE;
  protected readonly maximo = MAXIMO_DE_ACTIVIDADES;
  protected readonly largoDeActividad = LARGO_DE_ACTIVIDAD;
  protected readonly lados = Object.entries(LADOS_DE_META) as [
    MetaDelCasoResponseLateralidadEnum,
    string,
  ][];
  protected readonly diaEnPalabras = diaEnPalabras;

  protected readonly cargando = signal(true);
  protected readonly sinPermiso = signal(false);
  protected readonly metas = signal<readonly MetaDelCasoResponse[]>([]);
  protected readonly actividades = signal<readonly ActividadDelCasoResponse[]>([]);
  /** Las medidas numericas activas del catalogo: de ahi se elige la de una meta nueva. */
  protected readonly medidas = signal<readonly MedicionDefinicionResponse[]>([]);

  private readonly casoId = computed(() => this.caso().id);
  protected readonly activo = computed(() => this.caso().estado === 'ACTIVO');
  protected readonly enVuelo = signal(false);
  protected readonly error = signal<ErrorCaso | null>(null);
  protected readonly bloqueDelError = signal<Bloque | null>(null);
  /** Errores del backend por campo (400 `validation-error`): se muestran junto a cada campo. */
  protected readonly erroresDeCampo = signal<Readonly<Record<string, string>>>({});

  // --- Metas ------------------------------------------------------------------------------
  protected readonly metaEnEdicion = signal<MetaEnEdicion | null>(null);
  protected readonly metaAQuitar = signal<number | null>(null);
  protected readonly definicionId = signal<number | null>(null);
  protected readonly ladoDeMeta = signal<MetaDelCasoResponseLateralidadEnum>(
    MetaDelCasoResponseLateralidadEnum.NO_APLICA,
  );
  protected readonly valorDeMeta = signal('');
  protected readonly fechaDeMeta = signal('');
  protected readonly intentoMeta = signal(false);

  protected readonly esMetaNueva = computed(() => this.metaEnEdicion() === 'nueva');
  protected readonly medidaElegida = computed(
    () => this.medidas().find((m) => m.id === this.definicionId()) ?? null,
  );
  protected readonly unidadDeMeta = computed(() => {
    const meta = this.metaEnEdicion();
    return meta === 'nueva' ? this.medidaElegida()?.unidad : meta?.unidad;
  });
  protected readonly faltaMedida = computed(
    () => this.esMetaNueva() && this.definicionId() === null,
  );
  protected readonly valorInvalido = computed(() => numeroDe(this.valorDeMeta()) === null);
  /** "Admite de 0 a 180 grados.": ayuda para cargar, no validacion (decide el servidor). */
  protected readonly rangoDeMeta = computed(() => {
    const medida = this.medidaElegida();
    if (medida === null || medida.minimo === undefined || medida.maximo === undefined) return '';
    return `Admite de ${medida.minimo} a ${medida.maximo}${medida.unidad ? ' ' + medida.unidad : ''}.`;
  });

  // --- Actividades ------------------------------------------------------------------------
  protected readonly nuevaActividad = signal('');
  protected readonly intentoActividad = signal(false);
  protected readonly actividadEnEdicion = signal<number | null>(null);
  protected readonly nombreEditado = signal('');
  protected readonly actividadAQuitar = signal<number | null>(null);

  protected readonly completas = computed(() => this.actividades().length >= MAXIMO_DE_ACTIVIDADES);
  protected readonly faltaNombre = computed(() => this.nuevaActividad().trim() === '');

  private pedido: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pedido?.unsubscribe());
    effect(() => {
      // El id y no el caso: editar el caso trae un objeto nuevo y no cambia sus metas.
      this.casoId();
      this.justificacion();
      this.contexto.contextEpoch();
      untracked(() => this.cargar());
    });
  }

  protected valorDe(meta: MetaDelCasoResponse): string {
    return valorLegible({ valorNumerico: meta.valor, unidad: meta.unidad });
  }

  protected ladoDe(meta: MetaDelCasoResponse): string {
    return meta.lateralidad ? LADOS_DE_META[meta.lateralidad] : LADOS_DE_META.NO_APLICA;
  }

  protected nombreDeMedida(medida: MedicionDefinicionResponse): string {
    return (medida.name ?? 'Medida') + (medida.unidad ? ` (${medida.unidad})` : '');
  }

  /** Un choque con lo que ya hay guardado es una advertencia; lo demas, un error. */
  protected readonly tipoDelRechazo = computed(() =>
    CAUSAS_DE_ADVERTENCIA.has(this.error()?.causa ?? '') ? 'advertencia' : 'error',
  );

  protected errorDeCampo(campo: string): string | null {
    return this.erroresDeCampo()[campo] ?? null;
  }

  protected reintentar(): void {
    this.cargar();
  }

  // --- Metas ------------------------------------------------------------------------------

  protected nuevaMeta(): void {
    this.limpiarRechazo();
    this.metaAQuitar.set(null);
    this.definicionId.set(null);
    this.ladoDeMeta.set(this.ladoSugerido());
    this.valorDeMeta.set('');
    this.fechaDeMeta.set('');
    this.intentoMeta.set(false);
    this.metaEnEdicion.set('nueva');
    this.cargarMedidas();
  }

  protected editarMeta(meta: MetaDelCasoResponse): void {
    this.limpiarRechazo();
    this.metaAQuitar.set(null);
    this.definicionId.set(meta.definicionId ?? null);
    this.ladoDeMeta.set(meta.lateralidad ?? MetaDelCasoResponseLateralidadEnum.NO_APLICA);
    this.valorDeMeta.set(meta.valor === undefined ? '' : String(meta.valor));
    this.fechaDeMeta.set(meta.fechaObjetivo ?? '');
    this.intentoMeta.set(false);
    this.metaEnEdicion.set(meta);
  }

  protected cancelarMeta(): void {
    this.metaEnEdicion.set(null);
    this.limpiarRechazo();
  }

  protected elegirMedida(valor: string): void {
    this.definicionId.set(valor === '' ? null : Number(valor));
  }

  protected guardarMeta(): void {
    this.intentoMeta.set(true);
    const meta = this.metaEnEdicion();
    const valor = numeroDe(this.valorDeMeta());
    const consultorioId = this.contexto.consultorioId();
    const casoId = this.caso().id;
    if (meta === null || valor === null || this.faltaMedida()) return;
    if (consultorioId === null || casoId === undefined) return;
    const fecha = this.fechaDeMeta() === '' ? undefined : this.fechaDeMeta();
    const pedido: Observable<MetaDelCasoResponse> =
      meta === 'nueva'
        ? this.api.registrarMeta(
            consultorioId,
            casoId,
            {
              definicionId: this.definicionId()!,
              lateralidad: RegistrarMetaDelCasoRequestLateralidadEnum[this.ladoDeMeta()],
              valor,
              ...(fecha === undefined ? {} : { fechaObjetivo: fecha }),
            },
            this.justificacion(),
          )
        : this.api.editarMeta(
            consultorioId,
            casoId,
            meta.id!,
            {
              valor,
              ...(fecha === undefined ? {} : { fechaObjetivo: fecha }),
              expectedVersion: meta.version ?? 0,
            },
            this.justificacion(),
          );
    this.escribir('metas', pedido, (guardada) => {
      this.metas.update((lista) =>
        lista.some((m) => m.id === guardada.id)
          ? lista.map((m) => (m.id === guardada.id ? guardada : m))
          : [...lista, guardada],
      );
      this.metaEnEdicion.set(null);
      this.avisos.exito(meta === 'nueva' ? 'Meta cargada' : 'Meta actualizada', {
        descripcion: guardada.definicionNombre ?? 'Meta del caso',
      });
    });
  }

  protected confirmarQuitarMeta(meta: MetaDelCasoResponse): void {
    this.limpiarRechazo();
    this.metaEnEdicion.set(null);
    this.metaAQuitar.set(meta.id ?? null);
  }

  protected quitarMeta(meta: MetaDelCasoResponse): void {
    const consultorioId = this.contexto.consultorioId();
    const casoId = this.caso().id;
    if (consultorioId === null || casoId === undefined || meta.id === undefined) return;
    this.escribir(
      'metas',
      this.api.sacarMeta(consultorioId, casoId, meta.id, this.justificacion()),
      () => {
        this.metas.update((lista) => lista.filter((m) => m.id !== meta.id));
        this.metaAQuitar.set(null);
        this.avisos.exito('Meta quitada', {
          descripcion: meta.definicionNombre ?? 'Meta del caso',
        });
      },
    );
  }

  // --- Actividades ------------------------------------------------------------------------

  protected agregarActividad(): void {
    this.intentoActividad.set(true);
    const nombre = this.nuevaActividad().trim();
    const consultorioId = this.contexto.consultorioId();
    const casoId = this.caso().id;
    if (nombre === '' || consultorioId === null || casoId === undefined) return;
    this.escribir(
      'actividades',
      this.api.registrarActividad(consultorioId, casoId, nombre, this.justificacion()),
      (actividad) => {
        this.actividades.update((lista) => ordenadas([...lista, actividad]));
        this.nuevaActividad.set('');
        this.intentoActividad.set(false);
        this.avisos.exito('Actividad cargada', { descripcion: actividad.nombre ?? '' });
      },
    );
  }

  protected editarActividad(actividad: ActividadDelCasoResponse): void {
    this.limpiarRechazo();
    this.actividadAQuitar.set(null);
    this.actividadEnEdicion.set(actividad.id ?? null);
    this.nombreEditado.set(actividad.nombre ?? '');
  }

  protected cancelarActividad(): void {
    this.actividadEnEdicion.set(null);
    this.actividadAQuitar.set(null);
    this.limpiarRechazo();
  }

  protected guardarActividad(actividad: ActividadDelCasoResponse): void {
    const nombre = this.nombreEditado().trim();
    const consultorioId = this.contexto.consultorioId();
    const casoId = this.caso().id;
    if (nombre === '' || consultorioId === null || casoId === undefined) return;
    if (actividad.id === undefined) return;
    this.escribir(
      'actividades',
      this.api.editarActividad(
        consultorioId,
        casoId,
        actividad.id,
        nombre,
        actividad.version ?? 0,
        this.justificacion(),
      ),
      (guardada) => {
        this.actividades.update((lista) =>
          ordenadas(lista.map((a) => (a.id === guardada.id ? guardada : a))),
        );
        this.actividadEnEdicion.set(null);
        this.avisos.exito('Actividad actualizada', { descripcion: guardada.nombre ?? '' });
      },
    );
  }

  protected confirmarQuitarActividad(actividad: ActividadDelCasoResponse): void {
    this.limpiarRechazo();
    this.actividadEnEdicion.set(null);
    this.actividadAQuitar.set(actividad.id ?? null);
  }

  protected quitarActividad(actividad: ActividadDelCasoResponse): void {
    const consultorioId = this.contexto.consultorioId();
    const casoId = this.caso().id;
    if (consultorioId === null || casoId === undefined || actividad.id === undefined) return;
    this.escribir(
      'actividades',
      this.api.sacarActividad(consultorioId, casoId, actividad.id, this.justificacion()),
      () => {
        this.actividades.update((lista) => lista.filter((a) => a.id !== actividad.id));
        this.actividadAQuitar.set(null);
        this.avisos.exito('Actividad quitada', { descripcion: actividad.nombre ?? '' });
      },
    );
  }

  // ---------------------------------------------------------------------------------------

  private escribir<T>(
    bloque: Bloque,
    pedido: Observable<T>,
    alGuardar: (respuesta: T) => void,
  ): void {
    this.enVuelo.set(true);
    this.limpiarRechazo();
    pedido.subscribe({
      next: (respuesta) => {
        this.enVuelo.set(false);
        alGuardar(respuesta);
      },
      error: (error: unknown) => {
        this.enVuelo.set(false);
        const porCampo = error instanceof AkineHttpError ? error.erroresPorCampo : {};
        this.erroresDeCampo.set(porCampo);
        this.error.set(traducirErrorCaso(error));
        this.bloqueDelError.set(bloque);
      },
    });
  }

  private limpiarRechazo(): void {
    this.error.set(null);
    this.bloqueDelError.set(null);
    this.erroresDeCampo.set({});
  }

  /** El lado del caso, si es uno solo; si no, sin lado. */
  private ladoSugerido(): MetaDelCasoResponseLateralidadEnum {
    const caso = this.caso();
    if (!zonaTieneLado(caso.zona)) return MetaDelCasoResponseLateralidadEnum.NO_APLICA;
    return caso.lateralidad === 'IZQUIERDA' || caso.lateralidad === 'DERECHA'
      ? MetaDelCasoResponseLateralidadEnum[caso.lateralidad]
      : MetaDelCasoResponseLateralidadEnum.NO_APLICA;
  }

  private cargar(): void {
    const consultorioId = this.contexto.consultorioId();
    const casoId = this.caso().id;
    this.metaEnEdicion.set(null);
    this.actividadEnEdicion.set(null);
    this.limpiarRechazo();
    if (consultorioId === null || casoId === undefined) return;
    this.cargando.set(true);
    this.sinPermiso.set(false);
    this.pedido?.unsubscribe();
    const motivo = this.justificacion();
    this.pedido = forkJoin({
      metas: this.api.listarMetas(consultorioId, casoId, motivo),
      actividades: this.api.listarActividades(consultorioId, casoId, motivo),
    }).subscribe({
      next: ({ metas, actividades }) => {
        this.metas.set(metas);
        this.actividades.set(ordenadas(actividades));
        this.cargando.set(false);
      },
      error: (error: unknown) => {
        this.cargando.set(false);
        this.metas.set([]);
        this.actividades.set([]);
        if (esSinPermiso(error)) {
          this.sinPermiso.set(true);
          return;
        }
        this.error.set(traducirErrorCaso(error));
      },
    });
  }

  /** El catalogo solo hace falta para cargar una meta nueva: se pide la primera vez. */
  private cargarMedidas(): void {
    if (this.medidas().length > 0) return;
    this.clinica.definicionesActivas().subscribe({
      next: (definiciones) =>
        this.medidas.set(
          definiciones.filter(
            (d) =>
              d.tipo === MedicionDefinicionResponseTipoEnum.NUMERICO ||
              d.tipo === MedicionDefinicionResponseTipoEnum.ESCALA,
          ),
        ),
      error: (error: unknown) => {
        this.error.set(traducirErrorCaso(error));
        this.bloqueDelError.set('metas');
      },
    });
  }
}

function ordenadas(
  lista: readonly ActividadDelCasoResponse[],
): readonly ActividadDelCasoResponse[] {
  return [...lista].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
}
