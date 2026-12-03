import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, concatMap, from, of, tap, toArray } from 'rxjs';

import { FinanciadorResponse } from '../../../../api/generated/model/financiador-response';
import { PlanCoberturaResponse } from '../../../../api/generated/model/plan-cobertura-response';
import { UpdatePlanCoberturaRequest } from '../../../../api/generated/model/update-plan-cobertura-request';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { EstadoDeListado } from '../../../../shared/utils/estado-de-listado';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { textoRequerido } from '../../../../shared/validators/texto-requerido';
import {
  CausaContracting,
  hayQueRecargar,
  traducirErrorContracting,
} from '../../models/contracting-errors';
import { importeEnPalabras } from '../../models/etiquetas-de-contracting';
import { SituacionDeVigencia, situacionDeVigencia } from '../../models/vigencia-de-contracting';
import { tipoDeAlertaContracting } from '../../pages/feedback-de-contracting';
import { ContractingApi } from '../../services/contracting-api';
import { ConveniosApi } from '../../services/convenios-api';
import { CamposDelPlan } from '../campos-del-plan/campos-del-plan';
import { CargaDePlanes, MONEDA_DEL_COPAGO } from '../carga-de-planes/carga-de-planes';

/** Operación abierta sobre un plan. Una a la vez. */
type TipoAccion = 'editar' | 'baja';

/**
 * Los planes de un financiador, dentro de su fila desplegada en Obras sociales (02/12/2026).
 *
 * <p>Reemplaza a la pantalla aparte de Planes: la tabla de planes, "Agregar planes" (varios a la
 * vez, con `app-carga-de-planes`), y por plan Precios, Editar y Dar de baja en paneles laterales.
 *
 * <p><b>Cerrar la vigencia no es dar de baja.</b> Cerrar la vigencia es ponerle fecha de fin desde
 * Editar (el PUT): el plan queda activo y consultable. Dar de baja (el DELETE) exige motivo y no
 * tiene vuelta atrás. `vigenciaHasta` es inclusiva. Un financiador dado de baja no admite planes
 * nuevos, pero sus planes se siguen editando.
 */
@Component({
  selector: 'app-planes-de-financiador',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccionesDeFila,
    Alerta,
    CamposDelPlan,
    CargaDePlanes,
    ConfirmacionConMotivo,
    Icono,
    PanelLateral,
    PermisoDirective,
    ReactiveFormsModule,
  ],
  templateUrl: './planes-de-financiador.html',
  styleUrl: '../../contracting.css',
})
export class PlanesDeFinanciador {
  readonly financiador = input.required<FinanciadorResponse>();

  private readonly api = inject(ContractingApi);
  private readonly convenios = inject(ConveniosApi);
  private readonly router = inject(Router);
  private readonly avisos = inject(AvisosStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly formBuilder = inject(FormBuilder);
  private readonly injector = inject(Injector);

  protected readonly permisoManage = PERMISO_CONVENIO_MANAGE;
  protected readonly importeEnPalabras = importeEnPalabras;

  protected readonly estado = signal<EstadoDeListado<readonly PlanCoberturaResponse[]>>({
    tipo: 'cargando',
  });
  protected readonly planes = computed<readonly PlanCoberturaResponse[]>(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.pagina : [];
  });

  protected readonly financiadorInactivo = computed(() => this.financiador().estado === 'INACTIVO');

  /** Plan cuyos precios se están abriendo, para deshabilitar su botón mientras tanto. */
  protected readonly abriendoPrecios = signal<number | null>(null);

  protected readonly altaAbierta = signal(false);
  protected readonly panel = signal<{ readonly id: number; readonly tipo: TipoAccion } | null>(
    null,
  );
  protected readonly planEnPanel = computed(() => {
    const panel = this.panel();
    return panel === null ? null : (this.planes().find((plan) => plan.id === panel.id) ?? null);
  });
  private readonly original = signal<PlanCoberturaResponse | null>(null);

  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly causaAccion = signal<CausaContracting | null>(null);
  protected readonly intentos = signal(0);
  protected readonly hayQueRecargar = computed(() => hayQueRecargar(this.causaAccion()));
  protected readonly tipoDeAlerta = computed(() => tipoDeAlertaContracting(this.causaAccion()));

