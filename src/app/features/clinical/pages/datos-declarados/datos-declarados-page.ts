import { HttpResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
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
import { RouterLink } from '@angular/router';
import { Observable, Subscription, firstValueFrom } from 'rxjs';

import { PersonasService } from '../../../../api/generated/api/personas.service';
import { AdjuntoClinicoResponseCategoriaEnum } from '../../../../api/generated/model/adjunto-clinico-response';
import { AntecedenteResponseTipoEnum } from '../../../../api/generated/model/antecedente-response';
import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Icono } from '../../../../shared/components/icono/icono';
import { tamanoEnPalabras } from '../../../../shared/utils/archivos';
import { ImagenNoLegible, prepararArchivoParaSubir } from '../../../../shared/utils/imagenes';
import {
  CambioDictado,
  DictadoDeFicha,
  DictadoEntendido,
  ResolucionDeDuda,
  ResultadoDeDictado,
} from '../../components/dictado-de-ficha/dictado-de-ficha';
import {
  CondicionSuelta,
  ENFERMEDADES_DE_INGRESO,
  FichaDeIngreso,
  TildeDeEnfermedad,
  TildeSuelto,
  normalizar,
  partesDelDictado,
  partirDetalle,
} from '../../components/ficha-de-ingreso/ficha-de-ingreso';
import { AntecedenteDictado, FichaDictada } from '../../models/dictado-de-ficha';
import { DudaDeDictado } from '../../models/union-de-dictados';
import {
  CampoBorrable,
  DatoBorrable,
  FilaDeBorrado,
  OrdenDeBorrado,
  claveDeFila,
  interpretarOrdenDeBorrado,
} from '../../models/orden-de-borrado';
import { CATEGORIAS_DE_ADJUNTO, TIPOS_DE_ANTECEDENTE } from '../../models/etiquetas-de-historia';
import { traducirErrorHistoria } from '../../models/historia-errors';
import { VisorDeAdjunto } from '../historia-clinica/components/visor-de-adjunto';
import { OpcionChip } from '../../../../shared/components/chips/chips';
import { NumeroConPasos } from '../../../../shared/components/numero-con-pasos/numero-con-pasos';
import { OPCIONES_DE_ZONA } from '../../models/zonas-del-cuerpo';
import {
  AdjuntoDeclarado,
  AntecedenteDeclarado,
  DatosDeclaradosApi,
  DatosDeclaradosResponse,
  DetalleDeAntecedente,
  FichaDeIngresoRequest,
  FichaDeIngresoResponse,
  OcupacionResponse,
  TipoDatoDeclarado,
} from './datos-declarados.api';

/** Motivo fijo de la baja cuando se destilda una enfermedad que nadie reviso. */
export const MOTIVO_DESTILDADO = 'Destildado en la ficha de ingreso';

/** Motivo fijo de la baja cuando se quita algo con "Quitar". */
export const MOTIVO_QUITADO = 'Quitado en los datos declarados';

/** Motivo fijo de la baja de lo que cargo un dictado que se deshizo. */
export const MOTIVO_DICTADO_DESHECHO = 'Deshecho el dictado de la ficha';

/** Motivo fijo de la baja de lo que se quito con una orden dictada ("borrá…"). */
export const MOTIVO_BORRADO_POR_VOZ = 'Quitado por dictado en los datos declarados';

/** Motivo fijo de la baja de una condicion que el dictado nego ("no es hipertenso"). */
export const MOTIVO_NEGADO_EN_DICTADO = 'Negado en el dictado de la ficha';

/** Motivo fijo de la observacion anterior cuando se escribe una nueva. */
export const MOTIVO_OBSERVACION_REEMPLAZADA = 'Reemplazada por una observación nueva';

/** Tipos que se cargan en la lista de antecedentes: Medico va en Condiciones y Otro en Observaciones. */
const TIPOS_DE_LA_LISTA: readonly AntecedenteResponseTipoEnum[] = [
  AntecedenteResponseTipoEnum.ALERGIA,
  AntecedenteResponseTipoEnum.QUIRURGICO,
  AntecedenteResponseTipoEnum.MEDICACION,
  AntecedenteResponseTipoEnum.FAMILIAR,
  AntecedenteResponseTipoEnum.HABITO,
];

const EJEMPLOS_DE_TIPO: Readonly<Partial<Record<AntecedenteResponseTipoEnum, string>>> = {
  ALERGIA: 'Ej.: alérgico a la penicilina',
  QUIRURGICO: 'Ej.: artroscopía de rodilla derecha',
  MEDICACION: 'Ej.: enalapril 10 mg/día',
  FAMILIAR: 'Ej.: madre con artritis',
  HABITO: 'Ej.: fuma 10 cigarrillos por día',
};

/** Texto sugerido del motivo de acceso (diseño §7): se puede cambiar antes de seguir. */
export const MOTIVO_SUGERIDO = 'Carga de datos que declara el paciente';

/** Categorias que se pueden declarar (DP-47). Consentimiento y evolucion escaneada son del profesional. */
const CATEGORIAS_DECLARABLES: readonly AdjuntoClinicoResponseCategoriaEnum[] = [
  AdjuntoClinicoResponseCategoriaEnum.ESTUDIO,
  AdjuntoClinicoResponseCategoriaEnum.INFORME,
  AdjuntoClinicoResponseCategoriaEnum.IMAGEN,
  AdjuntoClinicoResponseCategoriaEnum.OTRO,
];

/**
 * Lo necesario para deshacer un dictado de la ficha: lo que creo y como estaba todo antes. Vive en
 * la pantalla: recargar la pagina o cambiar de paciente lo olvida.
 */
interface PasoDeDictado {
  /** Antecedentes (condiciones incluidas) que dio de alta el dictado. */
  readonly creados: readonly number[];
  /** Antecedentes que quito una orden dictada: deshacer los vuelve a declarar. */
  readonly quitados: readonly AntecedenteDeclarado[];
  /** La ficha antes del dictado (`null` si no habia). */
  readonly fichaAntes: FichaDeIngresoResponse | null;
  /** Los campos de la ficha que cambio y como los dejo; `null` si no la toco. */
  readonly ficha: CambioDeFicha | null;
  /** La observacion antes y la que dejo el dictado; `null` si no la toco. */
  readonly observacion: { readonly antes: string; readonly despues: string } | null;
  /** Lo que cambio, en el orden en que se dicto: la barra lo muestra y la ficha lo resalta. */
  readonly cambios: readonly CambioDictado[];
}

/** Los campos de la ficha que un dictado puede cambiar. */
type CampoDeFicha = 'ocupacion' | 'pesoKg' | 'alturaCm' | 'actividad' | 'detalle';

/** Que campos cambio un dictado y con que valor los dejo (`undefined`: los vacio). */
export interface CambioDeFicha {
  readonly campos: readonly CampoDeFicha[];
  readonly despues: Partial<Pick<FichaDictada, CampoDeFicha>>;
}

type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'sin-perfil' }
  | { readonly tipo: 'lista'; readonly datos: DatosDeclaradosResponse }
  | { readonly tipo: 'error'; readonly mensaje: string };

/**
 * Los datos que declara el paciente (DP-47, diseño §8.1).
 *
 * <p>La usa el mostrador, que no lee la historia: solo ve lo DECLARADO, lo carga, lo abre y da de
 * baja lo que nadie reviso todavia. Lo que cargo un profesional nunca llega a esta pantalla.
 */
@Component({
  selector: 'app-datos-declarados-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NumeroConPasos,
    Alerta,
    Ayuda,
    CabeceraDeFicha,
    DictadoDeFicha,
    EstadoVacio,
    FichaDeIngreso,
    Icono,
    RouterLink,
    VisorDeAdjunto,
  ],
  templateUrl: './datos-declarados-page.html',
  styleUrls: ['./datos-declarados-page.css', './dictado-recien.css'],
})
export class DatosDeclaradosPage {
  private readonly api = inject(DatosDeclaradosApi);
  private readonly host = inject(ElementRef);
  private readonly injector = inject(Injector);
  private readonly personas = inject(PersonasService);
  private readonly avisos = inject(AvisosStore);

