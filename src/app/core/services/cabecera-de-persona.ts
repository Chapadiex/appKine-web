import { Injectable, Signal, computed, effect, inject, signal, untracked } from '@angular/core';

import type { ModeloDeCabeceraDeFicha } from '../../shared/components/cabecera-de-ficha/cabecera-de-ficha-vista';
import { PersonaResponse } from '../../api/generated/model/persona-response';
import {
  DatosDeCabeceraDePersona,
  migasDePersona,
  modeloDeCabeceraDePersona,
} from '../models/cabecera-de-persona';
import { ContratacionStore } from './contratacion.store';
import { PermissionsStore } from './permissions.store';
import { publicarMigas } from './migas.store';
import { TenantContextStore } from './tenant-context.store';

/**
 * La ultima persona que mostro la banda (09/12/2026). La pantalla que llega a otra pestana todavia
 * no leyo a la persona, y la banda fija se vaciaria hasta que lo haga: "Ficha de la persona", sin
 * documento y sin las pestanas de paciente. Con esto sigue mostrando a la misma persona mientras.
 *
 * <p>Solo la ficha del padron (`persona`), y solo para el mismo `personaId` y la misma epoca de
 * contexto: elegir otra sede u otra organizacion la invalida. La historia clinica y la evolucion no
 * la usan: no muestran a la persona antes del motivo declarado.
 */
@Injectable({ providedIn: 'root' })
export class UltimaPersonaDeCabecera {
  readonly ultima = signal<{
    readonly personaId: string;
    readonly epoca: number;
    readonly persona: PersonaResponse;
  } | null>(null);
}

/**
 * La banda de la persona como signal, para `<app-cabecera-de-ficha [modelo]="cabecera()">`.
 *
 * <p>Se llama en el contexto de inyeccion de la pagina (un campo o el constructor). Pide los
 * permisos si todavia no estan, y la lista de pestanas se rehace cuando terminan de cargar: sin
 * eso una pantalla abierta por URL mostraria la banda sin las pestanas que dependen de permisos.
 *
 * <p>Publica tambien la ruta de navegacion de la barra superior ("Padrón / Pérez, Ana / …"): la
 * pantalla que tiene banda de persona no publica migas propias, las pasa en `masMigas`.
 */
export function cabeceraDePersona(
  datos: () => DatosDeCabeceraDePersona,
  publicar: () => boolean = () => true,
): Signal<ModeloDeCabeceraDeFicha> {
  const permisos = inject(PermissionsStore);
  const contratacion = inject(ContratacionStore);
  const memoria = inject(UltimaPersonaDeCabecera).ultima;
  const epoca = inject(TenantContextStore).contextEpoch;

  // Lo que la pantalla sabe, o la ultima persona de la banda si es la misma y todavia no la leyo.
  const completos = computed((): DatosDeCabeceraDePersona => {
    const propios = datos();
    if (
      propios.persona !== null ||
      propios.actual === 'historia' ||
      propios.actual === 'evolucion'
    ) {
      return propios;
    }
    const ultima = memoria();
    if (ultima === null || ultima.personaId !== propios.personaId || ultima.epoca !== epoca()) {
      return propios;
    }
    return { ...propios, persona: ultima.persona };
  });
  effect(() => {
    const { personaId, persona } = datos();
    // La epoca sin seguirla: si no, cambiar de contexto volveria a sellar a esta persona, leida
    // con el contexto anterior, con la epoca nueva.
    if (persona === null) {
      return;
    }
    untracked(() => {
      const ultima = memoria();
      if (ultima?.persona !== persona || ultima.epoca !== epoca()) {
        memoria.set({ personaId, epoca: epoca(), persona });
      }
    });
  });
  effect(() => {
    if (!permisos.cargados()) {
      permisos.asegurarCargados();
    }
  });
  publicarMigas(() => {
    if (!publicar()) {
      return null;
    }
    permisos.permisos();
    return migasDePersona(completos(), (permiso) => permisos.tiene(permiso));
  });
  return computed(() => {
    permisos.permisos();
    return modeloDeCabeceraDePersona(
      completos(),
      (permiso) => permisos.tiene(permiso),
      (servicio) => contratacion.tiene(servicio) || contratacion.enLectura(servicio),
    );
  });
}
