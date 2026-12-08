import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';

import { CatalogoConceptoResponse } from '../../../../api/generated/model/catalogo-concepto-response';
import { OfertaResponse } from '../../../../api/generated/model/oferta-response';
import { PERMISO_CONSULTORIO_MANAGE } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { formatearImporte, leerImporte } from '../../../../shared/utils/importe-en-texto';
import { publicarMigas } from '../../../../core/services/migas.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import {
  GrupoDeSelector,
  SelectorConBuscador,
} from '../../../../shared/components/selector-con-buscador/selector-con-buscador';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { EstadoDeListado } from '../../../../shared/utils/estado-de-listado';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { CausaOffering, hayQueRecargar, traducirErrorOffering } from '../../models/offering-errors';
import { OfferingApi } from '../../services/offering-api';

/** Panel abierto: alta, o edicion/baja de una fila. Solo uno a la vez. */
type Panel =
  { readonly tipo: 'alta' } | { readonly tipo: 'editar' | 'baja'; readonly oferta: OfertaResponse };

/** Duracion propuesta al habilitar: la sesion mas comun. */
const DURACION_SUGERIDA = 45;

/**
 * Practicas del centro (turno por practica 0.222.0; del centro, para todas las sedes, 0.228.0).
 *
 * <p>Una practica del centro es una oferta con `practicaId` y sin sede (V86): practica del catalogo + duracion, y
 * nada mas. El servidor fija lo demas (sin box ni profesionales propios, sin cobro previo propio,
 * admite obra social): cualquier profesional la atiende en cualquier sede y el precio sale del
 * arancel de la practica (Aranceles y coseguro), que se puede cargar al habilitarla. Por eso la pantalla tiene dos columnas y dos campos.
 *
 * <p>Las actividades (ofertas sin `practicaId`) viven en "Clases grupales" y no se mezclan aca.
 *
 * <p>Cambiar de sede cierra el panel y recarga: un alta a medio llenar apuntando a otra sede es
 * peor que uno vacio.
 */
@Component({
  selector: 'app-practicas-de-la-sede-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccionesDeFila,
    Alerta,
    Ayuda,
    CabeceraDePagina,
    ColumnaOrdenable,
    ConfirmacionConMotivo,
    EstadoVacio,
    Icono,
    PanelLateral,
    PermisoDirective,
    PieDeTabla,
    ReactiveFormsModule,
    RouterLink,
    SelectorConBuscador,
  ],
  templateUrl: './practicas-de-la-sede-page.html',
  styleUrl: '../../offering.css',
})
export class PracticasDeLaSedePage {
  private readonly migasDeLaBarra = publicarMigas(() => [{ etiqueta: 'Prácticas del centro' }]);

  private readonly api = inject(OfferingApi);
  private readonly avisos = inject(AvisosStore);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly permisoManage = PERMISO_CONSULTORIO_MANAGE;

  protected readonly estado = signal<EstadoDeListado<readonly OfertaResponse[]>>({
    tipo: 'cargando',
  });