  /** De la ruta (`withComponentInputBinding`). */
  readonly personaId = input.required<string>();

  protected readonly id = computed(() => Number(this.personaId()));

  protected readonly persona = signal<PersonaResponse | null>(null);
  protected readonly estado = signal<Estado>({ tipo: 'cargando' });

  /**
   * El motivo de acceso de esta visita. Arranca con el sugerido para no frenar la carga con una
   * pantalla previa; no se muestra y viaja con cada pedido (DP-03).
   */
  protected readonly justificacion = signal<string | null>(MOTIVO_SUGERIDO);

  protected readonly tipoNuevo = signal<AntecedenteResponseTipoEnum>(
    AntecedenteResponseTipoEnum.ALERGIA,
  );
  protected readonly descripcionNueva = signal('');

  protected readonly opcionesDeTipo: readonly OpcionChip[] = TIPOS_DE_LA_LISTA.map((valor) => ({
    valor,
    etiqueta: TIPOS_DE_ANTECEDENTE[valor],
  }));
  protected readonly ejemploDeTipo = computed(
    () => EJEMPLOS_DE_TIPO[this.tipoNuevo()] ?? 'Lo que declara el paciente',
  );
  protected readonly opcionesDeZona = OPCIONES_DE_ZONA;
  protected readonly anioNumero = computed(() => {
    const anio = Number(this.anioNuevo());
    return this.anioNuevo() === '' || !Number.isFinite(anio) ? null : anio;
  });

  protected elegirTipo(valor: string): void {
    this.tipoNuevo.set(valor as AntecedenteResponseTipoEnum);
  }
  protected readonly intentoAntecedente = signal(false);
  protected readonly guardandoAntecedente = signal(false);
  protected readonly errorAntecedente = signal<string | null>(null);
  /** El año escrito no es un año válido: no se guarda hasta corregirlo. */
  protected readonly anioInvalido = signal(false);

  protected readonly categoriasDeclarables = CATEGORIAS_DECLARABLES;
  protected readonly categoriaNueva = signal<AdjuntoClinicoResponseCategoriaEnum>(
    AdjuntoClinicoResponseCategoriaEnum.ESTUDIO,
  );
  protected readonly subiendo = signal(0);
  protected readonly errorSubida = signal<string | null>(null);
  protected readonly arrastrando = signal(false);
  protected readonly adjuntoAbierto = signal<number | null>(null);

  /** Ficha de ingreso: catalogo de ocupaciones (se carga una vez) y guardado en curso. */
  protected readonly ocupaciones = signal<readonly OcupacionResponse[]>([]);
  protected readonly guardandoFicha = signal(false);
  private readonly fichaDeIngreso = viewChild(FichaDeIngreso);

  /** Detalle de una cirugia, en la misma linea del alta cuando el tipo es Quirurgico. */
  protected readonly zonaNueva = signal('');
  protected readonly anioNuevo = signal('');
  protected readonly lugarNuevo = signal('');
  protected readonly anioMaximo = new Date().getFullYear();

  protected readonly guardandoObservaciones = signal(false);

