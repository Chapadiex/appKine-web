import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { Icono } from '../../../../shared/components/icono/icono';
import { ErrorDictado } from '../../../../shared/dictado/dictado-errors';
import { DictadoStore, MAXIMO_DE_GRABACION_MS } from '../../../../shared/dictado/dictado.store';
import {
  FichaDictada,
  interpretarDictadoDeFicha,
  nadaReconocido,
} from '../../models/dictado-de-ficha';
import { esOrdenDeBorrado } from '../../models/orden-de-borrado';

/** Un dato que cambió el último dictado, para mostrarlo en la barra y resaltarlo en su campo. */
export interface CambioDictado {
  /** Con qué se resalta el campo: `ocupacion`, `peso`, `cond:DIABETES`, `ant:12`, `obs`… */
  readonly clave: string;
  readonly rotulo: string;
  readonly valor: string;
  /** Lo sacó una orden ("sacá la diabetes") en vez de cargarlo. */
  readonly quitado?: boolean;
}

/** Lo que dejó el último dictado. `vez` cambia con cada uno, para volver a animar. */
export interface ResultadoDeDictado {
  readonly vez: number;
  readonly cambios: readonly CambioDictado[];
}

type Paso = 'reposo' | 'grabando' | 'procesando' | 'resultado';

/** Los pasos reales de un dictado, en el orden en que pasan. */
export const ETAPAS_DEL_DICTADO = [
  'Transcribiendo tu voz',
  'Entendiendo los datos',
  'Cargando en la ficha',
] as const;

/** Para una etapa que tarda. Ninguna promete un tiempo ni afirma algo que no esté pasando. */
export const FRASES_DE_ESPERA: readonly string[] = [
  'Escuchando la grabación con atención',
  'Separando cada dato en su campo',
  'Un momento, ya casi está',
  'Sigo con tu dictado',
  'Gracias por esperar',
];

/** Una etapa sin cambios por este tiempo muestra una frase; después cambia cada `CADA_FRASE_MS`. */
export const SILENCIO_MS = 3500;
export const CADA_FRASE_MS = 3500;
const TIC_MS = 250;
/** Cuántos datos se ven como chips antes del "+N". */
const CHIPS_VISIBLES = 5;

/**
 * La barra de dictado de la ficha (opción A, 09/12/2026): grabar, esperar, ver lo cargado,
 * deshacer y confirmar un borrado pasan en el mismo lugar, al pie de la ficha.
 *
 * Se graba recorriendo la pantalla ("ocupación programador, peso 80, tiene diabetes…"), el servidor
 * transcribe y la pantalla reparte lo dicho con reglas. Se carga todo sin paso de revisión (pedido
 * del usuario, 23/11/2026); la barra muestra qué cambió y deja deshacerlo sin límite de tiempo.
 */
