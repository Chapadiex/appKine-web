import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { IAIntegradaPlataformaService } from '../../../../api/generated/api/ia-integrada-plataforma.service';
import { IaDePlataforma } from '../../../../api/generated/model/ia-de-plataforma';
import { MesDeIa } from '../../../../api/generated/model/mes-de-ia';
import { PruebaDeClave } from '../../../../api/generated/model/prueba-de-clave';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Icono } from '../../../../shared/components/icono/icono';
import { BarraDeUso } from '../../../../shared/components/barra-de-uso/barra-de-uso';
import {
  diaYMes,
  formatearCupo,
  formatearDolares,
  nombreDelMes,
} from '../../../../shared/utils/dolares';
import { leerImporte } from '../../../../shared/utils/importe-en-texto';
import { formatearInstante } from '../../../../shared/utils/instantes';
import { rutaHistorialDeIa } from '../../models/rutas-de-plataforma';

type Ocupado = 'guardando' | 'probando' | 'workspace' | 'modelo' | 'cupo' | null;

/** Cuántos meses anteriores se muestran en la ficha; el resto va al historial completo. */
const MESES_ANTERIORES = 3;

/** Lo que cada modelo permitido significa para quien administra, en lenguaje llano. */
const MODELOS: Readonly<Record<string, { nombre: string; texto: string }>> = {
  'claude-sonnet-5-5': {
    nombre: 'Sonnet 5.5 — recomendado',
    texto: 'Responde mejor las preguntas difíciles.',
  },
  'claude-haiku-5-5': {
    nombre: 'Haiku 5.5 — económico',
    texto: 'Más rápido y mucho más barato; puede fallar más en preguntas complejas.',
  },
};

/**
 * Plataforma → Suscripciones → ficha del centro → Inteligencia artificial (F3, contrato 0.223.0).
 *
 * <p>La administración de plataforma ve y opera la IA de un centro con IA integrada: carga o
 * reemplaza la clave de Anthropic, crea o registra su espacio de trabajo, prueba la clave y elige
 * el modelo. Con su key o sin IA muestra solo el nivel: la plataforma no ve el consumo,
 * el modelo ni la configuración del centro (el backend tampoco los manda).
 *
 * <p>Los bloques van por tarea de quien administra: primero lo que pide una acción, después el
 * mes en curso (consumo contra el cupo, con su barra), los tres meses anteriores, la configuración
 * (modelo y cupo mensual) y, plegado, el diagnóstico (se abre solo si hay un error). Con el cupo
 * en el 80 % o más, o agotado, el bloque de acción lo dice y lleva al campo del cupo (F4, 0.224.0).
 *
 * <p><b>La clave nunca vuelve del servidor</b>: campo de contraseña, sin autocompletar ni
 * corrector, que se vacía al enviar (salga bien o mal). Cambiar de centro descarta lo que estaba
 * en vuelo y lo que se había escrito.
 */
