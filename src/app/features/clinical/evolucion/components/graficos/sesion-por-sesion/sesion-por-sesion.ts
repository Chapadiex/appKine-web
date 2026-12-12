import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  linkedSignal,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';

import {
  FORMAS,
  FormaDeMarca,
  dia,
  diaMes,
  idUnico,
  numero,
  rayado,
  tramosSinHuecos,
  trazo,
  trazoDeForma,
} from '../escalas';
import {
  EventoDelPlan,
  Hueco,
  RefiereElPaciente,
  SesionDelGrafico,
  TratamientoDelGrafico,
} from '../modelos-de-graficos';

/* Medidas del dibujo, en unidades del viewBox (maqueta: `graficoSesiones`). */
const ANCHO = 1100;
const IZQUIERDA = 190;
const DERECHA = 150;
const ARRIBA = 44;
const ALTO_DOLOR = 180;
const SEPARACION = 84;
const FILA = 26;
/** Debajo de esta distancia dos fechas se pisan: la segunda baja un renglón. */
const FECHAS_JUNTAS = 44;
/** Nombre de tratamiento más largo que entra a la izquierda del dibujo. */
const NOMBRE_MAXIMO = 26;
/** Tratamientos con fila propia; el resto va junto en «Otros». */
export const TRATAMIENTOS_CON_FILA = 4;
/** Lo que se corre el borde del atenuado como mucho desde la sesión de adentro, en unidades del dibujo. */
const MARGEN_DEL_PERIODO = 18;
const MS_POR_DIA = 86_400_000;

const PALABRA: Record<RefiereElPaciente, string | null> = {
  MEJOR: 'mejor',
  IGUAL: 'igual',
  PEOR: 'peor',
  SIN_REFERENCIA: null,
};

interface FilaDeTratamiento {
  readonly clave: string;
  readonly nombre: string;
  readonly nombreCompleto: string;
  readonly total: number;
  readonly forma: FormaDeMarca | 'otros';
  readonly color: string;
  readonly ids: ReadonlySet<string>;
}

/** La sesión ya ubicada en el dibujo. */
interface SesionUbicada {
  readonly clave: string;
  readonly sesion: SesionDelGrafico;
  readonly dia: number;
  readonly x: number;
  readonly yFecha: number;
  readonly fecha: string;
  readonly refiere: string | null;
  /** Renglón de la palabra: alterna con la anterior si quedaron a menos de `FECHAS_JUNTAS`. */
  readonly yRefiere: number;
  readonly tratamientos: string;
  /** Posición de la fecha en la capa de botones, en porcentaje del dibujo. */
  readonly izquierda: number;
  readonly arribaFecha: number;
}

/** El período elegido con «Desde» y «Hasta», ya leído. */
interface PeriodoElegido {
  readonly desde: number;
  readonly hasta: number;
  readonly invertidas: boolean;
  readonly unDia: boolean;
  readonly esTodo: boolean;
  readonly enRango: readonly SesionUbicada[];
}

/** Un punto de dolor: también es una parada del teclado. */
interface PuntoDeDolor {
  readonly clave: string;
  readonly dia: number;
  readonly x: number;
  readonly y: number;
  readonly izquierda: number;
  readonly arriba: number;
  readonly texto: string;
}

/**
 * «Sesión por sesión»: el dolor, lo que refiere el paciente y los tratamientos de cada sesión en un
 * solo dibujo con un único eje de fechas, así cada sesión cae en la misma vertical arriba y abajo.
 * Es la especificación de la maqueta aprobada (función `graficoSesiones`).
 *
 * <p><b>Qué se ve.</b> Arriba el dolor de 0 a 10 con el piso marcado, la línea del valor al empezar
 * (rayas) y la de la referencia de 2 puntos menos (puntos); la línea se corta donde no hubo
 * sesiones y ese tramo se raya en todo el alto. Los cambios de plan son líneas violetas de rayas
 * con su rótulo. En el medio, la palabra que refirió el paciente (solo «peor» se resalta). Abajo,
 * una fila por tratamiento con color y forma propios (círculo, cuadrado, rombo, triángulo: se
 * distinguen sin color) y una marca en cada sesión en que se aplicó; más de cuatro van en «Otros».
 *
 * <p><b>Accesible sin el dibujo.</b> El dibujo es una imagen con un resumen como nombre y, al lado,
 * una tabla oculta con los mismos datos. Cada punto de dolor es además un botón con su lectura:
 * una sola parada de tabulación y las flechas recorren las sesiones; el foco y el puntero abren el
 * mismo globo (fecha · sesión · dolor · refiere).
 *
 * <p><b>En el teléfono</b> el dibujo conserva un ancho mínimo y se desplaza de costado dentro de su
 * marco: la página no.
 */
