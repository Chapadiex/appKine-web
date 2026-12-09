import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { Icono } from '../../../../shared/components/icono/icono';
import { ErrorDictado } from '../../../../shared/dictado/dictado-errors';
import { DictadoStore, MAXIMO_DE_GRABACION_MS } from '../../../../shared/dictado/dictado.store';
import { interpretarDictadoDeFicha, nadaReconocido } from '../../models/dictado-de-ficha';
import { esOrdenDeBorrado } from '../../models/orden-de-borrado';
import {
  DudaDeDictado,
  FichaDeIa,
  ResultadoDeUnion,
  fichaDesdeIa,
  unirDictados,
} from '../../models/union-de-dictados';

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
  /** Lo que el modelo y las reglas no dijeron igual: espera una decisión y no está en la ficha. */
  readonly porConfirmar?: readonly DudaDeDictado[];
  /** La IA estaba habilitada y no respondió: se leyó solo con las reglas. */
  readonly sinIa?: boolean;
}

/** Lo que la barra entendió de un dictado: la unión de las dos vías y si la IA falló. */
export interface DictadoEntendido extends ResultadoDeUnion {
  /** La IA estaba habilitada y falló o no llegó a tiempo (no cuando el centro no la usa). */
  readonly sinIa: boolean;
}

/** Cómo se resolvió una duda: una de las dos opciones (0 la del modelo, 1 la de las reglas), o aceptar / descartar. */
export interface ResolucionDeDuda {
  readonly clave: string;
  readonly eleccion: 0 | 1 | 'aceptar' | 'descartar';
}

/**
 * Cuánto se espera al modelo antes de seguir solo con las reglas.
 * Orientativo; se fija con lo medido en F2 (p50 y p95 de la latencia real).
 */
export const PLAZO_IA_MS = 20_000;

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
  /** La pantalla está aplicando la decisión de una duda: los botones esperan. */
  readonly resolviendo = input(false);
  /** Hay una orden de borrado esperando confirmación: se muestra en lugar del resultado. */
  readonly conOrden = input(false);

  /** Lo entendido (la unión de las reglas y el modelo), para que la pantalla lo guarde. */
  readonly cargar = output<DictadoEntendido>();
  /** Una decisión sobre un dato «por confirmar». */
  readonly resolver = output<ResolucionDeDuda>();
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
  private readonly host = inject(ElementRef<HTMLElement>);
  private enfocarAlResolver = false;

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
    const hecho = this.resultado();
    return (hecho?.cambios.length || hecho?.porConfirmar?.length) && !this.conOrden()
      ? 'resultado'
      : 'reposo';
  });

  protected readonly pendientes = computed(() => this.resultado()?.porConfirmar ?? []);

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
    if (cambios.length === 0 && this.pendientes().length > 0) {
      return 'Todavía no se cargó ningún dato';
    }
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
        return [
          `${this.titulo()}: ${(this.resultado()?.cambios ?? []).map((c) => c.valor).join(', ')}.`,
          this.pendientes().length
            ? `Faltan ${this.pendientes().length} por confirmar: ${this.pendientes()
                .map((d) => d.texto)
                .join('; ')}.`
            : '',
          this.resultado()?.sinIa
            ? 'Esta vez se leyó sin la IA, solo con las reglas. Revisá que no falte nada.'
            : '',
        ]
          .filter(Boolean)
          .join(' ');
      default:
        return '';
    }
  });

  constructor() {
    // Al resolver una duda su fila desaparece: el foco pasa a la que sigue (o a «Listo»).
    effect(() => {
      this.pendientes();
      if (this.enfocarAlResolver && !this.resolviendo()) {
        this.enfocarAlResolver = false;
        queueMicrotask(() => {
          const raiz = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(
            '.barra__pendientes button:not(:disabled), .barra__listo',
          );
          raiz?.focus();
        });
      }
    });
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
      const texto = await this.dictado.transcribir(this, 'FICHA');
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
      const reglas = interpretarDictadoDeFicha(texto);
      // Las dos vías corren juntas: el modelo se pide antes de leer con las reglas.
      const delModelo = this.preguntarAlModelo(texto);
      const { ia, sinIa } = await delModelo;
      const entendido: DictadoEntendido = { ...unirDictados(reglas, ia, texto), sinIa };
      if (
        entendido.via === 'reglas'
          ? nadaReconocido(reglas)
          : nadaReconocido(entendido.directo) &&
            entendido.porConfirmar.length === 0 &&
            entendido.observaciones.length === 0
      ) {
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

  /**
   * Lo que entiende el modelo, o `null` si no hay modelo: falla, tarda más que `PLAZO_IA_MS` o el
   * dictado está deshabilitado. `sinIa` avisa solo cuando la IA estaba y no respondió; un centro sin
   * IA (409 `dictado-deshabilitado`) sigue con las reglas sin ningún aviso.
   */
  private async preguntarAlModelo(
    texto: string,
  ): Promise<{ ia: FichaDeIa | null; sinIa: boolean }> {
    let plazo: ReturnType<typeof setTimeout> | undefined;
    const vencido = new Promise<'vencido'>((resolver) => {
      plazo = setTimeout(() => resolver('vencido'), PLAZO_IA_MS);
    });
    try {
      const respuesta = await Promise.race([this.dictado.proponerFicha(texto), vencido]);
      if (respuesta === 'vencido') {
        return { ia: null, sinIa: true };
      }
      return { ia: fichaDesdeIa(respuesta), sinIa: false };
    } catch (error) {
      return { ia: null, sinIa: (error as ErrorDictado | undefined)?.causa !== 'deshabilitado' };
    } finally {
      clearTimeout(plazo);
    }
  }

  protected decidir(duda: DudaDeDictado, eleccion: ResolucionDeDuda['eleccion']): void {
    if (this.resolviendo()) {
      return;
    }
    this.enfocarAlResolver = true;
    this.resolver.emit({ clave: duda.clave, eleccion });
  }

  /** «Actividad física: Regular o Ocasional» → rótulo y valor, para mostrarlos con distinto peso. */
  protected partes(duda: DudaDeDictado): { rotulo: string; valor: string } {
    const i = duda.texto.indexOf(': ');
    return i < 0
      ? { rotulo: duda.texto, valor: '' }
      : { rotulo: duda.texto.slice(0, i), valor: duda.texto.slice(i + 2) };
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