  /** Los dictados de esta visita que se pueden deshacer, el mas nuevo al final. */
  private readonly dictados = signal<readonly PasoDeDictado[]>([]);
  private readonly cargandoDictado = signal(false);
  private readonly deshaciendo = signal(false);
  protected readonly dictadosDeshacibles = computed(() => this.dictados().length);
  /** La barra muestra lo que dejo el ultimo dictado hasta que se toca "Listo" o se deshace. */
  private readonly resultadoAbierto = signal(false);
  private vecesDictado = 0;
  private readonly vezDelResultado = signal(0);
  /**
   * Lo que el modelo y las reglas no dijeron igual en el último dictado: no está en la ficha hasta
   * que la persona lo resuelve en la barra. Se descarta con «Listo», con un dictado nuevo o al deshacer.
   */
  protected readonly pendientes = signal<readonly DudaDeDictado[]>([]);
  /** El último dictado se leyó sin la IA estando habilitada. */
  private readonly sinIa = signal(false);
  protected readonly resolviendoDuda = signal(false);
  /**
   * Las claves de lo cargado en orden de lectura (09/12/2026): por filas de arriba hacia abajo y, en
   * cada fila, de izquierda a derecha, según dónde quedó cada campo en la pantalla. La cascada, los
   * chips y "Ver cambios" van en ese orden; con la ficha en una columna también.
   */
  private readonly ordenEnPantalla = signal<readonly string[] | null>(null);
  protected readonly resultado = computed<ResultadoDeDictado | null>(() => {
    const ultimo = this.dictados().at(-1);
    if (!this.resultadoAbierto() || !ultimo) {
      return null;
    }
    const orden = this.ordenEnPantalla();
    const lugar = (clave: string) => {
      const i = orden?.indexOf(clave) ?? -1;
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    const cambios = orden
      ? ultimo.cambios
          .map((cambio, i) => ({ cambio, i }))
          .sort((a, b) => lugar(a.cambio.clave) - lugar(b.cambio.clave) || a.i - b.i)
          .map(({ cambio }) => cambio)
      : ultimo.cambios;
    return {
      vez: this.vezDelResultado(),
      cambios,
      porConfirmar: this.pendientes(),
      sinIa: this.sinIa(),
    };
  });
  /** Los campos de la ficha con una marca «Por confirmar» (ver `FichaDeIngreso.porConfirmar`). */
  protected readonly marcasPorConfirmar = computed<ReadonlySet<string>>(
    () => new Set(this.pendientes().flatMap((duda) => marcaDeDuda(duda))),
  );
  /** Los campos que la ficha ilumina: lo cargado, no lo quitado. */
  protected readonly resaltados = computed(() =>
    (this.resultado()?.cambios ?? []).filter((c) => !c.quitado).map((c) => c.clave),
  );
  /** La barra muestra "Cargando en la ficha" mientras la pantalla guarda, quita o deshace. */
  protected readonly barraOcupada = computed(
    () => this.cargandoDictado() || this.quitandoPorVoz() || this.deshaciendo(),
  );

  /** Una orden dictada ("sacá la diabetes") esperando que se confirme lo que se va a quitar. */
  protected readonly orden = signal<OrdenDeBorrado | null>(null);
  protected readonly ordenEscuchada = signal('');
  protected readonly filasMarcadas = signal<ReadonlySet<string>>(new Set());
  private readonly quitandoPorVoz = signal(false);
  /** Mientras se carga o se deshace un dictado, o viaja un guardado, no se deshace otro. */
  protected readonly ocupadoConDictado = computed(
    () =>
      this.cargandoDictado() ||
      this.deshaciendo() ||
      this.quitandoPorVoz() ||
      this.guardandoFicha() ||
      this.guardandoObservaciones(),
  );
  protected readonly etiquetaDeshacer = computed(() => {
    const cuantos = this.dictadosDeshacibles();
    return cuantos > 1
      ? `Deshacer el último dictado (quedan ${cuantos} para volver a como estaba antes)`
      : 'Deshacer el dictado: vuelve la ficha a como estaba antes';
  });

  protected readonly cabecera = cabeceraDePersona(() => ({
    personaId: this.personaId(),
    persona: this.persona(),
    actual: 'declarados',
    esPaciente: true,
  }));

  protected readonly datos = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'lista' ? estado.datos : null;
  });

  protected readonly rutaFicha = computed(() => `/pacientes/${this.personaId()}`);

  /**
   * Los antecedentes de la lista: sin las condiciones (con codigo, o Medico sin codigo, que se ven
   * en la ficha) ni las observaciones (Otro, que tienen su cuadro).
   */
  protected readonly antecedentesSueltos = computed(() =>
    (this.datos()?.antecedentes ?? []).filter(
      (a) => !a.codigo && a.tipo !== 'MEDICO' && a.tipo !== 'OTRO',
    ),
  );

  /** Condiciones sin codigo: las tipicas tildadas y las "Otra". */
  protected readonly condicionesSueltas = computed<readonly CondicionSuelta[]>(() =>
    (this.datos()?.antecedentes ?? []).flatMap((a) =>
      !a.codigo && a.tipo === 'MEDICO' && a.id !== undefined
        ? [{ id: a.id, descripcion: a.descripcion ?? '', fija: this.revisado(a) }]
        : [],
    ),
  );

  /** Las observaciones declaradas (antecedentes "Otro"), la mas nueva al final. */
  private readonly observaciones = computed(() =>
    (this.datos()?.antecedentes ?? [])
      .filter((a) => a.tipo === 'OTRO' && a.id !== undefined)
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0)),
  );

  /** Lo que muestra el cuadro: la ultima observacion. */
  protected readonly observacionActual = computed(
    () => this.observaciones().at(-1)?.descripcion ?? '',
  );

  /** Enfermedades de la lista que esta pantalla ve tildadas (solo lo declarado). */
  protected readonly enfermedadesTildadas = computed(
    () =>
      new Set(
        (this.datos()?.antecedentes ?? []).flatMap((a) => (a.codigo ? [a.codigo as string] : [])),
      ),
  );

  /** Las revisadas ya no se destildan desde aca. */
  protected readonly enfermedadesFijas = computed(
    () =>
      new Set(
        (this.datos()?.antecedentes ?? []).flatMap((a) =>
          a.codigo && this.revisado(a) ? [a.codigo as string] : [],
        ),
      ),
  );

  /** La descarga del visor para un adjunto declarado. */
  protected descargaDe(adjuntoId: number | undefined): () => Observable<HttpResponse<Blob>> {
    return () => this.api.contenido(this.id(), adjuntoId ?? 0, this.justificacion());
  }

  private pedido: Subscription | null = null;

  constructor() {
    // Cambio de persona (o de sede, que recrea la pantalla): todo vuelve a empezar.
    effect(() => {
      const personaId = this.id();
      untracked(() => {
        this.pedido?.unsubscribe();
        this.estado.set({ tipo: 'cargando' });
        this.persona.set(null);
        this.adjuntoAbierto.set(null);
        this.dictados.set([]);
        this.resultadoAbierto.set(false);
        this.orden.set(null);
        // La ficha solo da el nombre de la cabecera: si falla, la pantalla sigue sin el.
        this.personas.verPersona({ personaId }).subscribe({
          next: (persona) => this.persona.set(persona),
          error: () => this.persona.set(null),
        });
        this.cargar();
      });
    });
    // El catalogo no depende de la persona: una vez por pantalla. Sin el, la ficha igual escribe.
    this.api.ocupaciones().subscribe({
      next: (lista) => this.ocupaciones.set(lista),
      error: () => this.ocupaciones.set([]),
    });
  }

  protected guardarFicha(ficha: FichaDeIngresoRequest): void {
    this.guardandoFicha.set(true);
    this.api.declararFicha(this.id(), ficha, this.justificacion()).subscribe({
      next: (guardada) => {
        this.guardandoFicha.set(false);
        this.estado.update((estado) =>
          estado.tipo === 'lista'
            ? { tipo: 'lista', datos: { ...estado.datos, ficha: guardada } }
            : estado,
        );
      },
      error: (error: unknown) => {
        // Primero se descarta la cola: lo que estaba esperando se apoyaba en un guardado que no fue.
        this.fichaDeIngreso()?.fallo();
        this.guardandoFicha.set(false);
        if (esSinPerfil(error)) {
          this.estado.set({ tipo: 'sin-perfil' });
          return;
        }
        this.avisos.error('No pudimos guardar la ficha', { descripcion: mensajeDe(error) });
        // Otra persona la cambio: se relee sin destruir la pantalla. Un 400 deja lo escrito para corregir.
        if (error instanceof AkineHttpError && error.status === 409) {
          this.refrescar();
        }
      },
    });
  }

  /** Relee lo declarado sin pasar por "cargando": la ficha y los formularios no se recrean. */
  private refrescar(): void {
    this.api.ver(this.id(), this.justificacion()).subscribe({
      next: (datos) => this.estado.set({ tipo: 'lista', datos }),
      error: () => this.cargar(),
    });
  }

  protected agregarOcupacion(nombre: string): void {
    this.api.agregarOcupacion(nombre).subscribe({
      next: (ocupacion) => {
        this.ocupaciones.update((lista) =>
          lista.some((o) => o.id === ocupacion.id)
            ? lista
            : [...lista, ocupacion].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
        );
        this.fichaDeIngreso()?.guardarOcupacion(ocupacion.id);
      },
      error: (error: unknown) =>
        this.avisos.error('No pudimos agregar la ocupación', { descripcion: mensajeDe(error) }),
    });
  }

  protected tildarEnfermedad(tilde: TildeDeEnfermedad): void {
    if (tilde.marcado) {
      this.api
        .declararAntecedente(this.id(), 'MEDICO', tilde.etiqueta, this.justificacion(), {
          codigo: tilde.codigo,
        })
        .subscribe({
          next: () => this.refrescar(),
          error: (error: unknown) => {
            this.avisos.error('No pudimos guardar el tilde', { descripcion: mensajeDe(error) });
            this.refrescar();
          },
        });
      return;
    }
    const tildada = this.datos()?.antecedentes?.find((a) => a.codigo === tilde.codigo);
    if (tildada?.id === undefined) {
      return;
    }
    this.api
      .darDeBaja(this.id(), 'antecedentes', tildada.id, MOTIVO_DESTILDADO, this.justificacion())
      .subscribe({
        next: () => this.refrescar(),
        error: (error: unknown) => {
          this.avisos.error('No pudimos quitar el tilde', { descripcion: mensajeDe(error) });
          this.refrescar();
        },
      });
  }

  /**
   * Carga lo elegido de un dictado. Primero condiciones y antecedentes, de a uno; después una sola
   * relectura, y recién ahí la ficha: así su guardado sale con la versión vigente y nada lo pisa.
   */
  protected async cargarDictado(entendido: DictadoEntendido): Promise<void> {
    this.cargandoDictado.set(true);
    try {
      // Un dictado nuevo deja atrás las dudas del anterior (sin cargarlas).
      this.pendientes.set([]);
      this.quitarPasoVacio();
      await this.cargarDictadoYAnotar(entendido.directo, {
        observaciones: entendido.observaciones,
        dudas: entendido.porConfirmar,
        sinIa: entendido.sinIa,
        quitar: entendido.quitar,
      });
    } finally {
      this.cargandoDictado.set(false);
    }
  }

  /**
   * Aplica lo que la persona decidió sobre un dato «por confirmar». Lo elegido o aceptado se carga
   * como parte del mismo paso del dictado, así «Deshacer» lo revierte junto con todo lo demás.
   */
  protected async resolverDuda(resolucion: ResolucionDeDuda): Promise<void> {
    const duda = this.pendientes().find((d) => d.clave === resolucion.clave);
    if (!duda || this.resolviendoDuda() || this.ocupadoConDictado()) {
      return;
    }
    this.resolviendoDuda.set(true);
    try {
      const elegido = fichaDeDuda(duda, resolucion.eleccion);
      if (elegido) {
        await this.cargarDictadoYAnotar(elegido, { sumarAlUltimoPaso: true });
      }
    } finally {
      this.pendientes.update((lista) => lista.filter((d) => d.clave !== duda.clave));
      if (this.pendientes().length === 0) {
        this.quitarPasoVacio();
      }
      this.resolviendoDuda.set(false);
    }
  }

  /** Si el último paso no cambió nada (todo lo suyo se descartó), no queda nada que mostrar ni deshacer. */
  private quitarPasoVacio(): void {
    const ultimo = this.dictados().at(-1);
    if (
      ultimo &&
      this.pendientes().length === 0 &&
      ultimo.creados.length === 0 &&
      ultimo.quitados.length === 0 &&
      !ultimo.ficha &&
      !ultimo.observacion &&
      ultimo.cambios.length === 0
    ) {
      this.dictados.update((pila) => pila.slice(0, -1));
      this.resultadoAbierto.set(false);
    }
  }

  private async cargarDictadoYAnotar(
    dictado: FichaDictada,
    opciones: {
      /** Observaciones que devolvió el modelo, tal cual: se suman al cuadro como los «Otro». */
      readonly observaciones?: readonly string[];
      readonly dudas?: readonly DudaDeDictado[];
      readonly sinIa?: boolean;
      /** Códigos de condición que el dictado negó: se desmarcan si están marcados y nadie los revisó. */
      readonly quitar?: readonly string[];
      /** Una decisión sobre una duda: se funde con el paso del dictado en vez de abrir otro. */
      readonly sumarAlUltimoPaso?: boolean;
    } = {},
  ): Promise<void> {
    const dudas = opciones.dudas ?? [];
    if (!opciones.sumarAlUltimoPaso) {
      this.pendientes.set(dudas);
      this.sinIa.set(opciones.sinIa ?? false);
    }
    const fichaAntes = this.datos()?.ficha ?? null;
    const observacionAntes = this.observacionActual().trim();
    const creados: number[] = [];
    const tildadas = this.enfermedadesTildadas();
    let fallas = 0;
    const cambiosDeLista: { orden: number; cambio: CambioDictado }[] = [];
    const pedidos: {
      readonly enviar: () => Observable<AntecedenteDeclarado>;
      readonly cambio: (id: number | undefined) => CambioDictado;
    }[] = [
      ...dictado.condiciones
        .filter((codigo) => !tildadas.has(codigo))
        .map((codigo) => {
          const nombre = ENFERMEDADES_DE_INGRESO.find(([c]) => c === codigo)?.[1] ?? codigo;
          return {
            enviar: () =>
              this.api.declararAntecedente(this.id(), 'MEDICO', nombre, this.justificacion(), {
                codigo,
              }),
            cambio: () => ({ clave: `cond:${codigo}`, rotulo: 'Condición', valor: nombre }),
          };
        }),
      // Lo que ya está cargado (o se dijo dos veces) no se vuelve a crear: "alérgico a la
      // penicilina" dictado de nuevo no duplica la alergia.
      ...dictado.antecedentes
        .filter(
          (a, i, todos) =>
            a.tipo !== 'OTRO' &&
            !(this.datos()?.antecedentes ?? []).some(
              (v) => v.tipo === a.tipo && mismoTexto(v.descripcion, a.descripcion),
            ) &&
            todos.findIndex(
              (b) => b.tipo === a.tipo && mismoTexto(b.descripcion, a.descripcion),
            ) === i,
        )
        .map((a) => ({
          enviar: () =>
            this.api.declararAntecedente(this.id(), a.tipo, a.descripcion, this.justificacion(), {
              ...(a.zona ? { zona: a.zona } : {}),
              ...(a.anio ? { anio: a.anio } : {}),
            }),
          cambio: (id: number | undefined) => ({
            clave: `ant:${id ?? a.descripcion}`,
            rotulo: a.tipo === 'MEDICO' ? 'Condición' : this.etiquetaDeTipo(a.tipo),
            valor: a.anio ? `${a.descripcion} (${a.anio})` : a.descripcion,
          }),
        })),
    ];
    // Lo negado se desmarca sin preguntar: es una negación explícita. «Deshacer» lo vuelve a marcar.
    const quitados: AntecedenteDeclarado[] = [];
    const cambiosQuitados: CambioDictado[] = [];
    let intentosDeQuitar = 0;
    for (const codigo of opciones.quitar ?? []) {
      const marcada = (this.datos()?.antecedentes ?? []).find((a) => a.codigo === codigo);
      if (marcada?.id === undefined || this.revisado(marcada)) {
        continue;
      }
      intentosDeQuitar++;
      try {
        await firstValueFrom(
          this.api.darDeBaja(
            this.id(),
            'antecedentes',
            marcada.id,
            MOTIVO_NEGADO_EN_DICTADO,
            this.justificacion(),
          ),
        );
        quitados.push(marcada);
        cambiosQuitados.push({
          clave: `quitado:cond:${codigo}`,
          rotulo: 'Condición',
          valor: ENFERMEDADES_DE_INGRESO.find(([c]) => c === codigo)?.[1] ?? codigo,
          quitado: true,
        });
      } catch (error: unknown) {
        if (esSinPerfil(error)) {
          this.estado.set({ tipo: 'sin-perfil' });
          return;
        }
        fallas++;
      }
    }
    for (const [orden, pedido] of pedidos.entries()) {
      try {
        const creado = await firstValueFrom(pedido.enviar());
        if (creado?.id !== undefined) {
          creados.push(creado.id);
        }
        cambiosDeLista.push({ orden, cambio: pedido.cambio(creado?.id) });
      } catch (error: unknown) {
        if (esSinPerfil(error)) {
          this.estado.set({ tipo: 'sin-perfil' });
          return;
        }
        fallas++;
      }
    }
    if (pedidos.length > 0 || quitados.length > 0) {
      try {
        const datos = await firstValueFrom(this.api.ver(this.id(), this.justificacion()));
        this.estado.set({ tipo: 'lista', datos });
      } catch {
        // Sin relectura la ficha igual guarda; la lista se pone al día en la próxima carga.
      }
    }
    this.fichaDeIngreso()?.aplicarDictado(dictado);
    // Lo dictado como observacion se suma a lo que ya decia el cuadro.
    const observado = [
      ...dictado.antecedentes.filter((a) => a.tipo === 'OTRO').map((a) => a.descripcion),
      ...(opciones.observaciones ?? []),
    ]
      .filter((texto) => texto.trim() !== '')
      .join(' ');
    const observacionDespues = observacionAntes ? `${observacionAntes} ${observado}` : observado;
    if (observado) {
      await this.guardarObservaciones(observacionDespues);
    }
    const campos = CAMPOS_DE_FICHA.filter((campo) => dictado[campo] !== undefined);
    // En el orden de la pantalla: ficha, condiciones y antecedentes, observaciones.
    const cambios: CambioDictado[] = [
      ...cambiosDeFicha(dictado),
      ...cambiosDeLista.sort((a, b) => a.orden - b.orden).map((c) => c.cambio),
      ...cambiosQuitados,
      ...(observado ? [{ clave: 'obs', rotulo: 'Observaciones', valor: observado }] : []),
    ];
    const nuevo: PasoDeDictado = {
      creados,
      quitados,
      fichaAntes,
      ficha: campos.length > 0 ? { campos, despues: dictado } : null,
      observacion: observado ? { antes: observacionAntes, despues: observacionDespues } : null,
      cambios,
    };
    if (opciones.sumarAlUltimoPaso && this.dictados().length > 0) {
      // Sin volver a animar todo: solo entra lo recién resuelto.
      this.dictados.update((pila) => [
        ...pila.slice(0, -1),
        fundirPasos(pila[pila.length - 1], nuevo),
      ]);
    } else if (
      creados.length > 0 ||
      quitados.length > 0 ||
      campos.length > 0 ||
      observado ||
      dudas.length > 0
    ) {
      this.dictados.update((pila) => [...pila, nuevo]);
      this.mostrarResultado();
    }
    // Lo cargado se ve en la barra; un aviso sólo si algo falló.
    if (fallas > 0) {
      this.avisos.error('Parte del dictado no se cargó', {
        descripcion: `${fallas} de ${pedidos.length + intentosDeQuitar} datos fallaron. Revisalos y cargalos a mano.`,
      });
    }
  }

  private mostrarResultado(): void {
    this.ordenEnPantalla.set(null);
    this.vezDelResultado.set(++this.vecesDictado);
    this.resultadoAbierto.set(true);
    afterNextRender(() => this.ordenarComoSeLee(), { injector: this.injector });
  }

  /** Mide dónde quedó cada campo iluminado y los ordena como se lee la pantalla. */
  private ordenarComoSeLee(): void {
    const claves = this.resaltados();
    const ubicados = Array.from(
      (this.host.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.recien-dictado'),
    ).flatMap((elemento) => {
      const clave = claves[Number(elemento.style.getPropertyValue('--orden'))];
      const caja = elemento.getBoundingClientRect();
      return clave === undefined ? [] : [{ clave, arriba: caja.top, izquierda: caja.left }];
    });
    this.ordenEnPantalla.set(ordenDeLectura(ubicados));
  }

  /** "Listo" en la barra: deja de mostrar el resultado; el deshacer sigue a mano. */
  protected cerrarResultado(): void {
    const sinResolver = this.pendientes().length;
    this.pendientes.set([]);
    this.quitarPasoVacio();
    this.resultadoAbierto.set(false);
    if (sinResolver > 0) {
      this.avisos.info(
        sinResolver === 1 ? 'Quedó 1 dato sin cargar' : `Quedaron ${sinResolver} datos sin cargar`,
        { descripcion: 'No se cargó lo que estaba por confirmar. Podés dictarlo de nuevo.' },
      );
    }
  }

  /** Lo que se puede quitar por voz: los antecedentes vigentes, sin las observaciones. */
  private datosBorrables(): DatoBorrable[] {
    return (this.datos()?.antecedentes ?? []).flatMap((a) =>
      a.id === undefined || a.tipo === 'OTRO'
        ? []
        : [
            {
              id: a.id,
              tipo: a.tipo ?? 'MEDICO',
              descripcion: a.descripcion ?? '',
              ...(a.codigo ? { codigo: a.codigo as string } : {}),
              revisado: this.revisado(a),
            },
          ],
    );
  }

  private camposConValor(): Set<CampoBorrable> {
    const ficha = this.datos()?.ficha;
    const campos = new Set<CampoBorrable>();
    if (ficha?.ocupacionId !== undefined && ficha?.ocupacionId !== null) campos.add('ocupacion');
    if (ficha?.pesoKg !== undefined && ficha?.pesoKg !== null) campos.add('pesoKg');
    if (ficha?.alturaCm !== undefined && ficha?.alturaCm !== null) campos.add('alturaCm');
    if (ficha?.actividad || ficha?.detalle) campos.add('actividad');
    if (this.observacionActual().trim()) campos.add('observaciones');
    return campos;
  }

  /**
   * Un dictado que empieza con "borrá", "sacá"…: busca en pantalla lo que nombra y lo muestra para
   * confirmar. "Borrá lo último" es el boton "Deshacer dictado".
   */
  protected recibirOrden(texto: string): void {
    // Lo nuevo reemplaza al resultado anterior: la ficha deja de resaltarlo.
    this.resultadoAbierto.set(false);
    const orden = interpretarOrdenDeBorrado(texto, this.datosBorrables(), this.camposConValor());
    if (orden.deshacer) {
      if (this.dictadosDeshacibles() === 0) {
        this.avisos.info('No hay dictados para deshacer', {
          descripcion: 'Para quitar un dato, nombralo: «sacá la diabetes».',
        });
        return;
      }
      this.deshacerDictado().catch(() => undefined);
      return;
    }
    if (orden.filas.length === 0) {
      this.avisos.error('No encontré qué quitar', {
        descripcion: `Escuché «${texto}». Nombrá el dato como se ve en pantalla: «sacá la alergia a la penicilina».`,
      });
      return;
    }
    this.ordenEscuchada.set(texto);
    this.orden.set(orden);
    this.filasMarcadas.set(new Set(orden.filas.filter((f) => f.marcado).map(claveDeFila)));
  }

  protected claveDe(fila: FilaDeBorrado): string {
    return claveDeFila(fila);
  }

  /** "Condición: Diabetes", "Peso: 80 kg". */
  protected etiquetaDeFila(fila: FilaDeBorrado): string {
    if (fila.tipo === 'dato') {
      const tipo = fila.dato.tipo === 'MEDICO' ? 'Condición' : this.etiquetaDeTipo(fila.dato.tipo);
      return `${tipo}: ${fila.dato.descripcion}`;
    }
    const ficha = this.datos()?.ficha;
    switch (fila.campo) {
      case 'ocupacion':
        return `Ocupación: ${ficha?.ocupacionNombre ?? ''}`;
      case 'pesoKg':
        return `Peso: ${ficha?.pesoKg} kg`;
      case 'alturaCm':
        return `Altura: ${ficha?.alturaCm} cm`;
      case 'actividad':
        return `Actividad: ${[etiquetaDeActividad(ficha?.actividad), ficha?.detalle].filter(Boolean).join(' · ')}`;
      case 'observaciones':
        return `Observaciones: ${this.observacionActual()}`;
    }
  }

  protected bloqueada(fila: FilaDeBorrado): boolean {
    return fila.tipo === 'dato' && fila.dato.revisado;
  }

  protected alternarFila(fila: FilaDeBorrado): void {
    const clave = claveDeFila(fila);
    const nuevas = new Set(this.filasMarcadas());
    if (!nuevas.delete(clave)) {
      nuevas.add(clave);
    }
    this.filasMarcadas.set(nuevas);
  }

  protected cancelarOrden(): void {
    this.orden.set(null);
  }

  /**
   * Quita lo marcado de la orden: da de baja los antecedentes, vacia los campos de la ficha y las
   * observaciones. Queda en la pila: "Deshacer dictado" lo vuelve a poner.
   */
  protected async quitarMarcadas(): Promise<void> {
    const orden = this.orden();
    if (!orden || this.ocupadoConDictado()) {
      return;
    }
    const marcadas = orden.filas.filter(
      (f) => this.filasMarcadas().has(claveDeFila(f)) && !this.bloqueada(f),
    );
    if (marcadas.length === 0) {
      return;
    }
    // Las etiquetas antes de quitar: después ya no está el valor.
    const etiquetas = new Map(marcadas.map((f) => [claveDeFila(f), this.etiquetaDeFila(f)]));
    const quitadas: CambioDictado[] = [];
    const anotar = (fila: FilaDeBorrado): void => {
      const etiqueta = etiquetas.get(claveDeFila(fila)) ?? '';
      const corte = etiqueta.indexOf(': ');
      quitadas.push({
        clave: `quitado:${claveDeFila(fila)}`,
        rotulo: corte > 0 ? etiqueta.slice(0, corte) : 'Dato',
        valor: corte > 0 ? etiqueta.slice(corte + 2) : etiqueta,
        quitado: true,
      });
    };
    this.orden.set(null);
    this.quitandoPorVoz.set(true);
    const fichaAntes = this.datos()?.ficha ?? null;
    const observacionAntes = this.observacionActual().trim();
    const vigentes = this.datos()?.antecedentes ?? [];
    const quitados: AntecedenteDeclarado[] = [];
    let ficha: CambioDeFicha | null = null;
    let observacion: PasoDeDictado['observacion'] = null;
    let fallas = 0;
    try {
      for (const fila of marcadas) {
        if (fila.tipo !== 'dato') {
          continue;
        }
        try {
          await firstValueFrom(
            this.api.darDeBaja(
              this.id(),
              'antecedentes',
              fila.dato.id,
              MOTIVO_BORRADO_POR_VOZ,
              this.justificacion(),
            ),
          );
          const quitado = vigentes.find((a) => a.id === fila.dato.id);
          if (quitado) {
            quitados.push(quitado);
          }
          anotar(fila);
        } catch (error: unknown) {
          if (esSinPerfil(error)) {
            this.estado.set({ tipo: 'sin-perfil' });
            return;
          }
          fallas++;
        }
      }
      const campos = marcadas.flatMap((f): CampoDeFicha[] =>
        f.tipo !== 'campo' || f.campo === 'observaciones'
          ? []
          : f.campo === 'actividad'
            ? ['actividad', 'detalle']
            : [f.campo],
      );
      if (campos.length > 0 && fichaAntes) {
        try {
          const guardada = await firstValueFrom(
            this.api.declararFicha(
              this.id(),
              fichaConCampos(fichaAntes, campos, {}),
              this.justificacion(),
            ),
          );
          this.estado.update((estado) =>
            estado.tipo === 'lista'
              ? { tipo: 'lista', datos: { ...estado.datos, ficha: guardada } }
              : estado,
          );
          ficha = { campos, despues: {} };
          marcadas.filter((f) => f.tipo === 'campo' && f.campo !== 'observaciones').forEach(anotar);
        } catch {
          fallas++;
        }
      }
      if (marcadas.some((f) => f.tipo === 'campo' && f.campo === 'observaciones')) {
        await this.guardarObservaciones('');
        observacion = { antes: observacionAntes, despues: '' };
        marcadas.filter((f) => f.tipo === 'campo' && f.campo === 'observaciones').forEach(anotar);
      }
    } finally {
      if (quitados.length > 0 || ficha || observacion) {
        this.dictados.update((pila) => [
          ...pila,
          { creados: [], quitados, fichaAntes, ficha, observacion, cambios: quitadas },
        ]);
        this.mostrarResultado();
      }
      this.quitandoPorVoz.set(false);
      this.refrescar();
    }
    if (fallas > 0) {
      this.avisos.error('No se pudo quitar todo', {
        descripcion: `${fallas} ${fallas === 1 ? 'dato no se pudo' : 'datos no se pudieron'} quitar. Revisá la ficha.`,
      });
    }
  }

  /**
   * Deshace el ultimo dictado: da de baja lo que dio de alta y vuelve la ficha y las observaciones
   * a como estaban. Lo que despues se cambio a mano no se pisa: un campo vuelve atras solo si sigue
   * con el valor dictado, y un antecedente ya quitado o revisado queda como esta.
   */
  protected async deshacerDictado(): Promise<void> {
    const paso = this.dictados().at(-1);
    if (!paso || this.ocupadoConDictado()) {
      return;
    }
    this.deshaciendo.set(true);
    let fallas = 0;
    try {
      const vigentes = new Set((this.datos()?.antecedentes ?? []).map((a) => a.id));
      for (const id of paso.creados) {
        if (!vigentes.has(id)) {
          continue;
        }
        try {
          await firstValueFrom(
            this.api.darDeBaja(
              this.id(),
              'antecedentes',
              id,
              MOTIVO_DICTADO_DESHECHO,
              this.justificacion(),
            ),
          );
        } catch (error: unknown) {
          if (esSinPerfil(error)) {
            this.estado.set({ tipo: 'sin-perfil' });
            return;
          }
          fallas++;
        }
      }
      const codigosVigentes = new Set(
        (this.datos()?.antecedentes ?? []).flatMap((a) => (a.codigo ? [a.codigo as string] : [])),
      );
      for (const quitado of paso.quitados) {
        if (quitado.codigo && codigosVigentes.has(quitado.codigo as string)) {
          continue;
        }
        try {
          const repuesto = await firstValueFrom(
            this.api.declararAntecedente(
              this.id(),
              quitado.tipo ?? 'MEDICO',
              quitado.descripcion ?? '',
              this.justificacion(),
              {
                ...(quitado.codigo ? { codigo: quitado.codigo as string } : {}),
                ...(quitado.zona ? { zona: quitado.zona } : {}),
                ...(quitado.anio ? { anio: quitado.anio } : {}),
                ...(quitado.lugar ? { lugar: quitado.lugar } : {}),
              },
            ),
          );
          // Vuelve con otro id: los dictados anteriores que lo crearon lo siguen por el nuevo.
          const anterior = quitado.id;
          if (repuesto?.id !== undefined && anterior !== undefined) {
            this.dictados.update((pila) =>
              pila.map((otro) => ({
                ...otro,
                creados: otro.creados.map((id) => (id === anterior ? (repuesto.id ?? id) : id)),
              })),
            );
          }
        } catch {
          fallas++;
        }
      }
      const ficha = fichaSinElDictado(paso, this.datos()?.ficha ?? null);
      if (ficha) {
        try {
          const guardada = await firstValueFrom(
            this.api.declararFicha(this.id(), ficha, this.justificacion()),
          );
          this.estado.update((estado) =>
            estado.tipo === 'lista'
              ? { tipo: 'lista', datos: { ...estado.datos, ficha: guardada } }
              : estado,
          );
        } catch {
          fallas++;
        }
      }
      const observacion = paso.observacion;
      if (observacion && this.observacionActual().trim() === observacion.despues.trim()) {
        // Guarda la anterior (o ninguna) y da de baja la que dejo el dictado.
        await this.guardarObservaciones(observacion.antes);
      }
    } finally {
      this.dictados.update((pila) => pila.slice(0, -1));
      this.pendientes.set([]);
      this.resultadoAbierto.set(false);
      this.deshaciendo.set(false);
      this.refrescar();
    }
    const quedan = this.dictadosDeshacibles();
    if (fallas > 0) {
      this.avisos.error('El dictado no se deshizo del todo', {
        descripcion: `${fallas} ${fallas === 1 ? 'dato no se pudo' : 'datos no se pudieron'} volver atrás (si ya lo revisó un profesional, se da de baja desde la historia). Revisá la ficha.`,
      });
    } else {
      this.avisos.exito('Dictado deshecho', {
        descripcion:
          quedan > 0
            ? `La ficha volvió a como estaba antes de ese dictado. Podés deshacer ${quedan === 1 ? 'uno más' : `${quedan} más`}.`
            : 'La ficha volvió a como estaba antes de dictar.',
      });
    }
  }

  /** "Quitar" de una fila: baja con motivo fijo, sin preguntar (lo revisado no tiene el boton). */
  protected quitar(tipoDato: TipoDatoDeclarado, id: number | undefined): void {
    if (id === undefined) {
      return;
    }
    this.api.darDeBaja(this.id(), tipoDato, id, MOTIVO_QUITADO, this.justificacion()).subscribe({
      next: () => this.refrescar(),
      error: (error: unknown) => {
        this.avisos.error('No pudimos quitarlo', { descripcion: mensajeDe(error) });
        this.refrescar();
      },
    });
  }

  /** Una condicion tipica o una "Otra": tildar la carga como antecedente medico, destildar la quita. */
  protected tildarSuelta(tilde: TildeSuelto): void {
    if (tilde.marcado) {
      this.agregarOtraCondicion(tilde.descripcion);
      return;
    }
    if (tilde.id === null) {
      return;
    }
    this.api
      .darDeBaja(this.id(), 'antecedentes', tilde.id, MOTIVO_DESTILDADO, this.justificacion())
      .subscribe({
        next: () => this.refrescar(),
        error: (error: unknown) => {
          this.avisos.error('No pudimos quitar el tilde', { descripcion: mensajeDe(error) });
          this.refrescar();
        },
      });
  }

  /**
   * Guarda el cuadro de observaciones al salir. El texto nuevo entra como un antecedente "Otro" y
   * las observaciones anteriores que nadie reviso se dan de baja: queda una sola vigente.
   */
  protected async guardarObservaciones(escrito: string): Promise<void> {
    const texto = escrito.trim();
    if (texto === this.observacionActual().trim() || this.guardandoObservaciones()) {
      return;
    }
    this.guardandoObservaciones.set(true);
    try {
      const anteriores = this.observaciones().filter((o) => !this.revisado(o));
      if (texto) {
        await firstValueFrom(
          this.api.declararAntecedente(this.id(), 'OTRO', texto, this.justificacion()),
        );
      }
      for (const anterior of anteriores) {
        await firstValueFrom(
          this.api.darDeBaja(
            this.id(),
            'antecedentes',
            anterior.id ?? 0,
            MOTIVO_OBSERVACION_REEMPLAZADA,
            this.justificacion(),
          ),
        );
      }
    } catch (error: unknown) {
      this.avisos.error('No pudimos guardar las observaciones', { descripcion: mensajeDe(error) });
    } finally {
      this.guardandoObservaciones.set(false);
      this.refrescar();
    }
  }

  /** "12/11", para la lista de estudios. */
  protected fechaCorta(instante: string | undefined): string {
    return instante
      ? new Date(instante).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
      : '';
  }

  /** Una condición fuera de la lista de la ficha: antecedente médico sin código. */
  protected agregarOtraCondicion(texto: string): void {
    const ya = this.condicionesSueltas().some((c) => mismoTexto(c.descripcion, texto));
    if (!ya) {
      this.agregarSuelto('MEDICO', texto);
    }
  }

  private agregarSuelto(tipo: 'MEDICO' | 'OTRO', texto: string): void {
    this.api.declararAntecedente(this.id(), tipo, texto, this.justificacion()).subscribe({
      next: () => this.refrescar(),
      error: (error: unknown) => {
        if (esSinPerfil(error)) {
          this.estado.set({ tipo: 'sin-perfil' });
          return;
        }
        this.avisos.error('No pudimos cargarlo', { descripcion: mensajeDe(error) });
      },
    });
  }

  protected problemaDeDictado(mensaje: string): void {
    this.avisos.error('Dictado', { descripcion: mensaje });
  }

  protected cargar(): void {
    this.estado.set({ tipo: 'cargando' });
    this.pedido?.unsubscribe();
    this.pedido = this.api.ver(this.id(), this.justificacion()).subscribe({
      next: (datos) => this.estado.set({ tipo: 'lista', datos }),
      error: (error: unknown) => {
        if (esSinPerfil(error)) {
          this.estado.set({ tipo: 'sin-perfil' });
          return;
        }
        this.estado.set({ tipo: 'error', mensaje: mensajeDe(error) });
      },
    });
  }

  protected agregarAntecedente(): void {
    this.intentoAntecedente.set(true);
    if (this.anioInvalido()) {
      this.errorAntecedente.set('Escribí el año con números, por ejemplo 2019.');
      return;
    }
    const descripcion = this.descripcionNueva().trim();
    if (descripcion === '' || this.guardandoAntecedente()) {
      return;
    }
    this.guardandoAntecedente.set(true);
    this.errorAntecedente.set(null);
    this.api
      .declararAntecedente(
        this.id(),
        this.tipoNuevo(),
        descripcion,
        this.justificacion(),
        this.detalleDeCirugia(),
      )
      .subscribe({
        next: () => {
          this.guardandoAntecedente.set(false);
          this.intentoAntecedente.set(false);
          this.descripcionNueva.set('');
          this.zonaNueva.set('');
          this.anioNuevo.set('');
          this.anioInvalido.set(false);
          this.lugarNuevo.set('');
          this.avisos.exito('Antecedente cargado', {
            descripcion: 'Queda en la historia clínica.',
          });
          this.cargar();
        },
        error: (error: unknown) => {
          this.guardandoAntecedente.set(false);
          if (esSinPerfil(error)) {
            this.estado.set({ tipo: 'sin-perfil' });
            return;
          }
          this.errorAntecedente.set(mensajeDe(error));
        },
      });
  }

  /** Zona, año y lugar, solo para una cirugia y solo lo escrito. */
  private detalleDeCirugia(): DetalleDeAntecedente {
    if (this.tipoNuevo() !== AntecedenteResponseTipoEnum.QUIRURGICO) {
      return {};
    }
    const anio = Number(this.anioNuevo());
    return {
      ...(this.zonaNueva().trim() ? { zona: this.zonaNueva().trim() } : {}),
      ...(anio ? { anio } : {}),
      ...(this.lugarNuevo().trim() ? { lugar: this.lugarNuevo().trim() } : {}),
    };
  }

  /** "Rodilla derecha · 2019 · Hospital Privado", o vacio si no tiene detalle. */
  protected detalleDe(antecedente: AntecedenteDeclarado): string {
    return [antecedente.zona, antecedente.anio, antecedente.lugar]
      .filter((parte) => parte !== undefined && parte !== null && parte !== '')
      .join(' · ');
  }

  /** Lo que llega de la camara, del selector o arrastrado: cada archivo se sube en el acto. */
  protected elegirArchivos(entrada: HTMLInputElement): void {
    const archivos = Array.from(entrada.files ?? []);
    entrada.value = '';
    this.subirArchivos(archivos).catch(() => undefined);
  }

  protected alArrastrar(evento: DragEvent, encima: boolean): void {
    evento.preventDefault();
    this.arrastrando.set(encima);
  }

  protected alSoltar(evento: DragEvent): void {
    evento.preventDefault();
    this.arrastrando.set(false);
    this.subirArchivos(Array.from(evento.dataTransfer?.files ?? [])).catch(() => undefined);
  }

  private async subirArchivos(archivos: readonly File[]): Promise<void> {
    if (archivos.length === 0) {
      return;
    }
    this.errorSubida.set(null);
    let alguno = false;
    for (const original of archivos) {
      this.subiendo.update((n) => n + 1);
      try {
        const archivo = await prepararArchivoParaSubir(original);
        await firstValueFrom(
          this.api.declararAdjunto(
            this.id(),
            archivo,
            this.categoriaNueva(),
            '',
            this.justificacion(),
          ),
        );
        alguno = true;
      } catch (error: unknown) {
        if (esSinPerfil(error)) {
          this.estado.set({ tipo: 'sin-perfil' });
          return;
        }
        this.errorSubida.set(
          error instanceof ImagenNoLegible
            ? error.message
            : `${original.name}: ${mensajeDe(error)}`,
        );
      } finally {
        this.subiendo.update((n) => n - 1);
      }
    }
    if (alguno) {
      this.avisos.exito(archivos.length === 1 ? 'Archivo cargado' : 'Archivos cargados', {
        descripcion: 'Quedan en la historia clínica.',
      });
      this.cargar();
    }
  }

  protected alternarAdjunto(adjuntoId: number | undefined): void {
    if (adjuntoId === undefined) {
      return;
    }
    this.adjuntoAbierto.update((actual) => (actual === adjuntoId ? null : adjuntoId));
  }

  protected etiquetaDeTipo(tipo: string | undefined): string {
    return tipo === undefined
      ? ''
      : (TIPOS_DE_ANTECEDENTE[tipo as AntecedenteResponseTipoEnum] ?? tipo);
  }

  protected etiquetaDeCategoria(categoria: string | undefined): string {
    return categoria === undefined
      ? ''
      : (CATEGORIAS_DE_ADJUNTO[categoria as AdjuntoClinicoResponseCategoriaEnum] ?? categoria);
  }

  protected tamano(bytes: number | undefined): string {
    return bytes === undefined ? '' : tamanoEnPalabras(bytes);
  }

  protected revisado(dato: AntecedenteDeclarado | AdjuntoDeclarado): boolean {
    return dato.revisadoEn !== null && dato.revisadoEn !== undefined;
  }

  /** "Revisado · Dr. Pérez, 15/11" o "Sin revisar · Ana, 14/11". */
  protected estadoDe(
    dato: AntecedenteDeclarado | AdjuntoDeclarado,
    cargadoEn: string | undefined,
  ): string {
    if (this.revisado(dato)) {
      return `Revisado · ${quienYCuando(dato.revisadoPorNombre, dato.revisadoEn ?? null)}`;
    }
    return `Sin revisar · ${quienYCuando(dato.cargadoPorNombre, cargadoEn ?? null)}`;
  }
}