@Component({
  selector: 'app-sesion-por-sesion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  templateUrl: './sesion-por-sesion.html',
  styleUrl: './sesion-por-sesion.css',
})
export class SesionPorSesion {
  /** Las sesiones cerradas del caso, en orden cronológico. Las ausentes no se dibujan. */
  readonly sesiones = input.required<readonly SesionDelGrafico[]>();
  /** Tratamientos del caso, ordenados por la primera sesión en que aparecen. */
  readonly tratamientos = input<readonly TratamientoDelGrafico[]>([]);
  /** Tramos sin sesiones. */
  readonly huecos = input<readonly Hueco[]>([]);
  /** Versiones del plan. */
  readonly eventosDelPlan = input<readonly EventoDelPlan[]>([]);
  /**
   * Dolor al empezar (línea de rayas). Por defecto, el de la primera sesión con dolor; la página
   * puede pasar el promedio inicial del servidor (`cambioDelDolor.promedioInicial`).
   */
  readonly alEmpezar = input<number | null | undefined>(undefined);
  /**
   * Referencia de cambio importante (línea de puntos). Por defecto, el valor al empezar menos 2.
   * Si no queda por encima de 0 (empezó con dolor bajo) no se dibuja.
   */
  readonly referencia = input<number | null | undefined>(undefined);

  protected readonly ancho = ANCHO;
  protected readonly izquierda = IZQUIERDA;
  protected readonly bordeDerecho = ANCHO - DERECHA;
  protected readonly arriba = ARRIBA;
  protected readonly id = idUnico('sesion-por-sesion');
  protected readonly marcasDeDolor = [0, 2, 4, 6, 8, 10];

  private readonly botones = viewChildren<ElementRef<HTMLButtonElement>>('punto');
  private readonly marco = viewChild<ElementRef<HTMLElement>>('marco');

  constructor() {
    // En el teléfono el dibujo se desplaza de costado: la sesión abierta abajo se trae a la vista.
    afterRenderEffect(() => {
      const sesion = this.detalle()?.sesion;
      const marco = this.marco()?.nativeElement;
      if (!sesion || !marco || marco.scrollWidth <= marco.clientWidth) {
        return;
      }
      const x = (sesion.izquierda / 100) * marco.scrollWidth;
      marco.scrollLeft = Math.max(0, x - marco.clientWidth / 2);
    });
  }

  /** Sesiones presentes, ordenadas por fecha. */
  private readonly presentes = computed(() =>
    this.sesiones()
      .filter((s) => s.presente !== false)
      .map((s) => ({ sesion: s, dia: dia(s.fecha) }))
      .sort((a, b) => a.dia - b.dia || a.sesion.numero - b.sesion.numero),
  );

  /** Sin ninguna sesión presente no hay qué dibujar: se dice. */
  protected readonly sinSesiones = computed(() => this.presentes().length === 0);

  /** Primer y último día con sesión: los límites de «Desde» y «Hasta». */
  protected readonly limites = computed(() => {
    const p = this.presentes();
    return p.length === 0 ? null : { primero: p[0].dia, ultimo: p[p.length - 1].dia };
  });

  /** «Desde» y «Hasta»: arrancan en todo el caso y vuelven a eso si cambian las sesiones. */
  readonly desde = linkedSignal<number | null>(() => this.limites()?.primero ?? null);
  readonly hasta = linkedSignal<number | null>(() => this.limites()?.ultimo ?? null);

  /** La sesión abierta abajo del dibujo (su clave), o null. */
  readonly elegida = linkedSignal<string | null>(() => {
    this.presentes();
    return null;
  });

  /** Índice del punto activo (globo abierto), o null. */
  protected readonly activo = signal<number | null>(null);

  /**
   * Días del eje: siempre todo el caso con un poco de aire, al menos 4 semanas. El período elegido
   * no cambia la escala: lo de afuera se atenúa (maqueta: x0, x1).
   */
  private readonly dominio = computed(() => {
    const p = this.presentes();
    if (p.length === 0) {
      return null;
    }
    const primero = p[0].dia;
    return { desde: primero - 2, hasta: Math.max(p[p.length - 1].dia + 4, primero + 28) };
  });