  private readonly carga = viewChild(CargaDePlanes);
  protected readonly textoDelAlta = computed(() => {
    const cuantos = this.carga()?.cantidad() ?? 0;
    return cuantos <= 1 ? 'Dar de alta' : `Dar de alta ${cuantos} planes`;
  });

  /** Sin `codigo`: es inmutable. */
  protected readonly formularioEdicion = this.formBuilder.nonNullable.group({
    nombre: ['', [textoRequerido]],
    descripcion: [''],
    vigenciaDesde: [''],
    vigenciaHasta: [''],
    copago: [''],
    moneda: [''],
    requiereAutorizacion: [false],
    requiereCredencial: [false],
  });

  constructor() {
    effect(() => {
      this.financiador();
      untracked(() => this.cargar());
    });
  }

  /** Todos los planes, también los dados de baja: la columna Situación dice cuál es cuál. */
  protected cargar(): void {
    const id = this.financiador().id;
    if (id === undefined) {
      return;
    }
    this.estado.set({ tipo: 'cargando' });
    this.api
      .listarPlanes(id, { estado: 'TODOS', fecha: this.diaDeLaSede.hoy() })
      .pipe(catchError((error: unknown) => of(error instanceof Error ? error : new Error(''))))
      .subscribe((respuesta) => {
        if (respuesta instanceof Error) {
          const traducido = traducirErrorContracting(respuesta, 'plan');
          this.estado.set({
            tipo: 'error',
            mensaje: traducido.mensaje,
            faltaContexto: traducido.causa === 'sin-contexto',
          });
          return;
        }
        this.estado.set({ tipo: 'listo', pagina: respuesta });
      });
  }

  protected situacion(plan: PlanCoberturaResponse): SituacionDeVigencia {
    return situacionDeVigencia(plan, this.diaDeLaSede.hoy(), 'plan');
  }

  /** La vigencia en dd/mm/aaaa: "Desde 01/01/2026" o "01/01/2026 – 31/12/2026" (fin inclusivo). */
  protected vigenciaCorta(plan: PlanCoberturaResponse): string {
    const desde = fechaCorta(plan.vigenciaDesde);
    const hasta = fechaCorta(plan.vigenciaHasta);
    if (hasta === '') {
      return desde === '' ? 'Sin fecha' : `Desde ${desde}`;
    }
    return desde === '' ? `Hasta ${hasta}` : `${desde} – ${hasta}`;
  }

  protected requisitosDe(plan: PlanCoberturaResponse): string {
    const requisitos = [
      plan.requiereAutorizacion ? 'Autorización' : null,
      plan.requiereCredencial ? 'Credencial' : null,
    ].filter((texto) => texto !== null);
    return requisitos.length === 0 ? 'Ninguno' : requisitos.join(' y ');
  }

  protected abrirAlta(): void {
    this.cerrarPanel();
    this.altaAbierta.set(true);
    afterNextRender(() => this.carga()?.enfocar(), { injector: this.injector });
  }

  protected abrirPanel(plan: PlanCoberturaResponse, tipo: TipoAccion): void {
    const id = plan.id;
    if (id === undefined) {
      return;
    }
    this.cerrarPanel();
    this.panel.set({ id, tipo });
    if (tipo === 'editar') {
      this.original.set(plan);
      this.formularioEdicion.reset({
        nombre: plan.nombre ?? '',
        descripcion: plan.descripcion ?? '',
        vigenciaDesde: plan.vigenciaDesde ?? '',
        vigenciaHasta: plan.vigenciaHasta ?? '',
        copago: comoTexto(plan.copago),
        moneda: plan.moneda || MONEDA_DEL_COPAGO,
        requiereAutorizacion: plan.requiereAutorizacion ?? false,
        requiereCredencial: plan.requiereCredencial ?? false,
      });
    }
  }

  protected cerrarPanel(): void {
    this.panel.set(null);
    this.altaAbierta.set(false);
    this.original.set(null);
    this.enviando.set(false);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.intentos.set(0);
  }

