import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { OpcionChip } from '../../../../../shared/components/chips/chips';
import { Segmentado } from '../../../../../shared/components/segmentado/segmentado';
import { EvolucionDeLaPersonaCaso } from '../../../../../api/generated/model/evolucion-de-la-persona-caso';
import {
  ProblemaDelPaciente,
  anio,
  casos,
  diasEntre,
  fechaLarga,
  finDelCaso,
  sesiones,
  tituloDelCaso,
} from '../../modelos/evolucion-vista';

type Periodo = '6' | '12' | 'todo';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Medidas del dibujo, en unidades del `viewBox`. */
const ANCHO = 1100;
const FILA = 38;
const IZQUIERDA = 170;
const DERECHA = 20;
/** Alto de la barra y del segundo renglón de rótulos (cuando dos barras quedan muy cerca). */
const ALTO_BARRA = 22;
const RENGLON = 16;
/** Separación entre una barra y su rótulo, y entre dos rótulos. */
const SEPARACION = 8;
/** Ancho de una letra de 11 px en unidades del dibujo, con margen: estima cuánto mide un rótulo. */
export const ANCHO_LETRA = 6.3;
/** Ancho de una letra del nombre del problema (13 px). */
const ANCHO_LETRA_PROBLEMA = 7.6;
/** Un rótulo más corto que esto no dice nada: va abajo de la barra, en un renglón propio. */
const LETRAS_MINIMAS = 10;
/** Tope del diagnóstico en el rótulo: el texto completo va en el título y en el nombre accesible. */
const LETRAS_DEL_DIAGNOSTICO = 34;

interface Barra {
  readonly casoId: number;
  readonly clave: string;
  readonly x: number;
  readonly ancho: number;
  readonly y: number;
  readonly abierto: boolean;
  /** Rótulo corto, recortado con «…» si no entra. */
  readonly rotulo: string;
  readonly rotuloX: number;
  readonly rotuloY: number;
  readonly rotuloAlFinal: boolean;
  /** El caso con el diagnóstico completo, para el globo. */
  readonly titulo: string;
  /** Sesiones y estado, para el globo: «11 sesiones». */
  readonly detalle: string;
  readonly descripcion: string;
  /** El período con fechas exactas, para el globo: «Del 20/07/2026 al 20/08/2026 · 31 días». */
  readonly periodo: string;
  /** Índice de la fila: la primera abre el globo hacia abajo, que arriba no hay lugar. */
  readonly fila: number;
}

interface Fila {
  readonly clave: string;
  readonly nombre: string;
  /** El nombre del problema recortado al ancho de la columna. */
  readonly nombreCorto: string;
  readonly y: number;
  readonly alto: number;
  readonly barras: readonly Barra[];
}

/** Una barra a rotular: dónde empieza y termina, y el texto que querría llevar. */
export interface BarraARotular {
  readonly x: number;
  readonly fin: number;
  readonly texto: string;
}

/** Dónde va el rótulo de una barra: renglón 0 al lado de la barra, 1 debajo de ella. */
export interface RotuloUbicado {
  readonly texto: string;
  readonly x: number;
  readonly alFinal: boolean;
  readonly renglon: 0 | 1;
}

/** Recorta un texto a `letras` con «…» al final. */
export function recortar(texto: string, letras: number): string {
  if (texto.length <= letras) {
    return texto;
  }
  return `${texto.slice(0, Math.max(1, letras - 1)).trimEnd()}…`;
}

/**
 * Ubica los rótulos de las barras de una fila sin que se pisen entre sí, con las barras ni con la
 * columna de los problemas: primero a la derecha de la barra; si no entra, a la izquierda; si
 * ninguno de los dos lados alcanza, en el lado más ancho recortado con «…». Si ni así queda un
 * rótulo legible, va debajo de la barra, en un segundo renglón.
 *
 * <p>Pura: los anchos se estiman con {@link ANCHO_LETRA} por letra.
 */