  private readonly X = computed(() => {
    const d = this.dominio();
    return (n: number) =>
      d === null
        ? IZQUIERDA
        : IZQUIERDA + ((n - d.desde) / (d.hasta - d.desde)) * (ANCHO - IZQUIERDA - DERECHA);
  });

  protected Y(valor: number): number {
    return ARRIBA + ALTO_DOLOR - (valor / 10) * ALTO_DOLOR;
  }

  protected readonly piso = this.Y(0);
  protected readonly filaDeRefiere = this.Y(0) + 26;
  /** Segundo renglón de «Refiere»: entra antes del bloque de tratamientos (`SEPARACION`). */
  private readonly segundoRenglonDeRefiere = 14;
  protected readonly inicioDeTratamientos = this.Y(0) + SEPARACION;

  /** Filas de tratamientos: hasta cuatro con nombre propio y, si hay más, «Otros». */
  protected readonly filas = computed<FilaDeTratamiento[]>(() => {
    const todos = this.tratamientos();
    const propios = todos.slice(0, TRATAMIENTOS_CON_FILA);
    const filas: FilaDeTratamiento[] = propios.map((t, i) => ({
      clave: t.id,
      nombre: recortar(t.nombre),
      nombreCompleto: t.nombre,
      total: t.total,
      forma: FORMAS[i],
      color: `var(--color-evolucion-tratamiento-${i + 1})`,
      ids: new Set([t.id]),
    }));
    const resto = todos.slice(TRATAMIENTOS_CON_FILA);
    if (resto.length > 0) {
      const ids = new Set(resto.map((t) => t.id));
      filas.push({
        clave: 'otros',
        nombre: 'Otros',
        nombreCompleto: `Otros: ${resto.map((t) => t.nombre).join(', ')}`,
        total: this.presentes().filter((p) => p.sesion.practicas.some((id) => ids.has(id))).length,
        forma: 'otros',
        color: 'var(--color-texto-suave)',
        ids,
      });
    }
    return filas;
  });

  protected readonly finDeTratamientos = computed(
    () => this.inicioDeTratamientos + this.filas().length * FILA,
  );

  protected readonly alto = computed(() => this.finDeTratamientos() + 52);

  /** Sesiones dentro del período, con su fecha abajo (alternando renglón si están juntas). */
  protected readonly visibles = computed<SesionUbicada[]>(() => {
    const d = this.dominio();
    if (d === null) {
      return [];
    }
    const X = this.X();
    const fin = this.finDeTratamientos();
    const nombres = new Map(this.tratamientos().map((t) => [t.id, t.nombre]));
    let anterior = -Infinity;
    let abajo = false;
    // Las palabras de «Refiere» siguen el mismo criterio que las fechas, pero contando solo las
    // sesiones que tienen palabra: dos juntas («peor» e «igual») no se pisan.
    let palabraAnterior = -Infinity;
    let palabraAbajo = false;
    return this.presentes()
      .filter((p) => p.dia >= d.desde && p.dia <= d.hasta)
      .map((p) => {
        const x = X(p.dia);
        abajo = x - anterior < FECHAS_JUNTAS ? !abajo : false;
        anterior = x;
        const palabra = p.sesion.numero > 1 && p.sesion.refiere ? PALABRA[p.sesion.refiere] : null;
        if (palabra) {
          palabraAbajo = x - palabraAnterior < FECHAS_JUNTAS ? !palabraAbajo : false;
          palabraAnterior = x;
        }
        return {
          clave: p.sesion.sesionId ?? String(p.sesion.numero),
          sesion: p.sesion,
          dia: p.dia,
          x,
          yFecha: fin + 24 + (abajo ? 16 : 0),
          fecha: diaMes(p.dia),
          refiere: palabra,
          yRefiere:
            this.filaDeRefiere + 4 + (palabra && palabraAbajo ? this.segundoRenglonDeRefiere : 0),
          tratamientos: p.sesion.practicas.map((id) => nombres.get(id) ?? id).join(', '),
          izquierda: (x / ANCHO) * 100,
          arribaFecha: ((fin + 24 + (abajo ? 16 : 0) - 4) / this.alto()) * 100,
        };
      });
  });

