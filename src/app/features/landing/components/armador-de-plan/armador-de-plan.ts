import { HttpContext } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import { SIN_AVISO_DE_SERVICIO } from '../../../../core/interceptors/error.interceptor';
import { OpcionChip } from '../../../../shared/components/chips/chips';
import { Icono, type NombreDeIcono } from '../../../../shared/components/icono/icono';
import { Segmentado } from '../../../../shared/components/segmentado/segmentado';
import {
  CantidadDeSedes,
  ConIa,
  PLANES,
  ServiciosElegidos,
  recomendarPlan,
} from '../../models/armador-de-plan';
import { EleccionDelArmador } from '../../models/eleccion-del-armador';
import {
  MESES_DEL_ARMADOR,
  PLANES_DE_LA_MATRIZ,
  cotizar,
  formatearDolares,
  formatearPesos,
  matrizDePrecios,
} from '../../models/precios-del-armador';
import { RUTA_COMPRAR, seleccionEnLaDireccion } from '../../models/compra-directa';
import { RUTA_PRUEBA } from '../../models/rutas-de-landing';

/**
 * Armador de la sección de planes: tres preguntas y el plan que corresponde con lo que incluye.
 * Los precios se leen una vez de `/public/precios`; si no llegan, el armador se ve sin montos. No
 * envía nada: sólo orienta antes de pedir la prueba.
 */
@Component({
  selector: 'app-armador-de-plan',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Segmentado, Icono, RouterLink],
  templateUrl: './armador-de-plan.html',
  styleUrl: './armador-de-plan.css',
})
export class ArmadorDePlan {
  protected readonly opcionesDeSedes: readonly OpcionChip[] = [
    { valor: 'una', etiqueta: '1 sede' },
    { valor: 'hasta-tres', etiqueta: '2 o 3' },
    { valor: 'mas-de-tres', etiqueta: 'Más de 3' },
  ];
  protected readonly opcionesDeServicios: readonly OpcionChip[] = [
    { valor: 'kinesiologia', etiqueta: 'Kinesiología' },
    { valor: 'actividades', etiqueta: 'Actividades' },
    { valor: 'ambos', etiqueta: 'Los dos' },
  ];
  protected readonly opcionesDeIa: readonly OpcionChip[] = [
    { valor: 'si', etiqueta: 'Sí, sumala' },
    { valor: 'no', etiqueta: 'Por ahora no' },
  ];

  /** La elección vive en la página: el formulario del pedido de prueba la usa para precargarse. */
  protected readonly eleccion = inject(EleccionDelArmador);

  protected readonly opcionesDeMeses: readonly OpcionChip[] = MESES_DEL_ARMADOR.map((m) => ({
    valor: String(m),
    etiqueta: m === 1 ? '1 mes' : `${m} meses`,
  }));
  protected readonly meses = signal(1);
  private readonly precios = signal<PreciosVigentesResponse | null>(null);

  protected readonly planes = PLANES;
  protected readonly rutaPrueba = RUTA_PRUEBA;
  protected readonly rutaComprar = RUTA_COMPRAR;

  /** Lo elegido viaja a /prueba en la dirección: el pedido no lo vuelve a preguntar. */
  protected readonly eleccionEnLaDireccion = computed(() => ({
    sedes: this.eleccion.sedes(),
    servicios: this.eleccion.servicios(),
    ia: this.eleccion.ia(),
  }));

  protected readonly recomendacion = computed(() =>
    recomendarPlan({
      sedes: this.eleccion.sedes(),
      servicios: this.eleccion.servicios(),
      ia: this.eleccion.ia(),
    }),
  );

  /** Null si no hay precios cargados o falló la lectura: nada se muestra. */
  protected readonly cotizacion = computed(() =>
    cotizar(
      this.precios(),
      this.recomendacion().plan.codigo,
      this.eleccion.servicios(),
      this.eleccion.ia(),
      this.meses(),
    ),
  );
  protected readonly mensualTexto = computed(() => {
    const c = this.cotizacion();
    return c === null ? null : formatearDolares(c.mensual);
  });
  protected readonly totalTexto = computed(() => {
    const c = this.cotizacion();
    return c === null ? null : formatearDolares(c.total);
  });
  /** "≈ $ …" por mes y en total; `null` si la plataforma no cargó el tipo de cambio. */
  protected readonly mensualEnPesos = computed(() => {
    const c = this.cotizacion();
    return c?.mensualArs == null ? null : formatearPesos(c.mensualArs);
  });
  protected readonly totalEnPesos = computed(() => {
    const c = this.cotizacion();
    return c?.totalArs == null ? null : formatearPesos(c.totalArs);
  });

  /**
   * Lo elegido para `/comprar` (plan, servicios, IA y meses; nada de la persona), o `null` si el
   * servidor no admite el pago en línea (`pagoEnLinea`) o no hay precios ni tipo de cambio vigente:
   * entonces "Comprar ahora" no aparece.
   */
  protected readonly compraEnLaDireccion = computed(() =>
    this.precios()?.pagoEnLinea !== true || this.cotizacion()?.totalArs == null
      ? null
      : seleccionEnLaDireccion({
          plan: this.recomendacion().plan.codigo,
          servicios: this.eleccion.servicios(),
          ia: this.eleccion.ia(),
          meses: this.meses(),
        }),
  );

  /** La matriz de precios en US$: `null` si no hay precios y la tabla no se muestra. */
  protected readonly matriz = computed(() => {
    const m = matrizDePrecios(this.precios());
    return m === null
      ? null
      : {
          filas: m.filas.map((f) => ({
            etiqueta: f.etiqueta,
            montos: f.montos.map((x) => (x === null ? null : formatearDolares(x))),
          })),
          ia: m.ia === null ? null : formatearDolares(m.ia),
        };
  });
  /** Icono de cada tope de la tarjeta del plan: sedes, profesionales y pacientes. */
  protected readonly iconoDeTope: readonly NombreDeIcono[] = ['sede', 'perfil', 'pacientes'];
  protected readonly columnasDeLaMatriz = PLANES.filter((p) =>
    PLANES_DE_LA_MATRIZ.includes(p.codigo),
  );

  constructor() {
    inject(PagosService)
      // Un 503 no levanta el aviso global en la landing: el armador se ve sin montos y listo.
      .getPreciosPublicos('body', false, {
        context: new HttpContext().set(SIN_AVISO_DE_SERVICIO, true),
      })
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (p) => this.precios.set(p), error: () => this.precios.set(null) });
  }

  protected elegirMeses(valor: string | null): void {
    if (valor !== null) {
      this.meses.set(Number(valor));
    }
  }

  protected elegirSedes(valor: string | null): void {
    if (valor !== null) {
      this.eleccion.sedes.set(valor as CantidadDeSedes);
    }
  }

  protected elegirServicios(valor: string | null): void {
    if (valor !== null) {
      this.eleccion.servicios.set(valor as ServiciosElegidos);
    }
  }

  protected elegirIa(valor: string | null): void {
    if (valor !== null) {
      this.eleccion.ia.set(valor as ConIa);
    }
  }
}
