import { DOCUMENT } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import {
  CompraDirectaRequest,
  CompraDirectaRequestAdicionalesEnum,
  CompraDirectaRequestServiciosEnum,
} from '../../../../api/generated/model/compra-directa-request';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import {
  AkineHttpError,
  SIN_AVISO_DE_SERVICIO,
} from '../../../../core/interceptors/error.interceptor';
import {
  MENSAJE_TERMINOS_CAMBIARON,
  esRechazoDeTerminos,
  leerTerminosVigentes,
} from '../../../../core/models/terminos-vigentes';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Icono } from '../../../../shared/components/icono/icono';
import { TerminosDelAlta } from '../../../../shared/components/terminos-del-alta/terminos-del-alta';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { crearEsperaPorLimite } from '../../../../shared/utils/espera-por-limite';
import { esInitPointDeMercadoPago } from '../../../../shared/utils/init-point-de-mercado-pago';
import { textoRequerido } from '../../../../shared/validators/texto-requerido';
import { PieDeLanding } from '../../components/pie-de-landing/pie-de-landing';
import {
  CodigoDePlan,
  ConIa,
  PLANES,
  ServiciosElegidos,
  TOPES_EN_UNA_LINEA,
  planPorCodigo,
} from '../../models/armador-de-plan';
import {
  SeleccionDeCompra,
  adicionalesDeLaIa,
  almacenDeLaCompra,
  leerSeleccion,
  recordarSeleccion,
  seleccionEnLaDireccion,
} from '../../models/compra-directa';
import {
  CODIGO_EN_EL_BACKEND,
  MESES_DEL_ARMADOR,
  cotizar,
  formatearDolares,
  formatearPesos,
} from '../../models/precios-del-armador';
import { RUTA_PRUEBA } from '../../models/rutas-de-landing';

/**
 * Campos del formulario que el backend puede marcar en un 400 (se llaman igual en el cuerpo), en el
 * orden en que se enfoca el primero.
 */
const CAMPOS = [
  'nombre',
  'apellido',
  'email',
  'telefono',
  'nombreCentro',
  'ciudad',
  'provincia',
] as const;
type Campo = (typeof CAMPOS)[number];
/** El backend marca `zonaHoraria`; en pantalla es la provincia, que la define. */
const campoDelFormulario = (campo: string): Campo | undefined =>
  campo === 'zonaHoraria' ? 'provincia' : CAMPOS.find((c) => c === campo);

const MENSAJE_RED =
  'No pudimos conectarnos con AKINE. Revisá tu conexión y volvé a intentar: tus datos siguen acá.';

/** Provincia por defecto: la de la mayoría de los centros. */
export const PROVINCIA_POR_DEFECTO = 'cordoba';

interface Provincia {
  readonly valor: string;
  readonly etiqueta: string;
  readonly zona: string;
}

/**
 * Las provincias con su zona horaria IANA (la del tzdb que cubre cada una). La persona elige la
 * provincia, que entiende; al backend viaja la zona, que es lo que usa el centro para su agenda.
 */
