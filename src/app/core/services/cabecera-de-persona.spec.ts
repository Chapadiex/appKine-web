import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { provideApi } from '../../api/generated/provide-api';
import { PersonaResponse } from '../../api/generated/model/persona-response';
import { DatosDeCabeceraDePersona } from '../models/cabecera-de-persona';
import { cabeceraDePersona } from './cabecera-de-persona';
import { TenantContextStore } from './tenant-context.store';

const persona = (id: string, apellido: string) =>
  ({
    id,
    apellido,
    nombre: 'Ana',
    estado: 'ACTIVO',
    esPaciente: true,
  }) as unknown as PersonaResponse;

/**
 * La banda fija sigue mostrando a la persona mientras la pestana que llega la lee (09/12/2026),
 * pero nunca a otra persona, ni la de otro contexto, ni en la historia antes del motivo.
 */
describe('cabeceraDePersona: la ultima persona de la banda', () => {
  let tenant: TenantContextStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideApi('')],
    });
    tenant = TestBed.inject(TenantContextStore);
    tenant.select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 2,
      consultorioName: 'Sede',
    });
  });

  /** Una pantalla con su banda: los datos que pasa se cambian desde el test. */
  function pantalla(datos: DatosDeCabeceraDePersona) {
    const actuales = signal(datos);
    const cabecera = TestBed.runInInjectionContext(() =>
      cabeceraDePersona(
        () => actuales(),
        () => false,
      ),
    );
    TestBed.tick();
    return { actuales, cabecera };
  }

  it('la pestana que llega sin la persona todavia muestra la de la anterior', () => {
    pantalla({ personaId: '7', persona: persona('7', 'Perez'), actual: 'ficha' });

    const llega = pantalla({ personaId: '7', persona: null, actual: 'documentos' });

    expect(llega.cabecera().titulo).toBe('Perez, Ana');
  });

  it('nunca muestra a otra persona', () => {
    pantalla({ personaId: '7', persona: persona('7', 'Perez'), actual: 'ficha' });

    const otra = pantalla({ personaId: '8', persona: null, actual: 'ficha' });

    expect(otra.cabecera().titulo).toBe('Ficha de la persona');
  });

  it('elegir otro contexto la olvida', () => {
    pantalla({ personaId: '7', persona: persona('7', 'Perez'), actual: 'ficha' });
    tenant.select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Otra',
    });

    const llega = pantalla({ personaId: '7', persona: null, actual: 'datos' });

    expect(llega.cabecera().titulo).toBe('Ficha de la persona');
  });

  it('la historia clínica no la usa: no muestra a la persona antes del motivo', () => {
    pantalla({ personaId: '7', persona: persona('7', 'Perez'), actual: 'ficha' });

    const historia = pantalla({
      personaId: '7',
      persona: null,
      actual: 'historia',
      nombreAlternativo: 'Historia clínica',
      esPaciente: true,
    });

    expect(historia.cabecera().titulo).toBe('Historia clínica');
    expect(historia.cabecera().datos).toEqual([]);

    const evolucion = pantalla({
      personaId: '7',
      persona: null,
      actual: 'evolucion',
      nombreAlternativo: 'Evolución',
      esPaciente: true,
    });
    expect(evolucion.cabecera().titulo).toBe('Evolución');
    expect(evolucion.cabecera().datos).toEqual([]);
  });

  it('cuando la pantalla lee a la persona, manda lo suyo', () => {
    pantalla({ personaId: '7', persona: persona('7', 'Perez'), actual: 'ficha' });
    const llega = pantalla({ personaId: '7', persona: null, actual: 'datos' });

    llega.actuales.set({ personaId: '7', persona: persona('7', 'Gomez'), actual: 'datos' });

    expect(llega.cabecera().titulo).toBe('Gomez, Ana');
  });
});