export function ubicarRotulos(
  barras: readonly BarraARotular[],
  desde: number,
  hasta: number,
): RotuloUbicado[] {
  const medir = (texto: string) => texto.length * ANCHO_LETRA;
  const letrasEn = (ancho: number) => Math.floor(ancho / ANCHO_LETRA);
  const orden = barras.map((b, i) => ({ ...b, i })).sort((a, b) => a.x - b.x);
  const ubicados: RotuloUbicado[] = new Array(barras.length);
  // Lo ocupado del renglón 0 (barras y rótulos ya puestos) y del renglón 1.
  let ocupado = desde;
  let ocupadoAbajo = desde;
  orden.forEach((barra, k) => {
    const siguiente = orden[k + 1]?.x ?? hasta + SEPARACION;
    const derecha = siguiente - SEPARACION - (barra.fin + SEPARACION);
    const izquierda = barra.x - SEPARACION - Math.max(ocupado, desde);
    const ancho = medir(barra.texto);
    let ubicado: RotuloUbicado | null = null;
    if (ancho <= derecha) {
      ubicado = { texto: barra.texto, x: barra.fin + SEPARACION, alFinal: false, renglon: 0 };
    } else if (ancho <= izquierda) {
      ubicado = { texto: barra.texto, x: barra.x - SEPARACION, alFinal: true, renglon: 0 };
    } else if (Math.max(derecha, izquierda) >= LETRAS_MINIMAS * ANCHO_LETRA) {
      const aLaDerecha = derecha >= izquierda;
      const texto = recortar(barra.texto, letrasEn(aLaDerecha ? derecha : izquierda));
      ubicado = aLaDerecha
        ? { texto, x: barra.fin + SEPARACION, alFinal: false, renglon: 0 }
        : { texto, x: barra.x - SEPARACION, alFinal: true, renglon: 0 };
    }
    if (ubicado) {
      ocupado = ubicado.alFinal
        ? barra.fin + SEPARACION
        : ubicado.x + medir(ubicado.texto) + SEPARACION;
    } else {
      // Abajo de la barra, empezando donde empieza ella (o donde terminó el rótulo anterior).
      const x = Math.max(barra.x, ocupadoAbajo);
      const texto = recortar(barra.texto, letrasEn(hasta - x));
      ubicado = { texto, x, alFinal: false, renglon: 1 };
      ocupadoAbajo = x + medir(texto) + SEPARACION;
      ocupado = barra.fin + SEPARACION;
    }
    ubicados[barra.i] = ubicado;
  });
  return ubicados;
}

/**
 * «Historial completo» (maqueta 10/12/2026, punto 8): todos los casos de la persona en una línea de
 * tiempo, una fila por problema, y una tabla resumen. Un clic —o Enter— en un caso abre ese
 * problema.
 *
 * <p>El dibujo es propio (sin librerías, DESIGN.md). Cada barra es un botón con su nombre completo
 * para el lector de pantalla; los rótulos del dibujo se ocultan porque repiten ese nombre. Los
 * rótulos son cortos («Caso 3 · diagnóstico…») y no se pisan ({@link ubicarRotulos}); el texto
 * completo queda en el `title`. A 375 px el dibujo no se achica: se cambia por una lista.
 */
@Component({
  selector: 'app-historial-completo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Segmentado],
  templateUrl: './historial-completo.html',
  styleUrl: './historial-completo.css',
})
export class HistorialCompleto {
  readonly casos = input.required<readonly EvolucionDeLaPersonaCaso[]>();
  readonly problemas = input.required<readonly ProblemaDelPaciente[]>();
  /** Hoy, `YYYY-MM-DD`: el fin de los casos abiertos y del período. */
  readonly hoy = input.required<string>();
  /** La clave del problema del caso que se tocó. */
  readonly abrir = output<string>();

  protected readonly ANCHO = ANCHO;
  protected readonly IZQUIERDA = IZQUIERDA;
  protected readonly fechaLarga = fechaLarga;
  protected readonly sesiones = sesiones;
  protected readonly titulo = tituloDelCaso;

  protected readonly periodo = signal<Periodo>('todo');

  /** La barra bajo el puntero o con el foco: abre el globo con el período exacto. */
  protected readonly enfocada = signal<Barra | null>(null);

  /** El globo de la barra enfocada, en % del dibujo y abierto hacia el lado que tiene lugar. */
  protected readonly globo = computed(() => {
    const barra = this.enfocada();
    if (!barra) {
      return null;
    }
    const centro = ((barra.x + barra.ancho / 2) / ANCHO) * 100;
    const abajo = barra.fila === 0;
    const corrimiento = centro < 25 ? '-15%' : centro > 75 ? '-85%' : '-50%';
    return {
      periodo: barra.periodo,
      titulo: barra.titulo,
      detalle: barra.detalle,
      izquierda: centro,
      arriba: ((abajo ? barra.y + ALTO_BARRA : barra.y) / this.alto()) * 100,
      transformacion: `translate(${corrimiento}, ${abajo ? '0.5rem' : 'calc(-100% - 0.5rem)'})`,
    };
  });
  protected readonly opcionesDePeriodo: readonly OpcionChip[] = [
    { valor: '6', etiqueta: '6 meses' },
    { valor: '12', etiqueta: '1 año' },
    { valor: 'todo', etiqueta: 'Todo' },
  ];

