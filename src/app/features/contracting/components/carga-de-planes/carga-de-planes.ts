import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';

import { CreatePlanCoberturaRequest } from '../../../../api/generated/model/create-plan-cobertura-request';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { Icono } from '../../../../shared/components/icono/icono';

/**
 * Código a partir de un nombre: mayúsculas, sin tildes, guion bajo en lugar de espacios y signos,
 * hasta 64 caracteres (el tope del contrato). "Plan 210 Familiar" da PLAN_210_FAMILIAR.
 */
export function codigoDesde(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

/** Un plan agregado a la tabla, todavía sin mandar. */
interface PlanACargar {
  readonly nombre: string;
  readonly codigo: string;
  readonly requiereAutorizacion: boolean;
  readonly requiereCredencial: boolean;
}

/** Lo que el componente necesita saber de un plan que ya existe, para no repetirlo. */
export interface PlanOcupado {
  readonly codigo?: string | null;
  readonly nombre?: string | null;
}

/**
 * Carga de varios planes de una vez (02/12/2026): una fecha "vigentes desde" para todos, una fila
 * de carga (nombre y requisitos como casillas) que se agrega con "Agregar" o con
 * Enter, y una mini tabla con lo agregado. El código de cada plan sale de su nombre.
 *
 * <p>La usan el segundo paso del alta de una obra social y el alta de planes de la pantalla
 * Planes, para que se carguen igual en los dos lados. No manda nada: el padre pide los cuerpos con
 * `armar()` y los crea. Trae su propia grilla de 12, porque un host con `display: contents` no
 * cuenta para `form > .campo`.
 */
@Component({
  selector: 'app-carga-de-planes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Icono],
  styleUrl: '../../contracting.css',
  template: `
    <div class="grilla-campos alta-compacta">
      <!-- Dos renglones: el nombre; requisitos, desde, hasta y Agregar. Enter en el nombre agrega el plan a la tabla, sin mandar nada. Sin copago desde el 04/12/2026. -->
      <div class="fila-de-carga">
        <div class="campo fila-de-carga__nombre">
          <label for="alta-plan-nuevo-nombre">Nombre del plan</label>
          <input
            id="alta-plan-nuevo-nombre"
            type="text"
            autocomplete="off"
            placeholder="Plan 210"
            [formControl]="nuevo.controls.nombre"
            [attr.aria-invalid]="repetido() !== null ? 'true' : null"
            [attr.aria-describedby]="repetido() !== null ? 'alta-plan-nuevo-nombre-error' : null"
            (input)="repetido.set(null)"
            (keydown.enter)="$event.preventDefault(); agregar()"
          />
          @if (repetido(); as motivo) {
            <p class="campo__error" id="alta-plan-nuevo-nombre-error" role="alert">
              {{
                motivo === 'lista'
                  ? 'Ese plan ya está en la lista.'
                  : 'Ya hay un plan con ese nombre.'
              }}
            </p>
          }
        </div>

        <label class="requisito" for="alta-plan-nuevo-autorizacion">
          <input
            id="alta-plan-nuevo-autorizacion"
            type="checkbox"
            [formControl]="nuevo.controls.requiereAutorizacion"
          />
          Autorización
        </label>
        <label class="requisito" for="alta-plan-nuevo-credencial">
          <input
            id="alta-plan-nuevo-credencial"
            type="checkbox"
            [formControl]="nuevo.controls.requiereCredencial"
          />
          Credencial
        </label>

        <div class="campo fila-de-carga__desde">
          <label for="alta-planes-desde">Desde</label>
          <input
            id="alta-planes-desde"
            type="date"
            [formControl]="desde"
            title="Una sola fecha para todos los planes de la tabla."
          />
        </div>

        <div class="campo fila-de-carga__hasta">
          <label for="alta-planes-hasta">Hasta (opcional)</label>
          <input
            id="alta-planes-hasta"
            type="date"
            [formControl]="hasta"
            [min]="desde.value"
            [attr.aria-invalid]="hastaAntes() ? 'true' : null"
            [attr.aria-describedby]="hastaAntes() ? 'alta-planes-hasta-error' : null"
            title="Último día en que el plan se ofrece, inclusive. Vacío: sin fin."
            (input)="hastaAntes.set(false)"
          />
          @if (hastaAntes()) {
            <p class="campo__error" id="alta-planes-hasta-error" role="alert">
              No puede ser antes de "Desde".
            </p>
          }
        </div>

        <button
          type="button"
          class="boton boton--secundario fila-de-carga__agregar"
          (click)="agregar()"
        >
          <app-icono nombre="agregar" />
          Agregar
        </button>
      </div>

      <div
        class="tabla-scroll tabla-planes-a-cargar"
        tabindex="0"
        role="region"
        aria-label="Planes a cargar"
      >
        <table class="tabla">
          <caption class="visualmente-oculto">
            Planes que se van a dar de alta.
          </caption>
          <thead>
            <tr>
              <th scope="col">Plan</th>
              <th scope="col">Código</th>
              <th scope="col">Requisitos</th>
              <th scope="col"><span class="visualmente-oculto">Quitar</span></th>
            </tr>
          </thead>
          <tbody>
            @for (plan of planes(); track plan.codigo; let i = $index) {
              <tr>
                <th scope="row">{{ plan.nombre }}</th>
                <td>{{ plan.codigo }}</td>
                <td>{{ requisitosDe(plan) }}</td>
                <td class="tabla__acciones">
                  <button
                    type="button"
                    class="boton boton--secundario boton--chico"
                    [attr.aria-label]="'Quitar ' + plan.nombre"
                    title="Quitar"
                    (click)="quitar(i)"
                  >
                    <app-icono nombre="papelera" />
                  </button>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="tabla-planes-a-cargar__vacia">{{ textoVacio() }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class CargaDePlanes {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly formBuilder = inject(FormBuilder);

  /** Planes que ya existen: un nombre o código igual no entra a la tabla. */
  readonly ocupados = input<readonly PlanOcupado[]>([]);
  /** Lo que dice la tabla vacía. */
  readonly textoVacio = input('Todavía no agregaste planes.');

  /** Una sola vigencia para todos, desde hoy: el caso normal es que empiecen juntos y ya. */
  readonly desde = new FormControl(inject(DiaDeLaSede).hoy(), { nonNullable: true });
  /** Fin opcional, el mismo para todos; vacío por defecto: sin fin previsto. */
  readonly hasta = new FormControl('', { nonNullable: true });
  /** La fecha "hasta" quedó antes de "desde" al intentar dar de alta. */
  protected readonly hastaAntes = signal(false);
  protected readonly nuevo = this.formBuilder.nonNullable.group({
    nombre: [''],
    requiereAutorizacion: [false],
    requiereCredencial: [false],
  });
  protected readonly planes = signal<readonly PlanACargar[]>([]);
  /** Por qué no entró el último nombre: ya está en la tabla o ya existe un plan así. */
  protected readonly repetido = signal<'lista' | 'existente' | null>(null);

  readonly cantidad = computed(() => this.planes().length);

  /**
   * Pasa la fila de carga a la tabla. Sin nombre no hace nada; con un nombre repetido lo marca y
   * devuelve `false`.
   */
  agregar(): boolean {
    const valores = this.nuevo.getRawValue();
    const nombre = valores.nombre.trim();
    if (nombre === '') {
      return true;
    }
    const codigo = codigoDesde(nombre);
    const igual = (otro: PlanOcupado) =>
      otro.codigo === codigo || (otro.nombre ?? '').trim().toLowerCase() === nombre.toLowerCase();
    const motivo = this.planes().some(igual)
      ? 'lista'
      : this.ocupados().some(igual)
        ? 'existente'
        : null;
    this.repetido.set(motivo);
    if (motivo !== null) {
      this.enfocar();
      return false;
    }
    this.planes.update((planes) => [
      ...planes,
      {
        nombre,
        codigo,
        requiereAutorizacion: valores.requiereAutorizacion,
        requiereCredencial: valores.requiereCredencial,
      },
    ]);
    this.nuevo.reset();
    this.enfocar();
    return true;
  }

  /**
   * Los cuerpos listos para crear, en orden. Un nombre escrito y sin agregar cuenta: es lo que la
   * persona espera al tocar "Dar de alta". `null` si la fila no entró o falta la vigencia.
   */
  armar(): CreatePlanCoberturaRequest[] | null {
    if (!this.agregar()) {
      return null;
    }
    const desde = this.desde.value;
    if (this.planes().length > 0 && desde === '') {
      this.host.nativeElement.querySelector<HTMLElement>('#alta-planes-desde')?.focus();
      return null;
    }
    const hasta = this.hasta.value;
    // Mismo formato YYYY-MM-DD: comparar los textos alcanza. "Hasta" igual a "desde" vale un día.
    if (this.planes().length > 0 && hasta !== '' && hasta < desde) {
      this.hastaAntes.set(true);
      this.host.nativeElement.querySelector<HTMLElement>('#alta-planes-hasta')?.focus();
      return null;
    }
    return this.planes().map((plan) => ({
      codigo: plan.codigo,
      nombre: plan.nombre,
      vigenciaDesde: desde,
      ...(hasta === '' ? {} : { vigenciaHasta: hasta }),
      requiereAutorizacion: plan.requiereAutorizacion,
      requiereCredencial: plan.requiereCredencial,
    }));
  }

  /** Saca de la tabla un plan ya creado, para que un reintento no lo mande dos veces. */
  quitarCreado(codigo: string): void {
    this.planes.update((planes) => planes.filter((plan) => plan.codigo !== codigo));
  }

  enfocar(): void {
    this.host.nativeElement.querySelector<HTMLElement>('#alta-plan-nuevo-nombre')?.focus();
  }

  protected quitar(indice: number): void {
    this.planes.update((planes) => planes.filter((_, i) => i !== indice));
  }

  protected requisitosDe(plan: PlanACargar): string {
    const requisitos = [
      plan.requiereAutorizacion ? 'Autorización' : null,
      plan.requiereCredencial ? 'Credencial' : null,
    ].filter((texto) => texto !== null);
    return requisitos.length === 0 ? 'Ninguno' : requisitos.join(' y ');
  }
}
