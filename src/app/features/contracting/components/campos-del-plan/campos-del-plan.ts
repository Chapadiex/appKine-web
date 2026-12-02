import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';

import { CreatePlanCoberturaRequest } from '../../../../api/generated/model/create-plan-cobertura-request';
import { Icono } from '../../../../shared/components/icono/icono';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { textoRequerido } from '../../../../shared/validators/texto-requerido';

/** Los campos que un plan tiene en el alta y en la edición. */
interface CamposEditables {
  nombre: FormControl<string>;
  descripcion: FormControl<string>;
  vigenciaDesde: FormControl<string>;
  vigenciaHasta: FormControl<string>;
  copago: FormControl<string>;
  moneda: FormControl<string>;
  requiereAutorizacion: FormControl<boolean>;
  requiereCredencial: FormControl<boolean>;
}

/** La edición: sin código, que es inmutable. */
export type FormularioDeEdicionDePlan = FormGroup<CamposEditables>;
/** El alta: con código. */
export type FormularioDePlan = FormGroup<CamposEditables & { codigo: FormControl<string> }>;

/** Formulario del alta de un plan: código, nombre y fecha de inicio obligatorios. */
export function formularioDeAltaDePlan(fb: FormBuilder): FormularioDePlan {
  return fb.nonNullable.group({
    codigo: ['', [textoRequerido]],
    nombre: ['', [textoRequerido]],
    descripcion: [''],
    vigenciaDesde: ['', [Validators.required]],
    vigenciaHasta: [''],
    copago: [''],
    moneda: [''],
    requiereAutorizacion: [false],
    requiereCredencial: [false],
  });
}

/**
 * Deja el alta vacía con la vigencia desde hoy: el caso abrumadoramente más frecuente es un plan
 * que empieza a ofrecerse ya.
 */
export function reiniciarAltaDePlan(grupo: FormularioDePlan, hoy: string): void {
  grupo.reset({
    codigo: '',
    nombre: '',
    descripcion: '',
    vigenciaDesde: hoy,
    vigenciaHasta: '',
    copago: '',
    moneda: MONEDA_DEL_COPAGO,
    requiereAutorizacion: false,
    requiereCredencial: false,
  });
}

/** Moneda del copago: los centros cobran en pesos, así que no se pregunta (02/12/2026). */
export const MONEDA_DEL_COPAGO = 'ARS';

/** Arma el cuerpo del alta de un plan. Con copago, la moneda es siempre pesos. */
export function cuerpoDelPlan(grupo: FormularioDePlan): CreatePlanCoberturaRequest {
  const valores = grupo.getRawValue();
  const copago = numeroDeclarado(valores.copago);
  const cuerpo: CreatePlanCoberturaRequest = {
    codigo: valores.codigo.trim(),
    nombre: valores.nombre.trim(),
    vigenciaDesde: valores.vigenciaDesde,
    requiereAutorizacion: valores.requiereAutorizacion,
    requiereCredencial: valores.requiereCredencial,
  };
  const descripcion = valores.descripcion.trim();
  if (descripcion !== '') {
    cuerpo.descripcion = descripcion;
  }
  if (valores.vigenciaHasta !== '') {
    cuerpo.vigenciaHasta = valores.vigenciaHasta;
  }
  if (copago !== null) {
    cuerpo.copago = copago;
    cuerpo.moneda = MONEDA_DEL_COPAGO;
  }
  return cuerpo;
}

/**
 * Los campos de un plan, en secciones con ícono (02/12/2026): datos, vigencia, copago y requisitos
 * como casillas. Lo usan el alta y la edición del plan y el segundo paso del alta de una obra
 * social, para que se vean igual en los tres.
 *
 * <p>Trae su propia grilla de 12 (`.grilla-campos`): un host con `display: contents` no cuenta
 * para el selector `form > .campo` de la grilla global. Los controles se enlazan con
 * `[formControl]`, sin contenedor de formulario propio. Compacto: las aclaraciones van en la
 * cabecera de cada sección o en el `title` del campo, para que el alta entre sin desplazar.
 */