@Component({
  selector: 'app-ia-del-centro',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DecimalPipe,
    NgTemplateOutlet,
    Alerta,
    BarraDeUso,
    Icono,
  ],
  templateUrl: './ia-del-centro.html',
  styleUrl: './ia-del-centro.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IaDelCentro {
  private readonly api = inject(IAIntegradaPlataformaService);
  private readonly avisos = inject(AvisosStore);

  readonly orgId = input.required<number>();

  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly ia = signal<IaDePlataforma | null>(null);
  protected readonly ocupado = signal<Ocupado>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly errorDeLectura = signal<string | null>(null);
  protected readonly prueba = signal<PruebaDeClave | null>(null);
  /** Con una clave cargada, el campo se abre solo para reemplazarla. */
  protected readonly reemplazando = signal(false);
  protected readonly modeloElegido = signal<string | null>(null);
  /** Los meses anteriores al en curso (el historial completo está en su propia pantalla). */
  protected readonly anteriores = signal<readonly MesDeIa[]>([]);
  protected readonly anterioresError = signal<string | null>(null);
  protected readonly campoCupo = new FormControl('', { nonNullable: true });
  protected readonly errorDeCupo = signal<string | null>(null);

  protected readonly campoClave = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(300)],
  });
  protected readonly campoWorkspaceId = new FormControl('', { nonNullable: true });
  protected readonly campoWorkspaceNombre = new FormControl('', { nonNullable: true });

  protected readonly nivel = computed(() => this.ia()?.nivelIa ?? null);
  protected readonly integrada = computed(() => this.ia()?.nivelIa === 'INTEGRADA');
  protected readonly faltaClave = computed(() => this.ia()?.estado === 'FALTA_CLAVE');
  protected readonly noFunciona = computed(() => this.ia()?.estado === 'NO_FUNCIONA');
  protected readonly workspace = computed(() => this.ia()?.workspace ?? null);
  protected readonly clave = computed(() => this.ia()?.clave ?? null);
  /** Con la Admin API, la clave se exige dentro del espacio de trabajo registrado. */
  protected readonly pideWorkspaceAntes = computed(
    () => this.ia()?.adminConfigurada === true && this.workspace() === null,
  );
  protected readonly mostrarFormularioDeClave = computed(
    () =>
      this.integrada() && (this.faltaClave() || this.reemplazando()) && !this.pideWorkspaceAntes(),
  );
  protected readonly modelos = computed(() =>
    (this.ia()?.modelosPermitidos ?? []).map((id) => ({
      id,
      nombre: MODELOS[id]?.nombre ?? id,
      texto: MODELOS[id]?.texto ?? null,
    })),
  );
  protected readonly modeloCambiado = computed(
    () => this.modeloElegido() !== null && this.modeloElegido() !== this.ia()?.modelo,
  );
  protected readonly nombreDelModelo = computed(() => {
    const id = this.ia()?.modelo;
    return id ? (MODELOS[id]?.nombre.split(' — ')[0] ?? id) : null;
  });
  protected readonly consumo = computed(() => this.ia()?.consumo ?? null);
  protected readonly nombreDelMesEnCurso = computed(() => nombreDelMes(this.consumo()?.mes ?? ''));
  protected readonly agotado = computed(() => this.consumo()?.agotado === true);
  protected readonly cercaDelCupo = computed(
    () => !this.agotado() && this.consumo()?.superoAviso === true,
  );
  protected readonly porcentaje = computed(() =>
    Math.round(this.consumo()?.porcentajeDelCupo ?? 0),
  );
  protected readonly alcanzaHasta = computed(() =>
    diaYMes(this.consumo()?.fechaEstimadaDeAgotamiento),
  );
  protected readonly rutaDelHistorial = computed(() => rutaHistorialDeIa(this.orgId()));
  protected readonly cupoCambiado = computed(() => {
    this.campoCupoValor();
    const nuevo = leerImporte(this.campoCupo.value);
    return nuevo !== null && nuevo !== this.consumo()?.cupoUsd;
  });
  private readonly campoCupoValor = signal('');
  protected readonly dolares = formatearDolares;
  protected readonly cupo = formatearCupo;
  protected readonly nombreDelMes = nombreDelMes;
  /** Un error de Anthropic ya visto abre el diagnóstico sin que haya que buscarlo. */
  protected readonly diagnosticoAbierto = computed(() => this.noFunciona());

  constructor() {
    effect(() => {
      this.orgId();
      untracked(() => {
        this.ocupado.set(null);
        this.reemplazando.set(false);
        this.prueba.set(null);
        this.error.set(null);
        this.campoClave.reset();
        this.campoWorkspaceId.reset();
        this.campoWorkspaceNombre.reset();
        this.campoCupo.reset();
        this.errorDeCupo.set(null);
        this.anteriores.set([]);
        this.cargar();
      });
    });
  }

  protected cargar(): void {
    this.estado.set('cargando');
    this.errorDeLectura.set(null);
    this.delCentroActual(this.api.getIaDePlataforma({ orgId: this.orgId() })).subscribe({
      next: (ia) => {
        this.aplicar(ia);
        this.estado.set('listo');
        if (ia.nivelIa === 'INTEGRADA') {
          this.cargarAnteriores(ia.consumo?.mes);
        }
      },
      error: (error: unknown) => {
        this.errorDeLectura.set(mensajeDe(error));
        this.estado.set('error');
      },
    });
  }

  /** Los tres meses previos al en curso; el historial completo trae también el actual. */
  private cargarAnteriores(mesEnCurso: string | undefined): void {
    this.anterioresError.set(null);
    this.delCentroActual(
      this.api.getHistorialDeIa({ orgId: this.orgId(), page: 0, size: MESES_ANTERIORES + 1 }),
    ).subscribe({
      next: (historial) =>
        this.anteriores.set(
          historial.content.filter((m) => m.mes !== mesEnCurso).slice(0, MESES_ANTERIORES),
        ),
      error: (error: unknown) => this.anterioresError.set(mensajeDe(error)),
    });
  }

  /** Lleva el foco al campo del cupo (desde el aviso de cupo casi agotado). */
  protected irAlCupo(): void {
    const campo = document.getElementById('ia-cupo');
    campo?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    campo?.focus();
  }

  protected guardarCupo(evento?: Event): void {
    evento?.preventDefault();
    if (this.ocupado() !== null) {
      return;
    }
    const cupoUsd = leerImporte(this.campoCupo.value);
    if (cupoUsd === null || cupoUsd < 0.01 || cupoUsd > 100000) {
      this.errorDeCupo.set('Poné un monto en dólares entre 0,01 y 100.000.');
      return;
    }
    this.errorDeCupo.set(null);
    this.ocupado.set('cupo');
    this.error.set(null);
    this.delCentroActual(
      this.api.fijarCupoDeIa({ orgId: this.orgId(), fijarCupoDeIa: { cupoUsd } }),
    ).subscribe({
      next: (consumo) => {
        // Devuelve el mes en curso con el cupo nuevo: se actualiza sin releer la ficha.
        this.ia.update((ia) => (ia === null ? ia : { ...ia, consumo }));
        this.campoCupo.setValue('');
        this.campoCupoValor.set('');
        this.ocupado.set(null);
        this.avisos.exito('Cupo mensual actualizado');
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDe(error));
      },
    });
  }

  protected alEscribirCupo(): void {
    this.campoCupoValor.set(this.campoCupo.value);
  }

  protected guardarClave(evento?: Event): void {
    evento?.preventDefault();
    if (this.ocupado() !== null) {
      return;
    }
    if (this.campoClave.invalid || this.campoClave.value.trim() === '') {
      this.campoClave.markAsTouched();
      return;
    }
    const clave = this.campoClave.value.trim();
    // Se vacia antes de que vuelva la respuesta: la clave no queda en el formulario.
    this.campoClave.reset();
    this.ocupado.set('guardando');
    this.error.set(null);
    this.prueba.set(null);
    this.delCentroActual(
      this.api.cargarClaveDeIaDePlataforma({
        orgId: this.orgId(),
        cargarClaveDeAnthropic: { clave },
      }),
    ).subscribe({
      next: (ia) => {
        this.aplicar(ia);
        this.ocupado.set(null);
        this.reemplazando.set(false);
        this.avisos.exito('Clave verificada: la IA del centro está activa');
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDeClave(error));
      },
    });
  }

  protected probar(): void {
    if (this.ocupado() !== null) {
      return;
    }
    this.ocupado.set('probando');
    this.error.set(null);
    this.prueba.set(null);
    this.delCentroActual(this.api.probarClaveDeIaDePlataforma({ orgId: this.orgId() })).subscribe({
      next: (prueba) => {
        this.prueba.set(prueba);
        this.ocupado.set(null);
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDeClave(error));
      },
    });
  }

  /** Con la Admin API crea el espacio de trabajo; sin ella registra el que se creó en Console. */
  protected registrarWorkspace(evento?: Event): void {
    evento?.preventDefault();
    if (this.ocupado() !== null) {
      return;
    }
    const workspaceId = this.campoWorkspaceId.value.trim();
    const nombre = this.campoWorkspaceNombre.value.trim();
    this.ocupado.set('workspace');
    this.error.set(null);
    this.delCentroActual(
      this.api.registrarWorkspaceDeIa({
        orgId: this.orgId(),
        ...(workspaceId === ''
          ? {}
          : { registrarWorkspaceDeIa: { workspaceId, ...(nombre === '' ? {} : { nombre }) } }),
      }),
    ).subscribe({
      next: (ia) => {
        this.aplicar(ia);
        this.ocupado.set(null);
        this.campoWorkspaceId.reset();
        this.campoWorkspaceNombre.reset();
        this.avisos.exito(
          workspaceId === ''
            ? 'Espacio de trabajo creado en Anthropic'
            : 'Espacio de trabajo registrado',
        );
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDe(error));
      },
    });
  }

  protected guardarModelo(): void {
    const modelo = this.modeloElegido();
    if (this.ocupado() !== null || modelo === null || !this.modeloCambiado()) {
      return;
    }
    this.ocupado.set('modelo');
    this.error.set(null);
    this.delCentroActual(
      this.api.cambiarModeloDeIaDePlataforma({
        orgId: this.orgId(),
        cambiarModeloDeIa: { modelo },
      }),
    ).subscribe({
      next: (ia) => {
        this.aplicar(ia);
        this.ocupado.set(null);
        this.avisos.exito('Modelo cambiado');
      },
      error: (error: unknown) => {
        this.ocupado.set(null);
        this.error.set(mensajeDeClave(error));
      },
    });
  }

  protected cancelarReemplazo(): void {
    this.reemplazando.set(false);
    this.campoClave.reset();
  }

  protected fecha(instante: string | undefined): string {
    return formatearInstante(instante) ?? '';
  }

  private aplicar(ia: IaDePlataforma): void {
    this.ia.set(ia);
    this.modeloElegido.set(ia.modelo ?? null);
  }

  /** Descarta la respuesta de un pedido que salio cuando ya se estaba mirando otro centro. */
  private delCentroActual<T>(pedido: Observable<T>): Observable<T> {
    const orgId = this.orgId();
    const vigente = (): boolean => this.orgId() === orgId;
    return new Observable<T>((destino) =>
      pedido.subscribe({
        next: (valor) => vigente() && destino.next(valor),
        error: (error: unknown) => vigente() && destino.error(error),
        complete: () => destino.complete(),
      }),
    );
  }
}

function mensajeDe(error: unknown): string {
  return error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.';
}

/** Los rechazos de la clave traen la explicación real (otro espacio de trabajo, token, etc.). */
function mensajeDeClave(error: unknown): string {
  if (error instanceof AkineHttpError) {
    if (error.esRateLimited) {
      return 'Hubo demasiadas verificaciones seguidas. Esperá unos minutos y volvé a intentar.';
    }
    if (error.problemType === 'clave-no-verificada') {
      return 'No pudimos hablar con Anthropic para verificar la clave. Volvé a intentar en un momento.';
    }
    return error.mensaje;
  }
  return 'Volvé a intentar en un momento.';
}