const CAMPOS_DE_FICHA: readonly CampoDeFicha[] = [
  'ocupacion',
  'pesoKg',
  'alturaCm',
  'actividad',
  'detalle',
];

/**
 * La ficha con los campos de un dictado vueltos a su valor anterior, o `null` si no hay nada que
 * cambiar. Un campo vuelve solo si todavia tiene lo que dejo el dictado: lo corregido a mano
 * despues se respeta.
 */
export function fichaSinElDictado(
  paso: Pick<PasoDeDictado, 'ficha' | 'fichaAntes'>,
  actual: FichaDeIngresoResponse | null,
): FichaDeIngresoRequest | null {
  if (!actual || !paso.ficha) {
    return null;
  }
  const { campos, despues } = paso.ficha;
  const aVolver = campos.filter((campo) => sigueIgual(campo, actual, despues));
  const ficha = fichaConCampos(actual, aVolver, paso.fichaAntes ?? { version: 0 });
  const cambia =
    ficha.ocupacionId !== actual.ocupacionId ||
    ficha.pesoKg !== actual.pesoKg ||
    ficha.alturaCm !== actual.alturaCm ||
    ficha.actividad !== actual.actividad ||
    ficha.detalle !== actual.detalle;
  return cambia ? ficha : null;
}

/** Si el campo sigue con el valor que dejo el dictado. */
function sigueIgual(
  campo: CampoDeFicha,
  actual: FichaDeIngresoResponse,
  despues: CambioDeFicha['despues'],
): boolean {
  switch (campo) {
    case 'ocupacion':
      return mismoTexto(actual.ocupacionNombre, despues.ocupacion);
    case 'detalle':
      return mismoTexto(
        partirDetalle(actual.detalle ?? '').queHace,
        partirDetalle(despues.detalle ?? '').queHace,
      );
    case 'actividad':
      return (actual.actividad ?? undefined) === (despues.actividad as string | undefined);
    default:
      return (actual[campo] ?? undefined) === despues[campo];
  }
}