  /** El período de «Desde» y «Hasta», con las sesiones que caen adentro. */
  protected readonly periodo = computed<PeriodoElegido | null>(() => {
    const l = this.limites();
    const desde = this.desde();
    const hasta = this.hasta();
    if (l === null || desde === null || hasta === null) {
      return null;
    }
    const invertidas = desde > hasta;
    return {
      desde,
      hasta,
      invertidas,
      unDia: !invertidas && desde === hasta,
      esTodo: desde <= l.primero && hasta >= l.ultimo,
      enRango: invertidas ? [] : this.visibles().filter((s) => s.dia >= desde && s.dia <= hasta),
    };
  });

  /** La línea fija debajo de la aclaración: qué período se está viendo. */
  protected readonly textoDelPeriodo = computed(() => {
    const p = this.periodo();
    const l = this.limites();
    if (p === null || l === null) {
      return '';
    }
    if (p.invertidas) {
      return '«Desde» es posterior a «Hasta».';
    }
    if (p.esTodo) {
      const total = this.visibles().length;
      return `Todo el caso: ${total} ${total === 1 ? 'sesión' : 'sesiones'}, del ${diaMes(l.primero)} al ${diaMes(l.ultimo)}.`;
    }
    if (p.unDia) {
      return p.enRango.length > 0
        ? `Una sola fecha: la sesión del ${diaMes(p.desde)}.`
        : `No hubo sesión el ${diaMes(p.desde)}.`;
    }
    const n = p.enRango.length;
    return n > 0
      ? `${n} ${n === 1 ? 'sesión' : 'sesiones'} entre el ${diaMes(p.desde)} y el ${diaMes(p.hasta)}; lo de afuera queda atenuado.`
      : `No hubo sesiones entre el ${diaMes(p.desde)} y el ${diaMes(p.hasta)}.`;
  });

  /**
   * Lo que queda fuera del período, atenuado. El borde cae a mitad de camino entre la última sesión
   * de afuera y la primera de adentro, sin alejarse más de `MARGEN_DEL_PERIODO` de esta.
   */
  protected readonly atenuados = computed(() => {
    const p = this.periodo();
    if (p === null || p.invertidas || p.unDia || p.esTodo) {
      return [];
    }
    const X = this.X();
    const v = this.visibles();
    const antes = v.filter((s) => s.dia < p.desde).at(-1);
    const despues = v.find((s) => s.dia > p.hasta);
    const primera = p.enRango[0];
    const ultima = p.enRango.at(-1);
    let a = IZQUIERDA;
    if (antes) {
      a = primera
        ? Math.max((antes.x + primera.x) / 2, primera.x - MARGEN_DEL_PERIODO)
        : (antes.x + X(p.desde)) / 2;
    }
    let b = ANCHO - DERECHA;
    if (despues) {
      b = ultima
        ? Math.min((despues.x + ultima.x) / 2, ultima.x + MARGEN_DEL_PERIODO)
        : (despues.x + X(p.hasta)) / 2;
    }
    const arriba = ARRIBA - 2;
    const alto = this.finDeTratamientos() + 6 - arriba;
    const tramos = [];
    if (a > IZQUIERDA) {
      tramos.push({ clave: 'antes', x: IZQUIERDA, ancho: a - IZQUIERDA, y: arriba, alto });
    }
    if (b < ANCHO - DERECHA) {
      tramos.push({ clave: 'despues', x: b, ancho: ANCHO - DERECHA - b, y: arriba, alto });
    }
    return tramos;
  });

  /**
   * La sesión abierta abajo: la que se tocó o, si se eligió una sola fecha, la de ese día. Si ese
   * día no hubo sesión, las más cercanas para elegir.
   */
  protected readonly detalle = computed(() => {
    const p = this.periodo();
    const v = this.visibles();
    const clave = this.elegida();
    const delDia = p?.unDia ? p.enRango[0] : undefined;
    const sesion = (clave === null ? undefined : v.find((s) => s.clave === clave)) ?? delDia;
    if (sesion) {
      return {
        sesion,
        refiere: sesion.refiere ? `${capitalizar(sesion.refiere)} que la sesión anterior` : null,
        sePuedeCerrar: !p?.unDia,
        cercanas: [] as SesionUbicada[],
      };
    }
    if (p?.unDia) {
      const cercanas = [v.filter((s) => s.dia < p.desde).at(-1), v.find((s) => s.dia > p.desde)];
      return {
        sesion: null,
        refiere: null,
        sePuedeCerrar: false,
        cercanas: cercanas.filter((s): s is SesionUbicada => s !== undefined),
      };
    }
    return null;
  });

