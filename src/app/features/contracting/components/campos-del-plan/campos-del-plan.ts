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
    moneda: '',
    requiereAutorizacion: false,
    requiereCredencial: false,
  });
}

/** El cuerpo del alta, o qué campo corregir. */
export type ResultadoDelPlan =
  | { readonly cuerpo: CreatePlanCoberturaRequest }
  | { readonly error: string; readonly campo: string };

/**
 * Arma el cuerpo del alta de un plan. Copago y moneda van los dos o ninguno: se valida antes de
 * mandar para poder señalar el campo; el backend lo rechaza igual con un `400`.
 */
export function cuerpoDelPlan(grupo: FormularioDePlan, prefijo: string): ResultadoDelPlan {
  const valores = grupo.getRawValue();
  const copago = numeroDeclarado(valores.copago);
  const moneda = valores.moneda.trim().toUpperCase();
  if ((copago !== null) !== (moneda !== '')) {
    return {
      error:
        'El copago y su moneda van juntos o no va ninguno: un importe sin moneda no es un ' +
        'importe. Completá los dos, o dejá los dos vacíos para no declarar copago.',
      campo: `#${prefijo}-${copago === null ? 'copago' : 'moneda'}`,
    };
  }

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
    cuerpo.moneda = moneda;
  }
  return { cuerpo };
}

/**
 * Los campos de un plan, en secciones con ícono (02/12/2026): datos, vigencia, copago y requisitos
 * como interruptores. Lo usan el alta y la edición del plan y el segundo paso del alta de una obra
 * social, para que se vean igual en los tres.
 *
 * <p>Trae su propia grilla de 12 (`.grilla-campos`): un host con `display: contents` no cuenta
 * para el selector `form > .campo` de la grilla global. Los controles se enlazan con `[formControl]`, sin contenedor de formulario propio.
 */
@Component({
  selector: 'app-campos-del-plan',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Icono],
  styleUrl: '../../contracting.css',
  template: `
    @let g = grupo();
    @let p = prefijo();

    <div class="grilla-campos">
      <h3 class="formulario__seccion seccion-alta seccion-alta--primera">
        <app-icono nombre="documento" />Datos del plan
      </h3>

      @if (codigoDe(g); as codigo) {
        <div class="campo campo--2">
          <label [for]="p + '-codigo'">Código</label>
          <input
            [id]="p + '-codigo'"
            type="text"
            [formControl]="codigo"
            autocomplete="off"
            [attr.aria-invalid]="conError(codigo) ? 'true' : null"
            [attr.aria-describedby]="
              conError(codigo) ? p + '-codigo-error ' + p + '-codigo-ayuda' : p + '-codigo-ayuda'
            "
          />
          @if (conError(codigo)) {
            <p class="campo__error" [id]="p + '-codigo-error'" role="alert">
              El código es obligatorio.
            </p>
          }
          <p class="ayuda ayuda--fija" [id]="p + '-codigo-ayuda'">No se puede cambiar después.</p>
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
          <p class="campo__error" [id]="p + '-nombre-error'" role="alert">
            El nombre es obligatorio.
          </p>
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

      <h3 class="formulario__seccion seccion-alta"><app-icono nombre="calendario" />Vigencia</h3>

      <div class="campo campo--3">
        <label [for]="p + '-desde'">Desde</label>
        <input
          [id]="p + '-desde'"
          type="date"
          [formControl]="g.controls.vigenciaDesde"
          [attr.aria-invalid]="conError(g.controls.vigenciaDesde) ? 'true' : null"
          [attr.aria-describedby]="conError(g.controls.vigenciaDesde) ? p + '-desde-error' : null"
        />
        @if (conError(g.controls.vigenciaDesde)) {
          <p class="campo__error" [id]="p + '-desde-error'" role="alert">
            La fecha de inicio es obligatoria.
          </p>
        }
      </div>

      <div class="campo campo--3">
        <label [for]="p + '-hasta'">Hasta (opcional)</label>
        <input
          [id]="p + '-hasta'"
          type="date"
          [formControl]="g.controls.vigenciaHasta"
          [attr.aria-describedby]="p + '-vigencia-ayuda'"
        />
      </div>
      <p class="ayuda seccion-alta__ayuda" [id]="p + '-vigencia-ayuda'">
        El fin es inclusivo: ese día el plan todavía se ofrece. Vacío, sin fin previsto.
      </p>

      <h3 class="formulario__seccion seccion-alta"><app-icono nombre="economia" />Copago</h3>

      <div class="campo campo--3">
        <label [for]="p + '-copago'">Importe (opcional)</label>
        <input
          [id]="p + '-copago'"
          type="number"
          min="0"
          step="0.01"
          [formControl]="g.controls.copago"
          [attr.aria-describedby]="p + '-copago-ayuda'"
        />
      </div>

      <div class="campo campo--3">
        <label [for]="p + '-moneda'">Moneda</label>
        <input
          [id]="p + '-moneda'"
          type="text"
          maxlength="3"
          [formControl]="g.controls.moneda"
          autocomplete="off"
          placeholder="ARS"
          [attr.aria-describedby]="p + '-copago-ayuda'"
        />
      </div>
      <p class="ayuda seccion-alta__ayuda" [id]="p + '-copago-ayuda'">
        Importe y moneda van juntos o no va ninguno. Vacío es sin copago declarado, que no es cero.
      </p>

      <h3 class="formulario__seccion seccion-alta"><app-icono nombre="candado" />Requisitos</h3>

      <label class="requisito" [for]="p + '-autorizacion'">
        <span class="requisito__textos">
          <span class="requisito__titulo">Requiere autorización previa</span>
          <span class="requisito__detalle"
            >La obra social aprueba la práctica antes de atender.</span
          >
        </span>
        <input
          [id]="p + '-autorizacion'"
          type="checkbox"
          role="switch"
          [formControl]="g.controls.requiereAutorizacion"
        />
      </label>

      <label class="requisito" [for]="p + '-credencial'">
        <span class="requisito__textos">
          <span class="requisito__titulo">Requiere credencial</span>
          <span class="requisito__detalle">El paciente presenta la credencial del plan.</span>
        </span>
        <input
          [id]="p + '-credencial'"
          type="checkbox"
          role="switch"
          [formControl]="g.controls.requiereCredencial"
        />
      </label>
      <p class="ayuda seccion-alta__ayuda">
        Los requisitos se guardan y se muestran; todavía no bloquean nada.
      </p>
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