  protected readonly mensajeError = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.mensaje : null;
  });

  protected readonly faltaContexto = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' && actual.faltaContexto;
  });

  /** Practicas generales del catalogo: nombran las filas y alimentan el selector del alta. */
  protected readonly catalogo = signal<readonly CatalogoConceptoResponse[]>([]);

  /** Solo las ofertas con practica: las actividades tienen su pantalla. */
  protected readonly practicas = computed<readonly OfertaResponse[]>(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.pagina.filter((o) => o.practicaId != null) : [];
  });

  protected readonly tabla = tablaLocal(this.practicas, {
    columnas: {
      practica: (oferta) => this.nombreDe(oferta),
      duracion: (oferta) => oferta.duracionMinutos,
    },
  });

  /**
   * Las practicas que todavia no estan en el centro. Cada una va una sola vez en el centro: ofrecer una
   * ya habilitada seria ofrecer un 409.
   */
  protected readonly opcionesDePractica = computed<readonly GrupoDeSelector[]>(() => {
    const habilitadas = new Set(this.practicas().map((o) => o.practicaId));
    const opciones = this.catalogo()
      .filter((p) => p.id !== undefined && !habilitadas.has(p.id))
      .map((p) => ({
        valor: String(p.id),
        etiqueta: p.name ?? `Práctica #${p.id}`,
        claves: p.codigo,
      }));
    return opciones.length === 0 ? [] : [{ etiqueta: 'Prácticas del catálogo', opciones }];
  });

  protected readonly panel = signal<Panel | null>(null);
  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  private readonly causaAccion = signal<CausaOffering | null>(null);
  protected readonly hayQueRecargar = computed(() => hayQueRecargar(this.causaAccion()));
  protected readonly intentos = signal(0);

  protected readonly formularioAlta = this.formBuilder.nonNullable.group({
    practicaId: ['', [Validators.required]],
    duracionMinutos: [String(DURACION_SUGERIDA), [Validators.required]],
    // Opcional: vacío deja la práctica sin arancel (se carga después en Aranceles y coseguro).
    arancel: [''],
  });

  protected readonly formularioEdicion = this.formBuilder.nonNullable.group({
    duracionMinutos: ['', [Validators.required]],
  });

  constructor() {
    effect(() => {
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.cerrarPanel();
        this.cargar();
        this.cargarCatalogo();
      });
    });
  }

  protected cargar(): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null) {
      this.estado.set({ tipo: 'sin-contexto' });
      return;
    }
    this.estado.set({ tipo: 'cargando' });
    this.api
      .listarOfertas(consultorioId, { estado: 'ACTIVO' })
      .pipe(catchError((error: unknown) => of(error instanceof Error ? error : new Error(''))))
      .subscribe((respuesta) => {
        if (respuesta instanceof Error) {
          const traducido = traducirErrorOffering(respuesta, 'oferta');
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

  /** El nombre de la fila: el comercial (por defecto, el de la practica) o el del catalogo. */
  protected nombreDe(oferta: OfertaResponse): string {
    if (oferta.nombreComercial) {
      return oferta.nombreComercial;
    }
    const practica = this.catalogo().find((p) => p.id === oferta.practicaId);
    return practica?.name ?? `Práctica #${oferta.practicaId}`;
  }

  protected abrirAlta(): void {
    this.cerrarPanel();
    this.formularioAlta.reset({
      practicaId: '',
      duracionMinutos: String(DURACION_SUGERIDA),
      arancel: '',
    });
    this.panel.set({ tipo: 'alta' });
    afterNextRender(() => this.enfocar('#alta-practica'), { injector: this.injector });
  }

  protected abrirEdicion(oferta: OfertaResponse): void {
    this.cerrarPanel();
    this.formularioEdicion.reset({ duracionMinutos: String(oferta.duracionMinutos ?? '') });
    this.panel.set({ tipo: 'editar', oferta });
    afterNextRender(() => this.enfocar('#editar-practica-duracion'), { injector: this.injector });
  }

  protected abrirBaja(oferta: OfertaResponse): void {
    this.cerrarPanel();
    this.panel.set({ tipo: 'baja', oferta });
  }

  protected cerrarPanel(): void {
    this.panel.set(null);
    this.enviando.set(false);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.intentos.set(0);
  }

  protected mostrarErrorAlta(campo: 'practicaId' | 'duracionMinutos' | 'arancel'): boolean {
    const control = this.formularioAlta.controls[campo];
    return control.invalid && (control.touched || this.intentos() > 0);
  }

  protected mostrarErrorEdicion(): boolean {
    const control = this.formularioEdicion.controls.duracionMinutos;
    return control.invalid && (control.touched || this.intentos() > 0);
  }

  protected enviarAlta(): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null || this.enviando()) {
      return;
    }
    this.intentos.update((valor) => valor + 1);
    const controles = this.formularioAlta.controls;
    const duracion = duracionValida(controles.duracionMinutos.value);
    if (duracion === null) {
      controles.duracionMinutos.setErrors({ min: true });
    }
    const textoArancel = controles.arancel.value.trim();
    const arancel = textoArancel === '' ? null : leerImporte(textoArancel);
    const arancelInvalido = textoArancel !== '' && (arancel === null || arancel <= 0);
    if (arancelInvalido) {
      controles.arancel.setErrors({ importe: true });
    }
    if (this.formularioAlta.invalid || duracion === null || arancelInvalido) {
      this.formularioAlta.markAllAsTouched();
      this.enfocar(
        controles.practicaId.invalid
          ? '#alta-practica'
          : duracion === null
            ? '#alta-practica-duracion'
            : '#alta-practica-arancel',
      );
      return;
    }

    const practicaId = Number(controles.practicaId.value);
    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.api.crearOferta(consultorioId, { practicaId, duracionMinutos: duracion }).subscribe({
      next: (creada) => {
        this.cerrarPanel();
        this.cargar();
        const resumen = `${this.nombreDe(creada)} · ${duracion} min`;
        if (arancel === null) {
          this.avisos.exito('Práctica habilitada en el centro', { descripcion: resumen });
          return;
        }
        // La práctica ya quedó: si el arancel falla se avisa aparte y se carga después.
        this.api.definirArancel(practicaId, arancel).subscribe({
          next: () =>
            this.avisos.exito('Práctica habilitada en el centro', {
              descripcion: `${resumen} · $ ${formatearImporte(arancel)}`,
            }),
          error: () =>
            this.avisos.advertencia('Práctica habilitada, sin arancel', {
              descripcion: 'No pudimos guardar el arancel. Cargalo en Aranceles y coseguro.',
            }),
        });
      },
      error: (error: unknown) => this.fallar(error),
    });
  }

  protected enviarEdicion(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const panel = this.panel();
    if (consultorioId === null || panel?.tipo !== 'editar' || this.enviando()) {
      return;
    }
    this.intentos.update((valor) => valor + 1);
    const control = this.formularioEdicion.controls.duracionMinutos;
    const duracion = duracionValida(control.value);
    const { oferta } = panel;
    if (duracion === null || oferta.id === undefined || oferta.version === undefined) {
      control.setErrors({ min: true });
      control.markAsTouched();
      this.enfocar('#editar-practica-duracion');
      return;
    }

    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.api
      .editarOferta(consultorioId, oferta.id, {
        duracionMinutos: duracion,
        expectedVersion: oferta.version,
      })
      .subscribe({
        next: (editada) => {
          this.cerrarPanel();
          this.avisos.exito('Duración guardada', {
            descripcion: `${this.nombreDe(editada)} · ${duracion} min`,
          });
          this.cargar();
        },
        error: (error: unknown) => this.fallar(error),
      });
  }

  protected enviarBaja(motivo: string): void {
    const consultorioId = this.tenantContext.consultorioId();
    const panel = this.panel();
    if (
      consultorioId === null ||
      panel?.tipo !== 'baja' ||
      panel.oferta.id === undefined ||
      this.enviando()
    ) {
      return;
    }
    const nombre = this.nombreDe(panel.oferta);
    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.api.darDeBajaOferta(consultorioId, panel.oferta.id, motivo).subscribe({
      next: () => {
        this.cerrarPanel();
        this.avisos.exito('Práctica dada de baja', {
          descripcion: `${nombre}. Deja de ofrecerse; los turnos ya dados siguen valiendo.`,
        });
        this.cargar();
      },
      error: (error: unknown) => this.fallar(error),
    });
  }

  private fallar(error: unknown): void {
    const traducido = traducirErrorOffering(error, 'oferta');
    this.enviando.set(false);
    this.errorAccion.set(traducido.mensaje);
    this.causaAccion.set(traducido.causa);
  }

  /** Un error aca no tumba la pantalla: el selector queda vacio y lo dice. */
  private cargarCatalogo(): void {
    this.api
      .practicasHabilitables()
      .pipe(catchError(() => of(null)))
      .subscribe((pagina) => this.catalogo.set(pagina?.content ?? []));
  }

  private enfocar(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }
}

/** Minutos enteros entre 1 y 1440, o `null`. */
function duracionValida(texto: string): number | null {
  const valor = numeroDeclarado(texto);
  return valor !== null && Number.isInteger(valor) && valor > 0 && valor <= 1440 ? valor : null;
}
