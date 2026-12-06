import { DOCUMENT } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import { SIN_AVISO_DE_SERVICIO } from '../../../../core/interceptors/error.interceptor';
import { Icono } from '../../../../shared/components/icono/icono';
import { PedidoDePrueba } from '../../components/pedido-de-prueba/pedido-de-prueba';
import { PieDeLanding } from '../../components/pie-de-landing/pie-de-landing';
import {
  CantidadDeSedes,
  ConIa,
  ServiciosElegidos,
  TOPES_EN_UNA_LINEA,
  recomendarPlan,
} from '../../models/armador-de-plan';
import { leerNivelDeIa } from '../../models/compra-directa';
import { EleccionDelArmador } from '../../models/eleccion-del-armador';
import { cotizar, formatearDolares } from '../../models/precios-del-armador';

/** Una opción de los grupos de la tarjeta: valor, nombre y un dato chico. */
interface Opcion<T extends string> {
  readonly valor: T;
  readonly nombre: string;
  readonly detalle?: string;
}

const OPCIONES_DE_SEDES: readonly Opcion<CantidadDeSedes>[] = [
  { valor: 'una', nombre: '1 sede', detalle: 'Inicial' },
  { valor: 'hasta-tres', nombre: '2 o 3', detalle: 'Consultorio' },
  { valor: 'mas-de-tres', nombre: 'Más de 3', detalle: 'Centro' },
];

const OPCIONES_DE_SERVICIOS: readonly Opcion<ServiciosElegidos>[] = [
  { valor: 'kinesiologia', nombre: 'Kinesiología' },
  { valor: 'actividades', nombre: 'Actividades' },
  { valor: 'ambos', nombre: 'Ambos' },
];

const OPCIONES_DE_IA: readonly Opcion<ConIa>[] = [
  { valor: 'no', nombre: 'Sin IA' },
  {
    valor: 'propia',
    nombre: 'Tu key',
    detalle: 'Con la API key de tu proveedor; el consumo lo pagás vos.',
  },
  { valor: 'integrada', nombre: 'Integrada', detalle: 'La IA de AKINE, sin configurar nada.' },
];

const es = <T extends string>(valor: string | null, opciones: readonly Opcion<T>[]): valor is T =>
  opciones.some((opcion) => opcion.valor === valor);

/**
 * Pedir la prueba gratis, en `/prueba`. La tarjeta de la izquierda arma el plan —cuántas sedes,
 * qué servicios y qué IA— y el formulario de la derecha pide sólo los datos de la persona y
 * del centro: toda la página entra en una pantalla. Lo elegido llega de la portada en la dirección
 * (`?sedes=…&servicios=…&ia=…`), se puede cambiar acá y la dirección lo refleja; sin nada en la
 * dirección arranca con una sede, kinesiología y sin IA.
 *
 * <p>La elección vive en `EleccionDelArmador`: el formulario la lee de ahí para armar el pedido.
 */
@Component({
  selector: 'app-prueba',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icono, PedidoDePrueba, PieDeLanding],
  templateUrl: './prueba.html',
  styleUrls: ['../../landing-comun.css', './prueba.css'],
  providers: [EleccionDelArmador],
})
export class Prueba {
  protected readonly eleccion = inject(EleccionDelArmador);
  private readonly router = inject(Router);

  protected readonly opcionesDeSedes = OPCIONES_DE_SEDES;
  protected readonly opcionesDeServicios = OPCIONES_DE_SERVICIOS;
  protected readonly opcionesDeIa = OPCIONES_DE_IA;

  /** Qué trae la prueba, en la tarjeta del plan. */
  protected readonly incluye: readonly string[] = [
    'Tu centro configurado por nosotros, listo para usar.',
    '30 días con todo lo que elegiste.',
    'Al terminar elegís el plan. Nunca se borra nada.',
  ];

  /** `null` si los precios no llegaron: la tarjeta no muestra lo que cuesta después. */
  private readonly precios = signal<PreciosVigentesResponse | null>(null);

  protected readonly plan = computed(
    () =>
      recomendarPlan({
        sedes: this.eleccion.sedes(),
        servicios: this.eleccion.servicios(),
        ia: this.eleccion.ia(),
      }).plan,
  );
  protected readonly topesDelPlan = computed(() => TOPES_EN_UNA_LINEA[this.plan().codigo]);

  /** Lo que cuesta por mes cuando termina la prueba, o `null` sin precios cargados. */
  protected readonly despues = computed(() => {
    const c = cotizar(
      this.precios(),
      this.plan().codigo,
      this.eleccion.servicios(),
      this.eleccion.ia(),
      1,
    );
    return c === null ? null : formatearDolares(c.mensual);
  });

  constructor() {
    const parametros = inject(ActivatedRoute).snapshot.queryParamMap;
    const sedes = parametros.get('sedes');
    const servicios = parametros.get('servicios');
    const ia = leerNivelDeIa(parametros.get('ia'));
    if (es(sedes, OPCIONES_DE_SEDES)) this.eleccion.sedes.set(sedes);
    if (es(servicios, OPCIONES_DE_SERVICIOS)) this.eleccion.servicios.set(servicios);
    if (ia !== null) this.eleccion.ia.set(ia);

    inject(PagosService)
      // Un 503 no levanta el aviso global: la tarjeta se ve sin el precio y listo.
      .getPreciosPublicos('body', false, {
        context: new HttpContext().set(SIN_AVISO_DE_SERVICIO, true),
      })
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (p) => this.precios.set(p), error: () => this.precios.set(null) });

    // El router no restaura el desplazamiento: se llega desde abajo de la portada.
    const documento = inject(DOCUMENT);
    afterNextRender(() => documento.defaultView?.scrollTo(0, 0));
  }

  protected elegirSedes(sedes: CantidadDeSedes): void {
    this.eleccion.sedes.set(sedes);
    this.reflejarEnLaDireccion();
  }

  protected elegirServicios(servicios: ServiciosElegidos): void {
    this.eleccion.servicios.set(servicios);
    this.reflejarEnLaDireccion();
  }

  protected elegirIa(ia: ConIa): void {
    this.eleccion.ia.set(ia);
    this.reflejarEnLaDireccion();
  }

  /** La dirección refleja lo elegido: recargar o compartir el enlace no lo pierde. */
  private reflejarEnLaDireccion(): void {
    this.router
      .navigate([], {
        queryParams: {
          sedes: this.eleccion.sedes(),
          servicios: this.eleccion.servicios(),
          ia: this.eleccion.ia(),
        },
        replaceUrl: true,
      })
      .catch(() => undefined);
  }
}