  /**
   * Abre los precios del plan: lo que paga la obra social por cada práctica, en todas las sedes.
   * Si el plan todavía no tiene convenio, lo prepara (exige convenio:manage).
   */
  protected abrirPrecios(plan: PlanCoberturaResponse): void {
    const planId = plan.id;
    const financiadorId = this.financiador().id;
    if (planId === undefined || financiadorId === undefined || this.abriendoPrecios() !== null) {
      return;
    }
    this.abriendoPrecios.set(planId);
    const abrir = (convenioId: number | undefined) => {
      this.abriendoPrecios.set(null);
      if (convenioId !== undefined) {
        this.router
          .navigate(['/contratacion/convenios', convenioId, 'aranceles'])
          .catch(() => undefined);
      }
    };
    const fallar = (error: unknown) => {
      this.abriendoPrecios.set(null);
      if (error instanceof AkineHttpError && error.status === 403) {
        this.avisos.info('Este plan todavía no tiene precios cargados', {
          descripcion: 'Los carga quien administra las obras sociales del centro.',
        });
        return;
      }
      this.avisos.error('No pudimos abrir los precios del plan', {
        descripcion: 'Probá de nuevo en un momento.',
      });
    };
    this.convenios.convenioDelPlan(financiadorId, planId).subscribe({
      next: (convenio) => abrir(convenio.id),
      error: (error: unknown) => {
        if (error instanceof AkineHttpError && error.status === 404) {
          this.convenios.asegurarConvenioDelPlan(financiadorId, planId).subscribe({
            next: (convenio) => abrir(convenio.id),
            error: fallar,
          });
          return;
        }
        fallar(error);
      },
    });
  }

  /**
   * Da de alta los planes de la tabla, de a uno y en orden. Cada plan creado sale de la tabla:
   * si uno falla, los anteriores ya quedaron y no se mandan de nuevo al reintentar.
   */
  protected enviarAlta(): void {
    const carga = this.carga();
    const financiadorId = this.financiador().id;
    if (this.enviando() || carga === undefined || financiadorId === undefined) {
      return;
    }
    const planes = carga.armar();
    if (planes === null) {
      return;
    }
    if (planes.length === 0) {
      this.errorAccion.set('Agregá al menos un plan: escribí su nombre y tocá Agregar.');
      carga.enfocar();
      return;
    }

    this.empezarEnvio();
    let creados = 0;
    from(planes)
      .pipe(
        concatMap((plan) =>
          this.api.crearPlan(financiadorId, plan).pipe(
            tap(() => {
              creados++;
              carga.quitarCreado(plan.codigo);
            }),
          ),
        ),
        toArray(),
      )
      .subscribe({
        next: () => {
          this.cerrarPanel();
          this.avisos.exito(planes.length === 1 ? 'Plan dado de alta' : 'Planes dados de alta', {
            descripcion:
              (planes.length === 1 ? `${planes[0].nombre}.` : `${planes.length} planes.`) +
              ' Los precios por práctica se cargan desde Precios.',
          });
          this.cargar();
        },
        error: (error: unknown) => {
          this.fallar(error);
          if (creados > 0) {
            this.errorAccion.set(
              `Se dieron de alta ${creados} de ${planes.length}. ${this.errorAccion() ?? ''}`,
            );
            this.cargar();
          }
        },
      });
  }

  protected enviarEdicion(): void {
    const panel = this.panel();
    const financiadorId = this.financiador().id;
    if (panel === null || financiadorId === undefined || this.enviando()) {
      return;
    }
    this.intentos.update((valor) => valor + 1);
    if (this.formularioEdicion.invalid) {
      this.formularioEdicion.markAllAsTouched();
      return;
    }
    const cambios = this.armarCambios();
    if (cambios === null) {
      return;
    }
    const nombre = cambios.nombre ?? this.planEnPanel()?.nombre ?? '';
    this.empezarEnvio();
    this.api.editarPlan(financiadorId, panel.id, cambios).subscribe({
      next: () => {
        this.cerrarPanel();
        // Cerrar la vigencia es la confusión clásica con la baja: el aviso lo aclara justo ahí.
        this.avisos.exito('Cambios guardados', {
          descripcion:
            cambios.vigenciaHasta !== undefined
              ? 'El plan sigue activo: cerrar la vigencia no es darlo de baja, y ese último día ' +
                'todavía se ofrece.'
              : nombre,
        });
        this.cargar();
      },
      error: (error: unknown) => {
        this.fallar(error);
        // Versión vieja: se relee para que el próximo guardado lleve la versión nueva.
        if (this.causaAccion() === 'concurrencia') {
          this.relerOriginal(panel.id);
        }
      },
    });
  }