const PROVINCIAS: readonly Provincia[] = [
  { valor: 'buenos-aires', etiqueta: 'Buenos Aires', zona: 'America/Argentina/Buenos_Aires' },
  { valor: 'caba', etiqueta: 'Ciudad de Buenos Aires', zona: 'America/Argentina/Buenos_Aires' },
  { valor: 'catamarca', etiqueta: 'Catamarca', zona: 'America/Argentina/Catamarca' },
  { valor: 'chaco', etiqueta: 'Chaco', zona: 'America/Argentina/Cordoba' },
  { valor: 'chubut', etiqueta: 'Chubut', zona: 'America/Argentina/Catamarca' },
  { valor: 'cordoba', etiqueta: 'Córdoba', zona: 'America/Argentina/Cordoba' },
  { valor: 'corrientes', etiqueta: 'Corrientes', zona: 'America/Argentina/Cordoba' },
  { valor: 'entre-rios', etiqueta: 'Entre Ríos', zona: 'America/Argentina/Cordoba' },
  { valor: 'formosa', etiqueta: 'Formosa', zona: 'America/Argentina/Cordoba' },
  { valor: 'jujuy', etiqueta: 'Jujuy', zona: 'America/Argentina/Jujuy' },
  { valor: 'la-pampa', etiqueta: 'La Pampa', zona: 'America/Argentina/Salta' },
  { valor: 'la-rioja', etiqueta: 'La Rioja', zona: 'America/Argentina/La_Rioja' },
  { valor: 'mendoza', etiqueta: 'Mendoza', zona: 'America/Argentina/Mendoza' },
  { valor: 'misiones', etiqueta: 'Misiones', zona: 'America/Argentina/Cordoba' },
  { valor: 'neuquen', etiqueta: 'Neuquén', zona: 'America/Argentina/Salta' },
  { valor: 'rio-negro', etiqueta: 'Río Negro', zona: 'America/Argentina/Salta' },
  { valor: 'salta', etiqueta: 'Salta', zona: 'America/Argentina/Salta' },
  { valor: 'san-juan', etiqueta: 'San Juan', zona: 'America/Argentina/San_Juan' },
  { valor: 'san-luis', etiqueta: 'San Luis', zona: 'America/Argentina/San_Luis' },
  { valor: 'santa-cruz', etiqueta: 'Santa Cruz', zona: 'America/Argentina/Rio_Gallegos' },
  { valor: 'santa-fe', etiqueta: 'Santa Fe', zona: 'America/Argentina/Cordoba' },
  {
    valor: 'santiago-del-estero',
    etiqueta: 'Santiago del Estero',
    zona: 'America/Argentina/Cordoba',
  },
  { valor: 'tierra-del-fuego', etiqueta: 'Tierra del Fuego', zona: 'America/Argentina/Ushuaia' },
  { valor: 'tucuman', etiqueta: 'Tucumán', zona: 'America/Argentina/Tucuman' },
];

const zonaDeLaProvincia = (provincia: string): string =>
  PROVINCIAS.find((p) => p.valor === provincia)?.zona ?? 'America/Argentina/Cordoba';

/** Una opción de los grupos del resumen: valor, nombre y un dato chico (precio o descuento). */
const AYUDA_DE_IA: Record<ConIa, string | null> = {
  no: null,
  propia:
    'Usás la API key de tu proveedor (Anthropic u OpenAI compatible); el consumo lo pagás vos.',
  integrada: 'Usás la IA de AKINE, sin configurar nada.',
};

interface OpcionDeCompra<T extends string> {
  readonly valor: T;
  readonly nombre: string;
  readonly detalle?: string;
}

const OPCIONES_DE_SERVICIOS: readonly OpcionDeCompra<ServiciosElegidos>[] = [
  { valor: 'kinesiologia', nombre: 'Kinesiología' },
  { valor: 'actividades', nombre: 'Actividades' },
  { valor: 'ambos', nombre: 'Ambos' },
];

type Estado =
  | { readonly tipo: 'editando' }
  | { readonly tipo: 'pagando' }
  | { readonly tipo: 'error'; readonly titulo: string; readonly mensaje: string }
  | { readonly tipo: 'no-disponible' };

/**
 * Compra directa desde la landing, en `/comprar` (tramo B, `AKINE-compra-directa.md` §5): el plan
 * llega armado en la dirección (`?plan=…&servicios=…&ia=…&meses=…`) y todo se puede cambiar acá,
 * y con los datos de la persona y del centro se pasa a pagar a Mercado Pago. El servidor cotiza: el
 * total de la pantalla es orientativo y el cuerpo no lleva montos.
 *
 * <p><b>Idempotencia.</b> Una clave por intento: se reusa si el mismo pedido se reenvía después de un
 * corte de red, y se genera otra si cambió algún dato (misma clave con otro cuerpo es 409).
 *
 * <p><b>Campo trampa.</b> `sitioWeb` no lo ve ni lo alcanza una persona; si viene lleno el servidor
 * responde igual y no crea nada.
 */
