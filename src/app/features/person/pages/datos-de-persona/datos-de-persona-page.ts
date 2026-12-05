import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import { edadDePersona } from '../../../../core/models/cabecera-de-persona';
import { PERMISO_PACIENTE_MANAGE } from '../../../../core/models/permisos';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { Icono } from '../../../../shared/components/icono/icono';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { DatosAdministrativosDeHistoria } from '../../components/datos-administrativos-de-historia/datos-administrativos-de-historia';
import { documentoEnUnaLinea, personaInactiva } from '../../models/etiquetas-de-person';
import { fechaEnPalabras } from '../../models/etiquetas-de-ficha';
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
  styleUrl: '../../person.css',
})
export class DatosDePersonaPage {
  private readonly api = inject(PersonApi);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly tenantContext = inject(TenantContextStore);

  readonly personaId = input.required<string>();
  protected readonly personaIdNumerico = computed(() => Number(this.personaId()));

  protected readonly permisoManage = PERMISO_PACIENTE_MANAGE;
  protected readonly documentoEnUnaLinea = documentoEnUnaLinea;
  protected readonly personaInactiva = personaInactiva;

  protected readonly persona = signal<PersonaResponse | null>(null);
  protected readonly error = signal<string | null>(null);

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
      next: (persona) => this.persona.set(persona),
      error: (e: unknown) => this.error.set(traducirErrorPersona(e).mensaje),
    });
  }
}