@Component({
  selector: 'app-campos-del-plan',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Icono],
  styleUrl: '../../contracting.css',
  template: `
    @let g = grupo();
    @let p = prefijo();

    <div class="grilla-campos alta-compacta">
      <h3 class="formulario__seccion seccion-alta seccion-alta--primera">
        <app-icono nombre="documento" />Datos del plan
      </h3>

      @if (codigoDe(g); as codigo) {
        <div class="campo campo--2">
          <label [for]="p + '-codigo'">Código <span class="rotulo-nota">(fijo)</span></label>
          <input
            [id]="p + '-codigo'"
            type="text"
            [formControl]="codigo"
            autocomplete="off"
            title="No se puede cambiar después"
            [attr.aria-invalid]="conError(codigo) ? 'true' : null"
            [attr.aria-describedby]="conError(codigo) ? p + '-codigo-error' : null"
          />
          @if (conError(codigo)) {
            <p class="campo__error" [id]="p + '-codigo-error'" role="alert">Obligatorio.</p>
          }
        </div>
      } @else {
        <div class="campo campo--2">
          <label [for]="p + '-codigo'">Código</label>
          <input [id]="p + '-codigo'" type="text" [value]="codigoFijo()" disabled />
        </div>
      }

      <div class="campo campo--4">
        <label [for]="p + '-nombre'">Nombre</label>
        <input
          [id]="p + '-nombre'"
          type="text"
          [formControl]="g.controls.nombre"
          autocomplete="off"
          [attr.aria-invalid]="conError(g.controls.nombre) ? 'true' : null"
          [attr.aria-describedby]="conError(g.controls.nombre) ? p + '-nombre-error' : null"
        />
        @if (conError(g.controls.nombre)) {
          <p class="campo__error" [id]="p + '-nombre-error'" role="alert">Obligatorio.</p>
        }
      </div>

      <div class="campo campo--12">
        <label [for]="p + '-descripcion'">Descripción (opcional)</label>
        <input
          [id]="p + '-descripcion'"
          type="text"
          [formControl]="g.controls.descripcion"
          autocomplete="off"
        />
      </div>

      <h3 class="formulario__seccion seccion-alta">
        <app-icono nombre="calendario" />Vigencia y copago
        <span class="seccion-alta__nota">· el fin es inclusivo</span>
      </h3>

      <div class="campo campo--2">
        <label [for]="p + '-desde'">Desde</label>
        <input
          [id]="p + '-desde'"
          type="date"
          [formControl]="g.controls.vigenciaDesde"
          [attr.aria-invalid]="conError(g.controls.vigenciaDesde) ? 'true' : null"
          [attr.aria-describedby]="conError(g.controls.vigenciaDesde) ? p + '-desde-error' : null"
        />
        @if (conError(g.controls.vigenciaDesde)) {
          <p class="campo__error" [id]="p + '-desde-error'" role="alert">Obligatoria.</p>
        }
      </div>

      <div class="campo campo--2">
        <label [for]="p + '-hasta'">Hasta (opcional)</label>
        <input
          [id]="p + '-hasta'"
          type="date"
          [formControl]="g.controls.vigenciaHasta"
          title="Inclusivo: ese día el plan todavía se ofrece. Vacío, sin fin previsto."
        />
      </div>

      <div class="campo campo--2">
        <label [for]="p + '-copago'">Copago en pesos (opcional)</label>
        <input
          [id]="p + '-copago'"
          type="number"
          min="0"
          step="0.01"
          [formControl]="g.controls.copago"
          title="Vacío es sin copago declarado, que no es cero."
        />
      </div>

      <h3 class="formulario__seccion seccion-alta">
        <app-icono nombre="candado" />Requisitos
        <span class="seccion-alta__nota">· se muestran; todavía no bloquean nada</span>
      </h3>

      <div class="campo campo--3">
        <label class="requisito" [for]="p + '-autorizacion'">
          <input
            [id]="p + '-autorizacion'"
            type="checkbox"
            [formControl]="g.controls.requiereAutorizacion"
          />
          Requiere autorización previa
        </label>
      </div>

      <div class="campo campo--3">
        <label class="requisito" [for]="p + '-credencial'">
          <input
            [id]="p + '-credencial'"
            type="checkbox"
            [formControl]="g.controls.requiereCredencial"
          />
          Requiere credencial
        </label>
      </div>
    </div>
  `,
})
export class CamposDelPlan {
  readonly grupo = input.required<FormularioDePlan | FormularioDeEdicionDePlan>();
  /** Prefijo de los `id`: `alta-plan`, `editar-plan`. */
  readonly prefijo = input.required<string>();
  /** Veces que se intentó guardar: con uno o más, los errores se ven aunque no se haya tocado. */
  readonly intentos = input(0);
  /** En la edición el código no está en el formulario: se muestra deshabilitado. */
  readonly codigoFijo = input('');

  protected codigoDe(
    grupo: FormularioDePlan | FormularioDeEdicionDePlan,
  ): FormControl<string> | null {
    return 'codigo' in grupo.controls ? grupo.controls.codigo : null;
  }

  protected conError(control: FormControl<string>): boolean {
    return control.invalid && (control.touched || this.intentos() > 0);
  }
}