@Component({
  selector: 'app-dictado-de-ficha',
  imports: [Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dictado-de-ficha.html',
  styleUrl: './dictado-de-ficha.css',
})
export class DictadoDeFicha {
  /** La pantalla está guardando lo dictado (o quitando, o deshaciendo). */
  readonly cargando = input(false);
  /** Lo que dejó el último dictado; `null` cuando no hay nada que mostrar. */
  readonly resultado = input<ResultadoDeDictado | null>(null);
  /** Cuántos dictados se pueden deshacer. */
  readonly deshacibles = input(0);
  /** Hay una orden de borrado esperando confirmación: se muestra en lugar del resultado. */
  readonly conOrden = input(false);

  /** Lo entendido, para que la pantalla lo guarde. */
  readonly cargar = output<FichaDictada>();
  /**
   * Un dictado que empieza con "borrá", "sacá", "quitá" o "deshacé": no se carga, la pantalla lo
   * busca en lo que ya hay y pide confirmar.
   */
  readonly ordenar = output<string>();
  /** Un error para mostrar. */
  readonly problema = output<string>();
  readonly deshacer = output<void>();
  /** La persona ya vio el resultado: la barra vuelve a reposo y los campos dejan de resaltar. */
  readonly cerrar = output<void>();

  protected readonly dictado = inject(DictadoStore);

  /** Índice en `ETAPAS_DEL_DICTADO` mientras transcribe o entiende; `null` fuera de eso. */
  private readonly etapa = signal<number | null>(null);
  protected readonly segundos = signal(0);
  protected readonly frase = signal<string | null>(null);
  protected readonly verCambios = signal(false);

  private limite: ReturnType<typeof setTimeout> | undefined;
  private reloj: ReturnType<typeof setInterval> | undefined;
  private espera: ReturnType<typeof setInterval> | undefined;
  private ultimoCambio = 0;
  private ultimaFrase = 0;
  private frases = 0;

  protected readonly paso = computed<Paso>(() => {
    if (this.etapa() !== null || this.cargando()) {
      return 'procesando';
    }
    if (this.dictado.grabando(this)) {
      return 'grabando';
    }
    return this.resultado()?.cambios.length && !this.conOrden() ? 'resultado' : 'reposo';
  });

  /** La etapa que se muestra: si la pantalla está guardando, la última. */
  protected readonly etapaActual = computed(
    () => this.etapa() ?? (this.cargando() ? ETAPAS_DEL_DICTADO.length - 1 : 0),
  );
  protected readonly etapas = ETAPAS_DEL_DICTADO;

  protected readonly tiempo = computed(() => {
    const s = this.segundos();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  protected readonly chips = computed(() =>
    (this.resultado()?.cambios ?? []).slice(0, CHIPS_VISIBLES),
  );
  protected readonly ocultos = computed(() =>
    Math.max(0, (this.resultado()?.cambios.length ?? 0) - CHIPS_VISIBLES),
  );

  /** "Se cargaron 8 datos", "Se quitó 1 dato". */
  protected readonly titulo = computed(() => {
    const cambios = this.resultado()?.cambios ?? [];
    const quitados = cambios.filter((c) => c.quitado).length;
    const cargados = cambios.length - quitados;
    const texto = [
      cargados ? `${cargados === 1 ? 'se cargó' : 'se cargaron'} ${datos(cargados)}` : '',
      quitados ? `${quitados === 1 ? 'se quitó' : 'se quitaron'} ${datos(quitados)}` : '',
    ]
      .filter(Boolean)
      .join(' y ');
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  });

  /** Qué hace el micrófono ahora: es un solo botón, siempre en el mismo lugar. */
  protected readonly etiquetaDelMic = computed(() => {
    switch (this.paso()) {
      case 'grabando':
        return 'Terminar el dictado y cargar';
      case 'procesando':
        return 'Procesando el dictado';
      case 'resultado':
        return 'Dictar de nuevo';
      default:
        return this.conOrden() ? 'Confirmá o cancelá lo que se va a quitar' : 'Dictar la ficha';
    }
  });

  /** El estado en palabras para el lector de pantalla: sólo cambios reales, una vez cada uno. */
  protected readonly anuncio = computed(() => {
    switch (this.paso()) {
      case 'grabando':
        return 'Grabando el dictado. Tocá Terminar y cargar, o Cancelar para descartar.';
      case 'procesando':
        return `${ETAPAS_DEL_DICTADO[this.etapaActual()]}…`;
      case 'resultado':
        return `${this.titulo()}: ${(this.resultado()?.cambios ?? []).map((c) => c.valor).join(', ')}.`;
      default:
        return '';
    }
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.pararRelojes();
      this.dictado.cancelar(this);
    });
  }

  protected async grabar(): Promise<void> {
    try {
      await this.dictado.empezar(this);
      this.verCambios.set(false);
      this.segundos.set(0);
      clearInterval(this.reloj);
      this.reloj = setInterval(() => this.segundos.update((s) => s + 1), 1000);
      this.limite = setTimeout(() => {
        this.terminar().catch(() => undefined);
      }, MAXIMO_DE_GRABACION_MS);
    } catch (error) {
      this.problema.emit((error as ErrorDictado).mensaje);
    }
  }

  protected tocarMic(): void {
    if (this.paso() === 'grabando') {
      this.terminar().catch(() => undefined);
    } else if (this.paso() !== 'procesando' && !this.conOrden()) {
      this.grabar().catch(() => undefined);
    }
  }

  protected descartar(): void {
    this.pararRelojes();
    this.dictado.cancelar(this);
  }

  protected async terminar(): Promise<void> {
    clearTimeout(this.limite);
    clearInterval(this.reloj);
    if (!this.dictado.grabando(this)) {
      return;
    }
    this.irAEtapa(0);
    this.empezarEspera();
    try {
      const texto = await this.dictado.transcribir(this);
      if (!texto) {
        this.problema.emit(
          'No se entendió el dictado. Probá de nuevo hablando más cerca del micrófono.',
        );
        return;
      }
      this.irAEtapa(1);
      if (esOrdenDeBorrado(texto)) {
        this.ordenar.emit(texto);
        return;
      }
      const entendido = interpretarDictadoDeFicha(texto);
      if (nadaReconocido(entendido)) {
        this.problema.emit(
          `No reconocí ningún dato en «${texto}». Probá nombrando cada campo: «peso 80», «tiene diabetes»…`,
        );
        return;
      }
      this.irAEtapa(2);
      this.cargar.emit(entendido);
    } catch (error) {
      this.problema.emit((error as ErrorDictado).mensaje);
    } finally {
      // Si la pantalla sigue guardando, `cargando` mantiene la espera en "Cargando en la ficha".
      this.etapa.set(null);
    }
  }

  protected alternarCambios(): void {
    this.verCambios.update((v) => !v);
  }

  /** Cada cambio entra un poco después del anterior. */
  protected retraso(i: number): string {
    return `${i * 165}ms`;
  }

  private irAEtapa(i: number): void {
    this.etapa.set(i);
    this.ultimoCambio = Date.now();
    this.frase.set(null);
  }

  /** La frase de compañía aparece si una etapa tarda y cambia cada pocos segundos sin repetir. */
  private empezarEspera(): void {
    clearInterval(this.espera);
    this.espera = setInterval(() => this.alPasarElTiempo(Date.now()), TIC_MS);
  }

  private alPasarElTiempo(ahora: number): void {
    if (this.paso() !== 'procesando') {
      clearInterval(this.espera);
      this.frase.set(null);
      return;
    }
    if (ahora - this.ultimoCambio < SILENCIO_MS) {
      return;
    }
    if (this.frase() === null || ahora - this.ultimaFrase >= CADA_FRASE_MS) {
      this.frase.set(FRASES_DE_ESPERA[this.frases++ % FRASES_DE_ESPERA.length]);
      this.ultimaFrase = ahora;
    }
  }

  private pararRelojes(): void {
    clearTimeout(this.limite);
    clearInterval(this.reloj);
    clearInterval(this.espera);
  }
}

function datos(n: number): string {
  return `${n} ${n === 1 ? 'dato' : 'datos'}`;
}
