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

interface Barra {
  readonly casoId: number;
  readonly clave: string;
  readonly x: number;
  readonly ancho: number;
  readonly y: number;
  readonly abierto: boolean;
  readonly rotulo: string;
  readonly rotuloX: number;
  readonly rotuloAlFinal: boolean;
  readonly descripcion: string;
}

interface Fila {
  readonly clave: string;
  readonly nombre: string;
  readonly y: number;
  readonly barras: readonly Barra[];
}

/**
 * «Historial completo» (maqueta 10/12/2026, punto 8): todos los casos de la persona en una línea de
 * tiempo, una fila por problema, y una tabla resumen. Un clic —o Enter— en un caso abre ese
 * problema.
 *
 * <p>El dibujo es propio (sin librerías, DESIGN.md). Cada barra es un botón con su nombre completo
 * para el lector de pantalla; los rótulos del dibujo se ocultan porque repiten ese nombre.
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

  protected readonly alto = computed(() => this.problemas().length * FILA + 30);

  protected readonly filas = computed((): Fila[] =>
    this.problemas().map((problema, i) => {
      const y = i * FILA + 6;
      const barras = problema.casos
        .filter((c) => finDelCaso(c, this.hoy()) >= this.desde())
        .map((caso): Barra => {
          const x = this.x(caso.abiertoEn ?? this.hoy());
          const fin = Math.max(this.x(finDelCaso(caso, this.hoy())), x + 6);
          const abierto = caso.estado === 'ACTIVO';
          const rotulo = `${caso.diagnostico ?? `Caso ${caso.numeroCaso}`} · ${sesiones(caso.sesiones)}${abierto ? ' · abierto' : ''}`;
          const alFinal = fin > ANCHO - 260;
          return {
            casoId: caso.casoId ?? 0,
            clave: problema.clave,
            x,
            ancho: fin - x,
            y: y + 4,
            abierto,
            rotulo,
            rotuloX: alFinal ? x - 8 : fin + 8,
            rotuloAlFinal: alFinal,
            descripcion: `${tituloDelCaso(caso)}, ${problema.nombre}, ${
              caso.cerradoEn
                ? `del ${fechaLarga(caso.abiertoEn)} al ${fechaLarga(caso.cerradoEn)}`
                : `abierto el ${fechaLarga(caso.abiertoEn)}`
            }, ${sesiones(caso.sesiones)}. Abrir este problema`,
          };
        });
      return { clave: problema.clave, nombre: problema.nombre, y, barras };
    }),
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
