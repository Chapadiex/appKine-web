import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, of, switchMap } from 'rxjs';

import { CoberturasDelPacienteService } from '../../../api/generated/api/coberturas-del-paciente.service';
import { FinanciadoresYPlanesService } from '../../../api/generated/api/financiadores-y-planes.service';
import { PersonasService } from '../../../api/generated/api/personas.service';
import { CreateCoberturaRequestTipoEnum } from '../../../api/generated/model/create-cobertura-request';
import { CreatePersonaRequest } from '../../../api/generated/model/create-persona-request';
import { FinanciadorResponse } from '../../../api/generated/model/financiador-response';
import { PersonaResponse } from '../../../api/generated/model/persona-response';
import { PlanCoberturaResponse } from '../../../api/generated/model/plan-cobertura-response';
import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../core/services/avisos.store';
import { ContratacionStore } from '../../../core/services/contratacion.store';
import { DiaDeLaSede } from '../../../core/services/dia-de-la-sede';
import {
  TIPOS_DE_DOCUMENTO,
  documentoEnUnaLinea,
  etiquetaDePerfil,
  etiquetaDeTipoDocumento,
  nombreCompleto,
} from '../../utils/etiquetas-de-person';
import { fechaDeNacimientoPosible } from '../../utils/fecha-de-nacimiento';
import { textoRequerido } from '../../validators/texto-requerido';
import { Alerta } from '../alerta/alerta';
import { Icono } from '../icono/icono';

/** Lo que se tipeó en un buscador antes de pedir el alta: se precarga para no volver a pedirlo. */
export interface PrecargaDeAlta {
  readonly apellido?: string;
  readonly nombre?: string;
  readonly numeroDocumento?: string;
}

type Causa = 'posible-duplicado' | 'documento-en-uso' | 'otro';

/**
 * El alta de una persona como paciente (08/12/2026). Es UNA sola pantalla para el padrón y para la
 * reserva de un turno: mismos campos, misma obra social, mismos rechazos. Antes la reserva tenía
 * su propio formulario corto (DNI y teléfono obligatorios, sin obra social) y la misma persona se
 * daba de alta distinto según dónde estuviera el mostrador.
 *
 * <p>Persona y Paciente siguen siendo dos cosas (RN-M07-005): se crea la persona y en seguida se le
 * activa el perfil; con obra social, después se le agrega la cobertura principal. Si un paso
 * posterior falla la persona ya existe: no se deshace, se avisa y se emite igual.
 *
 * <p>Usa el cliente generado y no las fachadas de `person` porque lo consumen dos features y una no
 * importa de otra (ADR-0004).
 */