  /** Primer día del período, `YYYY-MM-DD`. */
  private readonly desde = computed(() => {
    const periodo = this.periodo();
    if (periodo === 'todo') {
      const primero = [...this.casos()].map((c) => c.abiertoEn ?? this.hoy()).sort()[0];
      return `${anio(primero ?? this.hoy())}-01-01`;
    }
    return restarMeses(this.hoy(), Number(periodo));
  });

  /** Último día del dibujo: un mes de aire después de hoy. */
  private readonly hasta = computed(() => sumarDias(this.hoy(), 30));

  /** Los casos que tocan el período, en el orden de la historia. */
  protected readonly enElPeriodo = computed(() =>
    this.casos().filter((c) => finDelCaso(c, this.hoy()) >= this.desde()),
  );

  protected readonly resumen = computed(() => {
    const todos = this.casos();
    const anios = todos
      .map((c) => anio(c.abiertoEn))
      .filter(Boolean)
      .sort();
    const total = todos.reduce((suma, c) => suma + (c.sesiones ?? 0), 0);
    const abiertos = todos.filter((c) => c.estado === 'ACTIVO').length;
    const entre =
      anios.length === 0
        ? ''
        : anios[0] === anios.at(-1)
          ? ` en ${anios[0]}`
          : ` entre ${anios[0]} y ${anios.at(-1)}`;
    return (
      `${casos(todos.length)}${entre} · ${sesiones(total)} · ` +
      `${abiertos} ${abiertos === 1 ? 'caso abierto' : 'casos abiertos'}. ` +
      'Un clic en un caso abre ese problema.'
    );
  });

  private x(fecha: string): number {
    const total = diasEntre(this.desde(), this.hasta()) || 1;
    const dia = Math.max(0, Math.min(total, diasEntre(this.desde(), fecha)));
    return IZQUIERDA + (dia / total) * (ANCHO - IZQUIERDA - DERECHA);
  }

  protected readonly filas = computed((): Fila[] => {
    let y = 6;
    return this.problemas().map((problema, indiceDeFila) => {
      const casosDelPeriodo = problema.casos.filter(
        (c) => finDelCaso(c, this.hoy()) >= this.desde(),
      );
      const medidas = casosDelPeriodo.map((caso) => {
        const x = this.x(caso.abiertoEn ?? this.hoy());
        return { caso, x, fin: Math.max(this.x(finDelCaso(caso, this.hoy())), x + 6) };
      });
      const rotulos = ubicarRotulos(
        medidas.map((m) => ({ x: m.x, fin: m.fin, texto: rotuloCorto(m.caso) })),
        IZQUIERDA + 4,
        ANCHO - DERECHA,
      );
      const arriba = y;
      const conSegundoRenglon = rotulos.some((r) => r.renglon === 1);
      const alto = FILA + (conSegundoRenglon ? RENGLON : 0);
      y += alto;
      const barras = medidas.map(({ caso, x, fin }, i): Barra => {
        const rotulo = rotulos[i];
        const abierto = caso.estado === 'ACTIVO';
        return {
          casoId: caso.casoId ?? 0,
          clave: problema.clave,
          x,
          ancho: fin - x,
          y: arriba + 4,
          abierto,
          rotulo: rotulo.texto,
          rotuloX: rotulo.x,
          rotuloY: arriba + 4 + (rotulo.renglon === 0 ? 15 : ALTO_BARRA + 12),
          rotuloAlFinal: rotulo.alFinal,
          titulo: tituloDelCaso(caso),
          detalle: sesiones(caso.sesiones),
          periodo: periodoDelCaso(caso, this.hoy()),
          fila: indiceDeFila,
          descripcion: `${tituloDelCaso(caso)}, ${problema.nombre}, ${
            caso.cerradoEn
              ? `del ${fechaLarga(caso.abiertoEn)} al ${fechaLarga(caso.cerradoEn)}`
              : `abierto el ${fechaLarga(caso.abiertoEn)}`
          }, ${sesiones(caso.sesiones)}. Abrir este problema`,
        };
      });
      return {
        clave: problema.clave,
        nombre: problema.nombre,
        nombreCorto: recortar(
          problema.nombre,
          Math.floor((IZQUIERDA - SEPARACION) / ANCHO_LETRA_PROBLEMA),
        ),
        y: arriba,
        alto,
        barras,
      };
    });
  });

  protected readonly alto = computed(() => {
    const ultima = this.filas().at(-1);
    return (ultima ? ultima.y + ultima.alto : 6) + 24;
  });

