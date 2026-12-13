import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { CobrosService } from '../../../api/generated/api/cobros.service';
import { Cobro } from '../../../api/generated/model/cobro';

/**
 * Los cobros de una persona, para el aviso en vivo de la ficha. Aparte de `PersonApi` por el mismo
 * motivo que `TurnosDePersonaApi`: no sumar al bundle inicial.
 */
@Injectable({ providedIn: 'root' })
export class CobrosDePersonaApi {
  private readonly cobros = inject(CobrosService);

  listar(consultorioId: number, personaId: number): Observable<readonly Cobro[]> {
    return this.cobros.cobrosDeLaPersona({ consultorioId, personaId });
  }
}