/** La ficha `base` con los `campos` tomados de `origen` (vacios si `origen` no los tiene). */
function fichaConCampos(
  base: FichaDeIngresoResponse,
  campos: readonly CampoDeFicha[],
  origen: Partial<FichaDeIngresoResponse>,
): FichaDeIngresoRequest {
  const toma = (campo: CampoDeFicha) => campos.includes(campo);
  return {
    ocupacionId: toma('ocupacion') ? origen.ocupacionId : base.ocupacionId,
    pesoKg: toma('pesoKg') ? origen.pesoKg : base.pesoKg,
    alturaCm: toma('alturaCm') ? origen.alturaCm : base.alturaCm,
    actividad: (toma('actividad')
      ? origen.actividad
      : base.actividad) as FichaDeIngresoRequest['actividad'],
    detalle: toma('detalle') ? origen.detalle : base.detalle,
    version: base.version,
  };
}

function etiquetaDeActividad(actividad: string | undefined): string {
  return actividad ? actividad.charAt(0) + actividad.slice(1).toLowerCase() : '';
}

function quienYCuando(nombre: string | null | undefined, instante: string | null): string {
  const fecha =
    instante === null
      ? ''
      : new Date(instante).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  return [nombre ?? null, fecha || null].filter((parte) => parte !== null).join(', ');
}