  protected enviarBaja(motivo: string): void {
    const panel = this.panel();
    const financiadorId = this.financiador().id;
    if (panel === null || financiadorId === undefined || this.enviando()) {
      return;
    }
    const nombre = this.planEnPanel()?.nombre ?? 'El plan';
    this.empezarEnvio();
    this.api.darDeBajaPlan(financiadorId, panel.id, { reason: motivo }).subscribe({
      next: () => {
        this.cerrarPanel();
        this.avisos.exito(`${nombre} quedó dado de baja`, {
          descripcion:
            'Las coberturas ya firmadas siguen resolviendo con su copia congelada. Su código y ' +
            'su nombre quedan libres.',
        });
        this.cargar();
      },
      error: (error: unknown) => this.fallar(error),
    });
  }

  /**
   * Lo que cambió y la `expectedVersion`. Vaciar "hasta" no borra la fecha de fin: el contrato no
   * tiene cómo sacarla, y un campo ausente significa "no lo toques".
   */
  private armarCambios(): UpdatePlanCoberturaRequest | null {
    const original = this.original();
    const version = original?.version;
    if (original === null || version === undefined) {
      this.errorAccion.set(
        'No pudimos leer la versión de este plan. Cerrá el panel y volvé a intentar.',
      );
      return null;
    }
    const valores = this.formularioEdicion.getRawValue();
    const cambios: UpdatePlanCoberturaRequest = { expectedVersion: version };

    const nombre = valores.nombre.trim();
    if (nombre !== (original.nombre ?? '')) {
      cambios.nombre = nombre;
    }
    const descripcion = valores.descripcion.trim();
    if (descripcion !== (original.descripcion ?? '')) {
      cambios.descripcion = descripcion;
    }
    if (valores.vigenciaDesde !== '' && valores.vigenciaDesde !== (original.vigenciaDesde ?? '')) {
      cambios.vigenciaDesde = valores.vigenciaDesde;
    }
    if (valores.vigenciaHasta !== '' && valores.vigenciaHasta !== (original.vigenciaHasta ?? '')) {
      cambios.vigenciaHasta = valores.vigenciaHasta;
    }
    // Copago y moneda viajan juntos, también al editar.
    const copago = numeroDeclarado(valores.copago);
    const moneda = valores.moneda.trim().toUpperCase();
    const cambioElCopago = comoTexto(copago) !== comoTexto(original.copago);
    const cambioLaMoneda = moneda !== (original.moneda ?? '');
    if ((cambioElCopago || cambioLaMoneda) && copago !== null && moneda !== '') {
      cambios.copago = copago;
      cambios.moneda = moneda;
    }
    if (valores.requiereAutorizacion !== (original.requiereAutorizacion ?? false)) {
      cambios.requiereAutorizacion = valores.requiereAutorizacion;
    }
    if (valores.requiereCredencial !== (original.requiereCredencial ?? false)) {
      cambios.requiereCredencial = valores.requiereCredencial;
    }
    return cambios;
  }

  private relerOriginal(planId: number): void {
    const financiadorId = this.financiador().id;
    if (financiadorId === undefined) {
      return;
    }
    this.api
      .listarPlanes(financiadorId, { estado: 'TODOS', fecha: this.diaDeLaSede.hoy() })
      .pipe(catchError(() => of(null)))
      .subscribe((planes) => {
        if (planes === null) {
          return;
        }
        const releido = planes.find((plan) => plan.id === planId);
        if (releido !== undefined) {
          this.original.set(releido);
        }
        this.estado.set({ tipo: 'listo', pagina: planes });
      });
  }

  private fallar(error: unknown): void {
    const traducido = traducirErrorContracting(error, 'plan');
    this.enviando.set(false);
    this.errorAccion.set(traducido.mensaje);
    this.causaAccion.set(traducido.causa);
  }

  private empezarEnvio(): void {
    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
  }
}

/** Un número del backend como texto para un `input`, o `''` si no vino. */
function comoTexto(valor: number | undefined | null): string {
  return valor === undefined || valor === null ? '' : String(valor);
}

/** "2026-01-31" → "31/01/2026"; vacío si no vino. */
function fechaCorta(fecha: string | undefined | null): string {
  if (!fecha) {
    return '';
  }
  const [anio, mes, dia] = fecha.slice(0, 10).split('-');
  return `${dia}/${mes}/${anio}`;
}