  /** Marcas de tratamientos: una por fila y sesión en que se aplicó. */
  protected readonly marcas = computed(() => {
    const inicio = this.inicioDeTratamientos;
    return this.filas().flatMap((fila, i) => {
      const y = inicio + i * FILA + FILA / 2 - 4;
      return this.visibles()
        .filter((s) => s.sesion.practicas.some((id) => fila.ids.has(id)))
        .map((s) => ({
          clave: `${fila.clave}-${s.clave}`,
          fila,
          x: s.x,
          y,
          d: fila.forma === 'otros' ? null : trazoDeForma(fila.forma, s.x, y, 5.5),
          titulo: `${fila.nombreCompleto} · ${s.fecha}`,
        }));
    });
  });

  /** Muestra de cada fila al lado del nombre. */
  protected readonly muestras = computed(() =>
    this.filas().map((fila, i) => {
      const y = this.inicioDeTratamientos + i * FILA + FILA / 2 - 4;
      return {
        fila,
        y,
        d: fila.forma === 'otros' ? null : trazoDeForma(fila.forma, 6, y, 5),
      };
    }),
  );

  /** Puntos de dolor del período, con la lectura del globo. */
  protected readonly puntos = computed<PuntoDeDolor[]>(() =>
    this.visibles()
      .filter((s) => s.sesion.dolor !== null)
      .map((s) => {
        const y = this.Y(s.sesion.dolor!);
        const refiere = s.refiere ? ` · refiere: ${s.refiere} que la sesión anterior` : '';
        return {
          clave: s.clave,
          dia: s.dia,
          x: s.x,
          y,
          izquierda: (s.x / ANCHO) * 100,
          arriba: (y / this.alto()) * 100,
          texto: `${s.fecha} · sesión ${s.sesion.numero} · dolor ${s.sesion.dolor}${refiere}`,
        };
      }),
  );

  /** La línea del dolor, cortada donde hubo un tramo sin sesiones. */
  protected readonly lineas = computed(() =>
    tramosSinHuecos(this.puntos(), this.huecos())
      .filter((t) => t.length > 1)
      .map((t) => trazo(t)),
  );

  /** Tramos sin sesiones dentro del período: rayados en todo el alto. */
  protected readonly tramosVacios = computed(() => {
    const d = this.dominio();
    if (d === null) {
      return [];
    }
    const X = this.X();
    const arriba = ARRIBA;
    const abajo = this.finDeTratamientos();
    return this.huecos()
      .map((h) => {
        const xa = X(Math.max(dia(h.desde), d.desde));
        const xb = X(Math.min(dia(h.hasta), d.hasta));
        return { h, xa, xb };
      })
      .filter(({ xb, xa }) => xb > xa)
      .map(({ h, xa, xb }) => ({
        clave: h.desde,
        x: xa,
        ancho: xb - xa,
        centro: (xa + xb) / 2,
        texto: h.texto,
        rayas: rayado(xa, xb, arriba, abajo),
      }));
  });

  /** Cambios de plan dentro del período, con el rótulo alternando altura. */
  protected readonly eventos = computed(() => {
    const d = this.dominio();
    if (d === null) {
      return [];
    }
    const X = this.X();
    return this.eventosDelPlan()
      .map((e) => ({ e, n: dia(e.fecha) }))
      .filter(({ n }) => n >= d.desde && n <= d.hasta)
      .map(({ e, n }, i) => {
        const x = X(n);
        const alFinal = x > ANCHO - DERECHA - 160;
        return {
          clave: `${e.fecha}-${i}`,
          x,
          yLinea: 8 + (i % 2) * 16,
          yTexto: 18 + (i % 2) * 16,
          xTexto: alFinal ? x - 5 : x + 5,
          ancla: alFinal ? 'end' : 'start',
          texto: e.texto,
        };
      });
  });

  /** Valor al empezar y referencia de −2 puntos (maqueta: `ini`, `umb`). */
  protected readonly referencias = computed(() => {
    const primero = this.presentes().find((p) => p.sesion.dolor !== null)?.sesion.dolor ?? null;
    const alEmpezar = this.alEmpezar() === undefined ? primero : this.alEmpezar()!;
    if (alEmpezar === null) {
      return null;
    }
    const referencia =
      this.referencia() === undefined ? alEmpezar - 2 : (this.referencia() ?? null);
    return {
      alEmpezar,
      yAlEmpezar: this.Y(alEmpezar),
      textoAlEmpezar: `Al empezar: ${numero(alEmpezar)}`,
      referencia: referencia !== null && referencia > 0 ? referencia : null,
      yReferencia: referencia !== null && referencia > 0 ? this.Y(referencia) : 0,
      textoReferencia: `Referencia −2 puntos: ${numero(referencia ?? 0)}`,
    };
  });

