import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';

import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import { edadDePersona } from '../../../../core/models/cabecera-de-persona';
import { PERMISO_PACIENTE_MANAGE } from '../../../../core/models/permisos';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { CoberturaResponse } from '../../../../api/generated/model/cobertura-response';
import { CoberturasApi } from '../../services/coberturas-api';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { Icono } from '../../../../shared/components/icono/icono';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { DatosAdministrativosDeHistoria } from '../../components/datos-administrativos-de-historia/datos-administrativos-de-historia';
import { documentoEnUnaLinea, personaInactiva } from '../../models/etiquetas-de-person';
import { fechaEnPalabras } from '../../models/etiquetas-de-ficha';
import {
  CoberturaDelResumen,
  SECCION_COBERTURAS,
  coberturaDelResumen,
} from '../../models/etiquetas-de-cobertura';
import { traducirErrorPersona } from '../../models/person-errors';
import { PersonApi } from '../../services/person-api';

/**
 * Pestaña "Datos" de la persona (05/12/2026): lo administrativo completo, los datos administrativos
 * de la historia clínica y el acceso al portal. Salieron del resumen, que ahora sólo dice lo que hay
 * que mirar; acá está todo, con lo que falta dicho como "Sin cargar".
 *
 * <p>Editar no se repite acá: lleva al panel del padrón (`/pacientes?editar=<id>`), que es el único
 * formulario de la persona.
 */
@Component({
  selector: 'app-datos-de-persona-page',
  imports: [
    Alerta,
    CabeceraDeFicha,
    DatosAdministrativosDeHistoria,
    Icono,
    PermisoDirective,
    RouterLink,
  ],
  templateUrl: './datos-de-persona-page.html',
  styleUrls: ['../../person.css', './datos-de-persona-page.css'],
})
export class DatosDePersonaPage {
  private readonly api = inject(PersonApi);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly coberturasApi = inject(CoberturasApi);

  /**
   * El número de afiliado completo (05/12/2026). El resumen del 360 lo trae enmascarado; el
   * mostrador lo necesita entero para validar con la obra social, así que se lee de las coberturas
   * del paciente, como en su pestaña. Si no se puede (sin permiso, no es paciente), queda el
   * enmascarado.
   */
  protected readonly afiliadoCompleto = signal<string | null>(null);

  private leerAfiliado(personaId: number): void {
    this.afiliadoCompleto.set(null);
    this.coberturasApi
      .listar(personaId, 'ACTIVA', this.diaDeLaSede.hoy())
      .pipe(catchError(() => of([] as CoberturaResponse[])))
      .subscribe((lista) => {
        const principal = lista.find((c) => c.principal) ?? lista[0];
        this.afiliadoCompleto.set(principal?.numeroAfiliado || null);
      });
  }
  private readonly tenantContext = inject(TenantContextStore);

  readonly personaId = input.required<string>();
  protected readonly personaIdNumerico = computed(() => Number(this.personaId()));

  protected readonly permisoManage = PERMISO_PACIENTE_MANAGE;
  protected readonly documentoEnUnaLinea = documentoEnUnaLinea;
  protected readonly personaInactiva = personaInactiva;

  protected readonly persona = signal<PersonaResponse | null>(null);
  protected readonly error = signal<string | null>(null);

  /**
   * Las coberturas vigentes, del resumen del 360 (05/12/2026). `null` mientras se leen; `'oculta'`
   * si el resumen las omite por permisos o no se pudo leer: la tarjeta no aparece y las
   * observaciones toman todo el ancho.
   */
  protected readonly coberturas = signal<readonly CoberturaDelResumen[] | 'oculta' | null>(null);
  protected readonly coberturaPrincipal = computed(() => {
    const lista = this.coberturas();
    return Array.isArray(lista) ? (lista.find((c) => c.principal) ?? lista[0] ?? null) : null;
  });
  protected readonly otrasCoberturas = computed(() => {
    const lista = this.coberturas();
    return Array.isArray(lista) ? Math.max(0, lista.length - 1) : 0;
  });

  protected readonly cabecera = cabeceraDePersona(() => ({
    personaId: this.personaId(),
    persona: this.persona(),
    actual: 'datos',
    masMigas: [{ etiqueta: 'Datos' }],
  }));

  constructor() {
    effect(() => {
      this.personaId();
      this.tenantContext.contextEpoch();
      untracked(() => this.cargar());
    });
  }

  protected edad(persona: PersonaResponse): string | null {
    return edadDePersona(persona);
  }

  protected fecha(valor: string | undefined): string {
    return fechaEnPalabras(valor, this.diaDeLaSede.zona());
  }

  protected cargar(): void {
    this.error.set(null);
    this.api.ver(this.personaIdNumerico()).subscribe({
      next: (persona) => {
        this.persona.set(persona);
        if (persona.esPaciente) {
          this.leerAfiliado(this.personaIdNumerico());
        }
      },
      error: (e: unknown) => this.error.set(traducirErrorPersona(e).mensaje),
    });
    this.coberturas.set(null);
    this.api
      .resumen(this.personaIdNumerico())
      .pipe(catchError(() => of(null)))
      .subscribe((resumen) => {
        const seccion = resumen?.secciones?.find((s) => s.seccion === SECCION_COBERTURAS);
        this.coberturas.set(
          seccion ? (seccion.hitos ?? []).map((hito) => coberturaDelResumen(hito)) : 'oculta',
        );
      });
  }
}