@Component({
  selector: 'app-comprar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, Alerta, Icono, TerminosDelAlta, PieDeLanding],
  templateUrl: './comprar.html',
  styleUrls: ['../../landing-comun.css', '../prueba/prueba.css', './comprar.css'],
})
export class Comprar {
  private readonly pagos = inject(PagosService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly documento = inject(DOCUMENT);

  protected readonly rutaPrueba = RUTA_PRUEBA;
  protected readonly provincias = PROVINCIAS;
  protected readonly opcionesDeServicios = OPCIONES_DE_SERVICIOS;

  private readonly parametros = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly seleccion = signal<SeleccionDeCompra>(
    leerSeleccion((clave) => this.parametros.get(clave)),
  );
  protected readonly plan = computed(() => planPorCodigo(this.seleccion().plan));
  protected readonly topesDelPlan = computed(() => TOPES_EN_UNA_LINEA[this.seleccion().plan]);

  /** `undefined` mientras se leen los precios; `null` si no llegaron. */
  private readonly precios = signal<PreciosVigentesResponse | null | undefined>(undefined);
  protected readonly cargandoPrecios = computed(() => this.precios() === undefined);

  /** Cada plan con su precio mensual para los servicios y la IA elegidos. */
  protected readonly opcionesDePlan = computed((): readonly OpcionDeCompra<CodigoDePlan>[] => {
    const precios = this.precios();
    const s = this.seleccion();
    return PLANES.map((p) => {
      const c = precios ? cotizar(precios, p.codigo, s.servicios, s.ia, 1) : null;
      return {
        valor: p.codigo,
        nombre: p.nombre,
        detalle: c ? `${formatearDolares(c.mensual)}/mes` : undefined,
      };
    });
  });

  /** Sin IA, con la key del centro o integrada, con lo que suma cada una por mes. */
  protected readonly opcionesDeIa = computed((): readonly OpcionDeCompra<ConIa>[] => {
    const precios = this.precios();
    const s = this.seleccion();
    const sin = precios ? cotizar(precios, s.plan, s.servicios, 'no', 1) : null;
    const suma = (ia: ConIa): string | undefined => {
      const con = precios ? cotizar(precios, s.plan, s.servicios, ia, 1) : null;
      return sin && con && con.mensual > sin.mensual
        ? `+${formatearDolares(con.mensual - sin.mensual)}/mes`
        : undefined;
    };
    return [
      { valor: 'no', nombre: 'Sin IA' },
      { valor: 'propia', nombre: 'Tu key', detalle: suma('propia') },
      { valor: 'integrada', nombre: 'Integrada', detalle: suma('integrada') },
    ];
  });

  /** Qué significa un nivel de IA: en el globo de la opción y para el lector de pantalla. */
  protected ayudaDeIa(ia: ConIa): string | null {
    return AYUDA_DE_IA[ia];
  }

  /** Los meses con el descuento que corresponde a cada uno. */
  protected readonly opcionesDeMeses = computed((): readonly OpcionDeCompra<string>[] => {
    const precios = this.precios();
    const s = this.seleccion();
    return MESES_DEL_ARMADOR.map((m) => {
      const c = precios ? cotizar(precios, s.plan, s.servicios, s.ia, m) : null;
      return {
        valor: String(m),
        nombre: m === 1 ? '1 mes' : `${m} meses`,
        detalle: c && c.porcentajeDescuento > 0 ? `−${c.porcentajeDescuento} %` : undefined,
      };
    });
  });

  /** Sin precios o sin tipo de cambio no se puede comprar: el total en pesos es lo que se cobra. */
  protected readonly cotizacion = computed(() => {
    const precios = this.precios();
    if (precios === undefined) return null;
    const s = this.seleccion();
    const c = cotizar(precios, s.plan, s.servicios, s.ia, s.meses);
    return c === null || c.totalArs === null
      ? null
      : {
          mensual: formatearDolares(c.mensual),
          total: formatearDolares(c.total),
          totalArs: formatearPesos(c.totalArs),
          descuento: c.porcentajeDescuento,
        };
  });

  protected readonly formulario = inject(FormBuilder).nonNullable.group({
    nombre: ['', [textoRequerido, Validators.maxLength(100)]],
    apellido: ['', [textoRequerido, Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    telefono: ['', [Validators.maxLength(40)]],
    nombreCentro: ['', [textoRequerido, Validators.maxLength(150)]],
    ciudad: ['', [Validators.maxLength(100)]],
    provincia: [PROVINCIA_POR_DEFECTO, [Validators.required]],
    sitioWeb: [''],
  });

  protected readonly estado = signal<Estado>({ tipo: 'editando' });
  protected readonly intentos = signal(0);
  protected readonly espera = crearEsperaPorLimite();
  protected readonly erroresDelServidor = signal<Partial<Record<Campo, string>>>({});

  protected readonly terminos = leerTerminosVigentes();
  protected readonly faltanTerminos = computed(
    () => this.terminos.faltaAceptar() && this.intentos() > 0,
  );

  protected readonly noDisponible = computed(
    () =>
      this.estado().tipo === 'no-disponible' ||
      (!this.cargandoPrecios() && this.cotizacion() === null),
  );
  protected readonly pagando = computed(() => this.estado().tipo === 'pagando');
  protected readonly bloqueado = computed(
    () =>
      this.pagando() ||
      this.espera.activa() ||
      this.terminos.impidenElAlta() ||
      this.cotizacion() === null,
  );

  private clave: string | null = null;
  private firmaDeLaClave: string | null = null;

  constructor() {
    this.pagos
      // Un 503 no levanta el aviso global: la pantalla dice que la compra no está disponible.
      .getPreciosPublicos('body', false, {
        context: new HttpContext().set(SIN_AVISO_DE_SERVICIO, true),
      })
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (p) => this.precios.set(p), error: () => this.precios.set(null) });

    for (const campo of CAMPOS) {
      this.formulario.controls[campo].valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
        if (this.erroresDelServidor()[campo] !== undefined) {
          this.erroresDelServidor.update((errores) => {
            const resto = { ...errores };
            delete resto[campo];
            return resto;
          });
        }
      });
    }