@Component({
  selector: 'app-alta-de-paciente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, Icono, ReactiveFormsModule, RouterLink],
  templateUrl: './alta-de-paciente.html',
  styleUrl: './alta-de-paciente.css',
})
export class AltaDePaciente implements OnInit {
  private readonly personas = inject(PersonasService);
  private readonly coberturas = inject(CoberturasDelPacienteService);
  private readonly catalogo = inject(FinanciadoresYPlanesService);
  private readonly avisos = inject(AvisosStore);
  private readonly contratacion = inject(ContratacionStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly formBuilder = inject(FormBuilder);

  readonly precarga = input<PrecargaDeAlta | null>(null);
  /** Motivo con que se activa el perfil de paciente; queda en la auditoría. */
  readonly motivo = input('Alta de paciente');
  /**
   * Con `true`, ante un documento repetido o un posible duplicado se ofrece "Usar esta persona"
   * (emite `existente`) en lugar del enlace a su ficha: en la reserva no se sale del panel.
   */
  readonly elegirExistente = input(false);

  /** La persona ya registrada y, salvo aviso, como paciente. */
  readonly creada = output<PersonaResponse>();
  readonly existente = output<PersonaResponse>();
  readonly cancelar = output<void>();

  protected readonly tiposDeDocumento = TIPOS_DE_DOCUMENTO;
  protected readonly etiquetaDeTipoDocumento = etiquetaDeTipoDocumento;
  protected readonly nombreCompleto = nombreCompleto;
  protected readonly documentoEnUnaLinea = documentoEnUnaLinea;
  protected readonly etiquetaDePerfil = etiquetaDePerfil;

  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly causaAccion = signal<Causa | null>(null);
  protected readonly candidatos = signal<readonly PersonaResponse[]>([]);
  protected readonly duenioDelDocumento = signal<PersonaResponse | null>(null);
  protected readonly topeDePacientes = signal<{ tope: number; uso: number } | null>(null);
  protected readonly financiadores = signal<readonly FinanciadorResponse[] | null>(null);
  protected readonly planes = signal<readonly PlanCoberturaResponse[]>([]);

  protected readonly formulario = this.formBuilder.nonNullable.group(
    {
      // Sólo apellido y nombre son obligatorios: una persona sin DNI es un caso real.
      apellido: ['', [textoRequerido]],
      nombre: ['', [textoRequerido]],
      tipoDocumento: ['DNI'],
      numeroDocumento: [''],
      fechaNacimiento: ['', [fechaDeNacimientoPosible]],
      email: ['', [Validators.email]],
      telefono: [''],
      notas: [''],
    },
    { validators: documentoCompleto },
  );

  protected readonly cobertura = this.formBuilder.nonNullable.group({
    financiadorId: [''],
    planId: [''],
    numeroAfiliado: [''],
    vigenciaDesde: [''],
    vigenciaHasta: [''],
  });

  ngOnInit(): void {
    const p = this.precarga();
    if (p) {
      this.formulario.patchValue({
        apellido: p.apellido ?? '',
        nombre: p.nombre ?? '',
        numeroDocumento: p.numeroDocumento ?? '',
      });
    }
    this.cobertura.reset({ vigenciaDesde: this.diaDeLaSede.hoy() });
    this.verificarTopeDePacientes();
    this.catalogo
      .listFinanciadores({ estado: 'ACTIVO' })
      .pipe(catchError(() => of([] as FinanciadorResponse[])))
      .subscribe((lista) => this.financiadores.set(lista));
  }

  /** Todo alta queda como paciente: con el plan lleno no se deja enviar (el servidor rechaza igual). */
  private verificarTopeDePacientes(): void {
    const tope = this.contratacion.contratacion()?.maxPacientes;
    if (tope === undefined || tope === null) {
      return;
    }
    this.personas
      .buscarPersonas({ estado: 'ACTIVO', perfil: 'CON_PERFIL', page: 0, size: 1 })
      .pipe(catchError(() => of(null)))
      .subscribe((pagina) => {
        const uso = pagina?.totalElements;
        this.topeDePacientes.set(uso !== undefined && uso >= tope ? { tope, uso } : null);
      });
  }

  protected mostrarError(campo: keyof typeof this.formulario.controls): boolean {
    const control = this.formulario.controls[campo];
    return control.invalid && (control.touched || control.dirty);
  }

  protected faltaTipoDeDocumento(): boolean {
    const numero = this.formulario.controls.numeroDocumento;
    return this.formulario.hasError('tipoDocumentoFaltante') && (numero.touched || numero.dirty);
  }

  protected faltaPlan(): boolean {
    const c = this.cobertura.controls;
    return c.financiadorId.value !== '' && c.planId.value === '' && c.planId.touched;
  }

  protected fechasInvertidas(): boolean {
    const v = this.cobertura.getRawValue();
    return v.vigenciaDesde !== '' && v.vigenciaHasta !== '' && v.vigenciaHasta < v.vigenciaDesde;
  }

  protected alElegirFinanciador(valor: string): void {
    this.cobertura.patchValue({ financiadorId: valor, planId: '' });
    this.planes.set([]);
    if (valor === '') {
      return;
    }
    this.catalogo
      .listPlanesDeCobertura({
        financiadorId: Number(valor),
        estado: 'ACTIVO',
        fecha: this.diaDeLaSede.hoy(),
      })
      .pipe(catchError(() => of([] as PlanCoberturaResponse[])))
      .subscribe((planes) => {
        this.planes.set(planes);
        if (planes.length === 1 && planes[0].id !== undefined) {
          this.cobertura.patchValue({ planId: String(planes[0].id) });
        }
      });
  }

  protected descartarCandidatos(): void {
    this.limpiarAvisos();
  }

  /** `confirmando`: el operador miró los candidatos y declara que es otra persona. */
  protected enviar(confirmando = false): void {
    if (this.topeDePacientes() !== null || this.enviando()) {
      return;
    }
    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      return;
    }
    const elegida = this.coberturaElegida();
    if (elegida === 'incompleta') {
      return;
    }

    const v = this.formulario.getRawValue();
    const numero = v.numeroDocumento.trim();
    const cuerpo: CreatePersonaRequest = {
      apellido: v.apellido.trim(),
      nombre: v.nombre.trim(),
      // Tipo y número viajan juntos o no viajan.
      tipoDocumento:
        numero === '' || v.tipoDocumento === ''
          ? undefined
          : (v.tipoDocumento as CreatePersonaRequest['tipoDocumento']),
      numeroDocumento: vacioEsUndefined(numero),
      fechaNacimiento: vacioEsUndefined(v.fechaNacimiento),
      email: vacioEsUndefined(v.email),
      telefono: vacioEsUndefined(v.telefono),
      notas: vacioEsUndefined(v.notas),
      confirmaPosibleDuplicado: confirmando ? true : undefined,
    };

    this.enviando.set(true);
    this.limpiarAvisos();
    this.personas.crearPersona({ createPersonaRequest: cuerpo }).subscribe({
      next: (creada) => this.activar(creada, elegida),
      error: (error: unknown) => this.fallo(error),
    });
  }