  /** A 375 px la línea de tiempo se vuelve esta lista: año, problema, sesiones y estado. */
  protected readonly lista = computed(() =>
    this.enElPeriodo().map((caso) => ({
      casoId: caso.casoId ?? 0,
      clave: this.claveDe(caso),
      anio: anio(caso.abiertoEn) || '—',
      problema: this.problemaDe(caso),
      titulo: tituloDelCaso(caso),
      detalle: `${sesiones(caso.sesiones)} · ${caso.estado === 'ACTIVO' ? 'en tratamiento' : 'cerrado'}`,
    })),
  );

  /** Años con «Todo»; meses con 6 meses o 1 año. */
  protected readonly marcas = computed(() => {
    const desde = this.desde();
    const hasta = this.hasta();
    const marcas: { x: number; texto: string }[] = [];
    if (this.periodo() === 'todo') {
      for (let a = Number(anio(desde)); a <= Number(anio(hasta)); a++) {
        const fecha = `${a}-01-01`;
        if (fecha >= desde && fecha <= hasta) {
          marcas.push({ x: this.x(fecha), texto: String(a) });
        }
      }
      return marcas;
    }
    let fecha = primerDiaDelMesSiguiente(desde);
    while (fecha <= hasta) {
      marcas.push({ x: this.x(fecha), texto: MESES[Number(fecha.slice(5, 7)) - 1] });
      fecha = primerDiaDelMesSiguiente(fecha);
    }
    return marcas;
  });

  protected elegirPeriodo(valor: string | null): void {
    if (valor === '6' || valor === '12' || valor === 'todo') {
      this.periodo.set(valor);
    }
  }

  protected claveDe(caso: EvolucionDeLaPersonaCaso): string {
    return this.problemas().find((p) => p.casos.some((c) => c.casoId === caso.casoId))?.clave ?? '';
  }

  protected problemaDe(caso: EvolucionDeLaPersonaCaso): string {
    return this.problemas().find((p) => p.clave === this.claveDe(caso))?.nombre ?? '—';
  }

  protected dolor(caso: EvolucionDeLaPersonaCaso): string {
    const inicial = caso.dolorInicial;
    const final = caso.dolorFinal;
    if (inicial === null || inicial === undefined) {
      return '—';
    }
    return final === null || final === undefined ? String(inicial) : `${inicial} → ${final}`;
  }

  protected alTeclear(evento: KeyboardEvent, clave: string): void {
    if (evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      this.abrir.emit(clave);
    }
  }
}

/** «Caso 3 · Rigidez de codo postinmovilización…»: el número y el diagnóstico, corto. */
function rotuloCorto(caso: EvolucionDeLaPersonaCaso): string {
  const diagnostico = (caso.diagnostico ?? '').trim();
  const numero = `Caso ${caso.numeroCaso ?? ''}`.trim();
  return diagnostico ? `${numero} · ${recortar(diagnostico, LETRAS_DEL_DIAGNOSTICO)}` : numero;
}

function aFecha(y: number, m: number, d: number): string {
  const t = new Date(Date.UTC(y, m - 1, d));
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}-${dos(t.getUTCMonth() + 1)}-${dos(t.getUTCDate())}`;
}

function partes(fecha: string): [number, number, number] {
  return [Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)), Number(fecha.slice(8, 10))];
}

function restarMeses(fecha: string, meses: number): string {
  const [y, m, d] = partes(fecha);
  return aFecha(y, m - meses, d);
}

function sumarDias(fecha: string, dias: number): string {
  const [y, m, d] = partes(fecha);
  return aFecha(y, m, d + dias);
}

function primerDiaDelMesSiguiente(fecha: string): string {
  const [y, m] = partes(fecha);
  return aFecha(y, m + 1, 1);
}

/**
 * El período del caso con fechas exactas, para el globo de la línea de tiempo:
 * «Del 20/07/2026 al 20/08/2026 · 31 días» o «Desde el 26/10/2026 · sigue abierto · 44 días».
 */
export function periodoDelCaso(caso: EvolucionDeLaPersonaCaso, hoy: string): string {
  const dias = diasEntre(caso.abiertoEn ?? hoy, finDelCaso(caso, hoy));
  const duracion = `${dias} ${dias === 1 ? 'día' : 'días'}`;
  return caso.cerradoEn
    ? `Del ${fechaLarga(caso.abiertoEn)} al ${fechaLarga(caso.cerradoEn)} · ${duracion}`
    : `Desde el ${fechaLarga(caso.abiertoEn)} · sigue abierto · ${duracion}`;
}
