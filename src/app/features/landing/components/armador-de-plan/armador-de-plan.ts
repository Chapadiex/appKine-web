import { HttpContext } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import { ContratacionService } from '../../../../api/generated/api/contratacion.service';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import { SIN_AVISO_DE_SERVICIO } from '../../../../core/interceptors/error.interceptor';
import { OpcionChip } from '../../../../shared/components/chips/chips';
import { Icono } from '../../../../shared/components/icono/icono';
import { Segmentado } from '../../../../shared/components/segmentado/segmentado';
import {
  CantidadDeSedes,
  ConIa,
  PLANES,
  ServiciosElegidos,
  recomendarPlan,
} from '../../models/armador-de-plan';
import { EleccionDelArmador } from '../../models/eleccion-del-armador';
import { MESES_DEL_ARMADOR, cotizar, formatearPesos } from '../../models/precios-del-armador';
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
    return c === null ? null : formatearPesos(c.mensual);
  });
  protected readonly totalTexto = computed(() => {
    const c = this.cotizacion();
    return c === null ? null : formatearPesos(c.total);
  });

  constructor() {
    inject(ContratacionService)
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