function esSinPerfil(error: unknown): boolean {
  return (
    error instanceof AkineHttpError &&
    error.status === 409 &&
    error.problemType === 'persona-sin-perfil-paciente'
  );
}

/** El mensaje de una falla. Los tres conflictos de DP-47 tienen texto propio; el resto, como en la historia. */
function mensajeDe(error: unknown): string {
  return mensajePropio(error) ?? traducirErrorHistoria(error).mensaje;
}

function mensajePropio(error: unknown): string | null {
  if (!(error instanceof AkineHttpError)) {
    return null;
  }
  const tipo = (error.problemType ?? undefined) as string | undefined;
  return (tipo === undefined ? undefined : MENSAJES_DECLARADOS[tipo]) ?? null;
}

const MENSAJES_DECLARADOS: Readonly<Record<string, string>> = {
  'dato-declarado-revisado':
    'Ya lo revisó un profesional: sólo él puede darlo de baja desde la historia.',
  'dato-no-declarado': 'Ese dato no es declarado: no lleva revisión.',
  'adjunto-ya-en-historia': 'Ese archivo ya está en la historia clínica.',
  'dato-ya-en-historia': 'Ya está registrado en la historia clínica: lo maneja el profesional.',
};

/** Dos campos cuyo borde de arriba difiere en menos que esto están en la misma fila. */
const MISMA_FILA_PX = 12;

