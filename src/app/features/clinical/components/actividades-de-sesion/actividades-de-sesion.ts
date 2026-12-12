import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Observable, Subscription, forkJoin, map, of } from 'rxjs';

import { ActividadDeLaSesionResponse } from '../../../../api/generated/model/actividad-de-la-sesion-response';
import { ActividadDelCasoResponse } from '../../../../api/generated/model/actividad-del-caso-response';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Escala } from '../../../../shared/components/escala/escala';
import { MetasYActividadesApi } from '../../casos/metas-y-actividades-api';
import { ErrorAtencion, traducirErrorAtencion } from '../../models/atencion-errors';
import { ClinicalApi } from '../../services/clinical-api';

/** Causas que no son de este bloque sino de la atencion entera: las resuelve la pantalla. */
const CAUSAS_DE_LA_ATENCION = new Set(['version-vieja', 'sesion-cerrada', 'sesion-ajena']);

/** Motivo del acceso al caso desde la atencion: la lectura de un caso es contenido clinico. */
const JUSTIFICACION = 'Atención en curso: actividades del paciente';

/** Una actividad del caso y cuanto puede hacerla el paciente hoy. */
export interface FilaDeActividad {
  readonly actividadId: number;
  readonly nombre: string;
  readonly orden: number;
  readonly valor: number | null;
}

/**
 * «Actividades del paciente» en el formulario de la sesion (0.239.0, D4).
 *
 * <p>Una escala de 0 (no puede) a 10 (como antes) por cada actividad del caso. Cada toque guarda
 * la lista completa (el PUT es un reemplazo): tocar el valor elegido lo borra. Solo en BORRADOR;
 * en una sesion cerrada se lee, y corregirla es una enmienda, como las mediciones.
 *
 * <p>Sin caso, o con un caso sin actividades, no hay nada que medir: el bloque lo dice en una
 * linea y lleva al caso para cargarlas.
 */
@Component({
  selector: 'app-actividades-de-sesion',
  imports: [Alerta, Ayuda, Escala, RouterLink],
  templateUrl: './actividades-de-sesion.html',
  styleUrls: ['../../atencion.css', './actividades-de-sesion.css'],
})
export class ActividadesDeSesion {
  private readonly api = inject(ClinicalApi);
  private readonly casos = inject(MetasYActividadesApi);

  readonly consultorioId = input.required<number>();
  readonly sesionId = input.required<number>();
  readonly casoId = input<number | undefined>(undefined);
  /** `false` en una sesion cerrada: se lee y no se escribe. Corregirla es una enmienda. */
  readonly editable = input(true);
  /** Adonde cargar las actividades si el caso no tiene: `null` si no se sabe. */
  readonly rutaDelCaso = input<string | null>(null);

  /** Errores de la atencion entera (version, propiedad, cierre): los resuelve la pantalla. */
  readonly problema = output<unknown>();

  protected readonly filas = signal<readonly FilaDeActividad[]>([]);
  protected readonly cargando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly guardado = signal(false);
  protected readonly error = signal<ErrorAtencion | null>(null);
  protected readonly origenDelError = signal<'leer' | 'guardar'>('leer');

  /** Cerrada y sin valores, o sin caso: el bloque no se muestra. */
  protected readonly visible = computed(() =>
    this.editable() ? this.casoId() !== undefined : this.filas().length > 0,
  );
  protected readonly conValor = computed(() => this.filas().filter((f) => f.valor !== null).length);

  private pedido: Subscription | null = null;
  private enviando = false;
  private reenviar = false;

  constructor() {
    effect(() => {
      this.consultorioId();
      this.sesionId();
      this.casoId();
      this.editable();
      untracked(() => this.cargar());
    });
  }

  protected cargar(): void {
    this.pedido?.unsubscribe();
    this.error.set(null);
    this.origenDelError.set('leer');
    const casoId = this.casoId();
    if (this.editable() && casoId === undefined) {
      this.filas.set([]);
      return;
    }
    this.cargando.set(true);
    const valores$ = this.api.actividadesDe(this.consultorioId(), this.sesionId());
    const delCaso$: Observable<readonly ActividadDelCasoResponse[]> =
      this.editable() && casoId !== undefined
        ? this.casos.listarActividades(this.consultorioId(), casoId, JUSTIFICACION)
        : of([]);
    this.pedido = forkJoin({ delCaso: delCaso$, valores: valores$ })
      .pipe(map(({ delCaso, valores }) => combinar(delCaso, valores)))
      .subscribe({
        next: (filas) => {
          this.cargando.set(false);
          this.filas.set(filas);
        },
        error: (error: unknown) => {
          this.cargando.set(false);
          this.filas.set([]);
          this.error.set(traducirErrorAtencion(error));
        },
      });
  }

  protected cambiar(actividadId: number, valor: number | null): void {
    this.filas.update((lista) =>
      lista.map((f) => (f.actividadId === actividadId ? { ...f, valor } : f)),
    );
    this.enviar();
  }

  /**
   * Manda la lista completa. Si hay un pedido en vuelo, espera a que vuelva y manda la ultima: dos
   * PUT cruzados podrian llegar al reves y dejar guardado el valor viejo.
   */
  private enviar(): void {
    if (this.enviando) {
      this.reenviar = true;
      return;
    }
    this.enviando = true;
    this.guardando.set(true);
    this.guardado.set(false);
    this.error.set(null);
    const valores = this.filas()
      .filter((f) => f.valor !== null)
      .map((f) => ({ actividadId: f.actividadId, valor: f.valor as number }));
    this.api.registrarActividades(this.consultorioId(), this.sesionId(), valores).subscribe({
      next: () => {
        this.enviando = false;
        if (this.reenviar) {
          this.reenviar = false;
          this.enviar();
          return;
        }
        this.guardando.set(false);
        this.guardado.set(true);
      },
      error: (error: unknown) => {
        this.enviando = false;
        this.reenviar = false;
        this.guardando.set(false);
        const traducido = traducirErrorAtencion(error);
        if (CAUSAS_DE_LA_ATENCION.has(traducido.causa)) {
          this.problema.emit(error);
          return;
        }
        this.origenDelError.set('guardar');
        this.error.set(traducido);
      },
    });
  }
}

/**
 * Las actividades vivas del caso con su valor en la sesion. Una actividad que se saco del caso
 * pero ya tenia valor en esta sesion se sigue mostrando: el backend la acepta y borrarla en
 * silencio perderia un dato registrado.
 */
export function combinar(
  delCaso: readonly ActividadDelCasoResponse[],
  valores: readonly ActividadDeLaSesionResponse[],
): readonly FilaDeActividad[] {
  const porId = new Map(valores.map((v) => [v.actividadId, v]));
  const filas: FilaDeActividad[] = delCaso
    .filter((a) => a.id !== undefined)
    .map((a) => ({
      actividadId: a.id as number,
      nombre: a.nombre ?? 'Actividad',
      orden: a.orden ?? 0,
      valor: porId.get(a.id)?.valor ?? null,
    }));
  const vivas = new Set(filas.map((f) => f.actividadId));
  for (const v of valores) {
    if (v.actividadId !== undefined && !vivas.has(v.actividadId)) {
      filas.push({
        actividadId: v.actividadId,
        nombre: v.nombre ?? 'Actividad',
        orden: v.orden ?? 0,
        valor: v.valor ?? null,
      });
    }
  }
  return filas.sort((a, b) => a.orden - b.orden);
}