    // El router no restaura el desplazamiento: se llega desde abajo de la landing.
    afterNextRender(() => this.documento.defaultView?.scrollTo(0, 0));
  }

  /** Volver con "atrás" desde Mercado Pago restaura la página con el botón colgado en "pagando". */
  @HostListener('window:pageshow', ['$event'])
  protected alMostrarPagina(evento: PageTransitionEvent): void {
    if (evento.persisted && this.pagando()) {
      this.estado.set({ tipo: 'editando' });
    }
  }

  /** Solo para tests y diagnóstico: la clave con la que salió el último envío. */
  get claveDeIntento(): string | null {
    return this.clave;
  }

  protected elegirMeses(valor: string | null): void {
    const meses = Number(valor);
    if (!MESES_DEL_ARMADOR.includes(meses)) return;
    this.cambiar({ meses });
  }

  /** Cambia plan, servicios, IA o meses y lo deja en la dirección. */
  protected cambiar(cambio: Partial<SeleccionDeCompra>): void {
    if (this.pagando()) return;
    const actual = this.seleccion();
    const nueva = { ...actual, ...cambio };
    if (
      nueva.plan === actual.plan &&
      nueva.servicios === actual.servicios &&
      nueva.ia === actual.ia &&
      nueva.meses === actual.meses
    )
      return;
    this.seleccion.set(nueva);
    // La dirección refleja lo elegido: recargar o compartir el enlace no lo pierde.
    this.router
      .navigate([], {
        queryParams: seleccionEnLaDireccion(this.seleccion()),
        replaceUrl: true,
      })
      .catch(() => undefined);
  }

  protected mostrarError(campo: Campo): boolean {
    if (this.erroresDelServidor()[campo] !== undefined) return true;
    const control = this.formulario.controls[campo];
    return control.invalid && (control.touched || this.intentos() > 0);
  }

  protected errorDelServidor(campo: Campo): string | undefined {
    return this.erroresDelServidor()[campo];
  }

  protected pagar(): void {
    if (this.pagando()) return;
    this.intentos.update((n) => n + 1);

    if (this.formulario.invalid || this.terminos.faltaAceptar()) {
      this.formulario.markAllAsTouched();
      this.enfocarPrimerInvalido();
      return;
    }
    if (this.bloqueado()) return;

    const cuerpo = this.armarCuerpo();
    const idempotencyKey = this.claveParaEsteCuerpo(cuerpo);
    this.estado.set({ tipo: 'pagando' });

    this.pagos.comprarCentro({ idempotencyKey, compraDirectaRequest: cuerpo }).subscribe({
      next: (r) => {
        if (esInitPointDeMercadoPago(r.initPoint)) {
          recordarSeleccion(almacenDeLaCompra(this.documento.defaultView), this.seleccion());
          this.irAMercadoPago(r.initPoint);
        } else {
          this.estado.set({ tipo: 'no-disponible' });
        }
      },
      error: (e: unknown) => this.fallar(e),
    });
  }

  /** Sale de la aplicación hacia Mercado Pago (aparte, para que un test no navegue de verdad). */
  protected irAMercadoPago(url: string): void {
    this.documento.defaultView?.location.assign(url);
  }

  private armarCuerpo(): CompraDirectaRequest {
    const v = this.formulario.getRawValue();
    const s = this.seleccion();
    const opcional = (texto: string): string | undefined => texto.trim() || undefined;
    const servicios: CompraDirectaRequestServiciosEnum[] = [];
    if (s.servicios !== 'actividades')
      servicios.push(CompraDirectaRequestServiciosEnum.KINESIOLOGIA);
    if (s.servicios !== 'kinesiologia')
      servicios.push(CompraDirectaRequestServiciosEnum.ACTIVIDADES);
    // IA_PROPIA (contrato 0.218.0) todavía no está en el enum del cliente generado.
    const adicionales = adicionalesDeLaIa(s.ia) as CompraDirectaRequestAdicionalesEnum[];
    return {
      planCode: CODIGO_EN_EL_BACKEND[s.plan],
      servicios,
      adicionales,
      meses: s.meses,
      nombre: v.nombre.trim(),
      apellido: v.apellido.trim(),
      email: v.email.trim(),
      telefono: opcional(v.telefono),
      nombreCentro: v.nombreCentro.trim(),
      ciudad: opcional(v.ciudad),
      zonaHoraria: zonaDeLaProvincia(v.provincia),
      sitioWeb: v.sitioWeb,
      ...this.terminos.campos(),
    };
  }

  private claveParaEsteCuerpo(cuerpo: CompraDirectaRequest): string {
    const firma = JSON.stringify(cuerpo);
    if (this.clave === null || this.firmaDeLaClave !== firma) {
      this.clave = nuevaClaveDeIntento();
      this.firmaDeLaClave = firma;
    }
    return this.clave;
  }

  private fallar(error: unknown): void {
    const titulo = 'No pudimos pasar a pagar';
    if (!(error instanceof AkineHttpError) || error.esDeRed) {
      // Misma clave en el reintento: si el pedido llegó, el servidor no crea otro.
      this.estado.set({ tipo: 'error', titulo, mensaje: MENSAJE_RED });
      return;
    }
    if (
      error.status === 404 ||
      error.problemType === 'precio-no-definido' ||
      error.problemType === 'pago-no-disponible'
    ) {
      this.estado.set({ tipo: 'no-disponible' });
      return;
    }
    if (error.status === 429) {
      this.espera.iniciar(error.reintentarEnSegundos ?? 60);
      this.estado.set({
        tipo: 'error',
        titulo: 'Recibimos varios pedidos seguidos',
        mensaje: 'Esperá un momento y volvé a intentar. No hace falta completar todo de nuevo.',
      });
      return;
    }
    if (error.problemType === 'idempotency-key-conflict') {
      this.clave = null;
      this.firmaDeLaClave = null;
    }
    if (esRechazoDeTerminos(error)) {
      this.terminos.cargar();
      this.estado.set({ tipo: 'error', titulo, mensaje: MENSAJE_TERMINOS_CAMBIARON });
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>('#compra-terminos')?.focus(),
        { injector: this.injector },
      );
      return;
    }
    if (error.status === 400) {
      const porCampo: Partial<Record<Campo, string>> = {};
      for (const [campo, mensaje] of Object.entries(error.erroresPorCampo)) {
        const destino = campoDelFormulario(campo);
        if (destino !== undefined) porCampo[destino] = mensaje;
      }
      this.erroresDelServidor.set(porCampo);
      this.estado.set({
        tipo: 'error',
        titulo: 'Revisá los datos',
        mensaje:
          error.mensajeSinCampos((c) => campoDelFormulario(c) !== undefined) ??
          error.mensajeDeCampos ??
          error.mensaje,
      });
      this.enfocarPrimerInvalido();
      return;
    }
    this.estado.set({ tipo: 'error', titulo, mensaje: error.mensaje });
  }

  private enfocarPrimerInvalido(): void {
    afterNextRender(
      () => {
        const campo = CAMPOS.find((c) => this.mostrarError(c));
        const destino =
          campo !== undefined
            ? `#compra-${campo}`
            : this.terminos.faltaAceptar()
              ? '#compra-terminos'
              : null;
        if (destino !== null) {
          this.host.nativeElement.querySelector<HTMLElement>(destino)?.focus();
        }
      },
      { injector: this.injector },
    );
  }
}