/** Ordena por filas, de arriba hacia abajo, y dentro de cada fila de izquierda a derecha. */
export function ordenDeLectura(
  ubicados: readonly { clave: string; arriba: number; izquierda: number }[],
): string[] {
  const porAltura = [...ubicados].sort((a, b) => a.arriba - b.arriba);
  const filas: (typeof ubicados)[number][][] = [];
  for (const ubicado of porAltura) {
    const fila = filas.at(-1);
    if (fila && ubicado.arriba - fila[0].arriba < MISMA_FILA_PX) {
      fila.push(ubicado);
    } else {
      filas.push([ubicado]);
    }
  }
  return filas.flatMap((fila) =>
    [...fila].sort((a, b) => a.izquierda - b.izquierda).map((u) => u.clave),
  );
}

function mismoTexto(a: string | undefined, b: string | undefined): boolean {
  const limpiar = (t: string | undefined) =>
    (t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  return limpiar(a) === limpiar(b);
}

/** Los campos de la ficha que trajo un dictado, como los muestra la barra. */
function cambiosDeFicha(dictado: FichaDictada): CambioDictado[] {
  const cambios: CambioDictado[] = [];
  if (dictado.ocupacion) {
    cambios.push({ clave: 'ocupacion', rotulo: 'Ocupación', valor: dictado.ocupacion });
  }
  if (dictado.pesoKg !== undefined) {
    cambios.push({ clave: 'peso', rotulo: 'Peso', valor: `${dictado.pesoKg} kg` });
  }
  if (dictado.alturaCm !== undefined) {
    cambios.push({ clave: 'altura', rotulo: 'Altura', valor: `${dictado.alturaCm} cm` });
  }
  if (dictado.actividad) {
    cambios.push({
      clave: 'actividad',
      rotulo: 'Actividad',
      valor: etiquetaDeActividad(dictado.actividad),
    });
  }
  if (dictado.detalle) {
    const { queHace, veces } = partesDelDictado({
      detalle: dictado.detalle,
      vecesPorSemana: dictado.vecesPorSemana,
    });
    if (queHace) {
      cambios.push({ clave: 'detalle', rotulo: 'Qué hace', valor: queHace });
    }
    if (veces) {
      cambios.push({
        clave: 'veces',
        rotulo: 'Veces por semana',
        valor: `${veces} ${veces === 1 ? 'vez' : 'veces'} por semana`,
      });
    }
  }
  return cambios;
}

/** Con qué clave marca la ficha una duda (`FichaDeIngreso.porConfirmar`); nada si no tiene campo propio. */
function marcaDeDuda(duda: DudaDeDictado): string[] {
  switch (duda.campo) {
    case 'condicion':
      return [`cond:${String(duda.valor)}`];
    case 'antecedente': {
      const a = duda.valor as AntecedenteDictado | undefined;
      return a && a.tipo === 'MEDICO' ? [`tip:${normalizar(a.descripcion)}`] : [];
    }
    default:
      return [duda.campo];
  }
}

/** Lo que carga resolver una duda como un dictado de reglas, o `null` si se descarta. */
export function fichaDeDuda(
  duda: DudaDeDictado,
  eleccion: ResolucionDeDuda['eleccion'],
): FichaDictada | null {
  if (eleccion === 'descartar') {
    return null;
  }
  const valor = duda.valor;
  if (valor === undefined) {
    return null;
  }
  const vacia: FichaDictada = { condiciones: [], antecedentes: [] };
  switch (duda.campo) {
    case 'ocupacion':
      return { ...vacia, ocupacion: String(valor) };
    case 'peso':
      return { ...vacia, pesoKg: Number(valor) };
    case 'altura':
      return { ...vacia, alturaCm: Number(valor) };
    case 'actividad':
      return { ...vacia, actividad: valor as FichaDictada['actividad'] };
    case 'detalle':
      return { ...vacia, detalle: String(valor) };
    case 'condicion':
      return { ...vacia, condiciones: [String(valor)] };
    case 'antecedente':
      return { ...vacia, antecedentes: [valor as AntecedenteDictado] };
  }
}

/** El paso de un dictado con lo que se le sumó al resolver una duda; la ficha «antes» es la de antes de dictar. */
function fundirPasos(base: PasoDeDictado, suma: PasoDeDictado): PasoDeDictado {
  return {
    creados: [...base.creados, ...suma.creados],
    quitados: [...base.quitados, ...suma.quitados],
    fichaAntes: base.fichaAntes,
    ficha:
      base.ficha || suma.ficha
        ? {
            campos: [...new Set([...(base.ficha?.campos ?? []), ...(suma.ficha?.campos ?? [])])],
            despues: { ...base.ficha?.despues, ...suma.ficha?.despues },
          }
        : null,
    observacion: base.observacion ?? suma.observacion,
    cambios: [...base.cambios, ...suma.cambios],
  };
}