  /** Nombre del dibujo: qué muestra, el período y de dónde a dónde fue el dolor. */
  protected readonly resumen = computed(() => {
    const v = this.visibles();
    if (v.length === 0) {
      return 'Dolor y tratamientos en cada sesión: sin sesiones en el período.';
    }
    const conDolor = v.filter((s) => s.sesion.dolor !== null);
    const dolor =
      conDolor.length > 1
        ? `, dolor de ${conDolor[0].sesion.dolor} a ${conDolor[conDolor.length - 1].sesion.dolor}`
        : conDolor.length === 1
          ? `, dolor ${conDolor[0].sesion.dolor}`
          : '';
    return (
      `Dolor y tratamientos en cada sesión, del ${v[0].fecha} al ${v[v.length - 1].fecha}: ` +
      `${v.length} ${v.length === 1 ? 'sesión' : 'sesiones'}${dolor}. ` +
      'Los datos están en la tabla que sigue.'
    );
  });

  /** El globo del punto activo, abierto hacia el lado que tiene lugar. */
  protected readonly globo = computed(() => {
    const i = this.activo();
    const p = i === null ? undefined : this.puntos()[i];
    if (p === undefined) {
      return null;
    }
    const corrimiento = p.izquierda < 25 ? '0%' : p.izquierda > 75 ? '-100%' : '-50%';
    return { ...p, corrimiento };
  });

  /** La parada del teclado: el punto activo o, si no hay, el más reciente. */
  protected readonly enParada = computed(() => this.activo() ?? this.puntos().length - 1);

  /** Valor del campo de fecha (`aaaa-mm-dd`) de un día calendario. */
  protected iso(diaCalendario: number | null): string {
    return diaCalendario === null
      ? ''
      : new Date(diaCalendario * MS_POR_DIA).toISOString().slice(0, 10);
  }

  protected fechaCorta(diaCalendario: number | null): string {
    return diaCalendario === null ? '' : diaMes(diaCalendario);
  }

  protected cambiarDesde(valor: string): void {
    if (valor) {
      this.desde.set(dia(valor));
      this.elegida.set(null);
    }
  }

  protected cambiarHasta(valor: string): void {
    if (valor) {
      this.hasta.set(dia(valor));
      this.elegida.set(null);
    }
  }

  protected verTodoElCaso(): void {
    const l = this.limites();
    this.desde.set(l?.primero ?? null);
    this.hasta.set(l?.ultimo ?? null);
    this.elegida.set(null);
  }

  /**
   * Tocar una fecha abre esa sesión (y la cierra si ya estaba abierta). Con una sola fecha elegida,
   * pasa a ser esa la fecha.
   */
  protected elegirSesion(s: SesionUbicada): void {
    if (this.periodo()?.unDia) {
      this.desde.set(s.dia);
      this.hasta.set(s.dia);
      this.elegida.set(null);
      return;
    }
    this.elegida.set(this.elegida() === s.clave ? null : s.clave);
  }

  protected cerrarDetalle(): void {
    this.elegida.set(null);
  }

  protected mostrar(indice: number): void {
    this.activo.set(indice);
  }

  protected ocultar(): void {
    this.activo.set(null);
  }

  protected teclear(evento: KeyboardEvent, indice: number): void {
    const total = this.puntos().length;
    const destinos: Record<string, number> = {
      ArrowLeft: Math.max(0, indice - 1),
      ArrowRight: Math.min(total - 1, indice + 1),
      Home: 0,
      End: total - 1,
    };
    if (evento.key === 'Escape') {
      this.activo.set(null);
      return;
    }
    if (evento.key in destinos) {
      evento.preventDefault();
      const destino = destinos[evento.key];
      this.activo.set(destino);
      this.botones()[destino]?.nativeElement.focus();
    }
  }
}

function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function recortar(nombre: string): string {
  return nombre.length > NOMBRE_MAXIMO ? `${nombre.slice(0, NOMBRE_MAXIMO - 1)}…` : nombre;
}