  private activar(
    creada: PersonaResponse,
    elegida: { planId: number; afiliado: string; desde: string; hasta: string } | null,
  ): void {
    const id = creada.id as number;
    const motivo = elegida === null ? this.motivo() : 'Alta con obra social o prepaga';
    let paciente = creada;
    this.personas
      .activarPerfilPaciente({ personaId: id, activarPerfilPacienteRequest: { motivo } })
      .pipe(
        switchMap((activada) => {
          paciente = activada;
          return elegida === null
            ? of(null)
            : this.coberturas.createCoberturaDePaciente({
                personaId: id,
                createCoberturaRequest: {
                  tipo: CreateCoberturaRequestTipoEnum.FINANCIADA,
                  planId: elegida.planId,
                  numeroAfiliado: elegida.afiliado === '' ? undefined : elegida.afiliado,
                  principal: true,
                  vigenciaDesde: elegida.desde,
                  vigenciaHasta: elegida.hasta === '' ? undefined : elegida.hasta,
                },
              });
        }),
      )
      .subscribe({
        next: () => {
          this.enviando.set(false);
          this.avisos.exito(
            elegida === null ? 'Paciente registrado' : 'Paciente registrado con su obra social',
            { descripcion: `${nombreCompleto(creada)} ya es paciente.` },
          );
          this.creada.emit(paciente);
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          this.avisos.advertencia(
            paciente.esPaciente
              ? 'La persona quedó registrada, pero no su obra social'
              : 'La persona quedó registrada, pero no como paciente',
            { descripcion: mensajeDe(error) },
          );
          this.creada.emit(paciente);
        },
      });
  }

  private coberturaElegida():
    { planId: number; afiliado: string; desde: string; hasta: string } | null | 'incompleta' {
    const v = this.cobertura.getRawValue();
    if (v.financiadorId === '') {
      return null;
    }
    if (v.planId === '' || this.fechasInvertidas()) {
      this.cobertura.controls.planId.markAsTouched();
      return 'incompleta';
    }
    return {
      planId: Number(v.planId),
      afiliado: v.numeroAfiliado.trim(),
      desde: v.vigenciaDesde || this.diaDeLaSede.hoy(),
      hasta: v.vigenciaHasta,
    };
  }

  private limpiarAvisos(): void {
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.candidatos.set([]);
    this.duenioDelDocumento.set(null);
  }

  /** Traduce el rechazo y, si trae fichas involucradas, las resuelve para mostrarlas por nombre. */
  private fallo(error: unknown): void {
    this.enviando.set(false);
    this.errorAccion.set(mensajeDe(error));
    if (!(error instanceof AkineHttpError)) {
      this.causaAccion.set('otro');
      return;
    }
    if (error.problemType === 'persona-posible-duplicado') {
      this.causaAccion.set('posible-duplicado');
      const crudo = error.extension('candidatos');
      const ids = Array.isArray(crudo)
        ? crudo.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
        : [];
      if (ids.length > 0) {
        forkJoin(
          ids.map((personaId) =>
            this.personas.verPersona({ personaId }).pipe(catchError(() => of(null))),
          ),
        ).subscribe((fichas) =>
          this.candidatos.set(fichas.filter((f): f is PersonaResponse => f !== null)),
        );
      }
      return;
    }
    if (error.problemType === 'persona-documento-taken') {
      this.causaAccion.set('documento-en-uso');
      const id = error.numeroDeExtension('personaExistenteId');
      if (id !== null) {
        this.personas
          .verPersona({ personaId: id })
          .pipe(catchError(() => of(null)))
          .subscribe((ficha) => this.duenioDelDocumento.set(ficha));
      }
      return;
    }
    this.causaAccion.set('otro');
  }
}

const MENSAJE_GENERICO = 'No pudimos completar la operación. Volvé a intentar en un momento.';

const MENSAJES: Partial<Record<string, string>> = {
  'persona-documento-taken':
    'Ya hay una persona registrada con ese documento en esta organización.',
  'persona-posible-duplicado':
    'No creamos la ficha todavía: hay personas registradas que coinciden en el nombre completo o ' +
    'en el teléfono. Si es una de ellas, usala; si es otra persona, confirmalo y la damos de alta.',
  'plan-limit-exceeded':
    'Tu plan no permite más pacientes activos. Para sumar más necesitás cambiar a un plan mayor.',
  'plan-no-seleccionable':
    'Ese plan no se puede elegir para la fecha en que la cobertura empieza a valer.',
};

function mensajeDe(error: unknown): string {
  if (!(error instanceof AkineHttpError)) {
    return MENSAJE_GENERICO;
  }
  if (error.esDeRed) {
    return 'No se pudo contactar al servidor. Revisá tu conexión y volvé a intentar.';
  }
  const propio = error.problemType ? MENSAJES[error.problemType] : undefined;
  return propio ?? (error.problem === null ? MENSAJE_GENERICO : error.mensaje);
}

/** Un número sin tipo no se puede mandar: el backend lo leería como "documento ya registrado". */
function documentoCompleto(grupo: AbstractControl): ValidationErrors | null {
  const tipo: unknown = grupo.get('tipoDocumento')?.value;
  const numero: unknown = grupo.get('numeroDocumento')?.value;
  return typeof numero === 'string' && numero.trim() !== '' && !tipo
    ? { tipoDocumentoFaltante: true }
    : null;
}

/** `''` significa "no lo mandes", no "mandalo vacío". */
function vacioEsUndefined(valor: string): string | undefined {
  const limpio = valor.trim();
  return limpio === '' ? undefined : limpio;
}
