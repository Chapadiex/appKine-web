import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../api/generated/provide-api';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { PermissionsStore } from '../../../core/services/permissions.store';
import { TenantContextStore } from '../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../core/testing/axe';
import {
  EVOLUCION_LUCAS,
  EVOLUCION_MARTA,
  PERSONA_LUCAS,
  PERSONA_MARTA,
} from '../evolucion/pruebas/datos-de-prueba';
import { ResumenClinicoDelPaciente } from './resumen-clinico-del-paciente';

const PERSONA = 12;
const HISTORIA = `/api/v1/historias-clinicas/por-persona/${PERSONA}`;
const SIN_RELACION = {
  type: 'https://akine.app/problems/justificacion-de-acceso-requerida',
  status: 403,
  detail: 'Hace falta declarar el motivo del acceso.',
  requiereJustificacion: true,
};

describe('ResumenClinicoDelPaciente', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ResumenClinicoDelPaciente],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
  });

  afterEach(() => {
    http
      .match((r) => r.url.endsWith('/me/permissions'))
      .forEach((r) => r.flush({ permissions: [] }));
    http.verify();
  });

  async function montar(
    entradas: Record<string, unknown> = {},
  ): Promise<ComponentFixture<ResumenClinicoDelPaciente>> {
    const fixture = TestBed.createComponent(ResumenClinicoDelPaciente);
    fixture.componentRef.setInput('personaId', PERSONA);
    fixture.componentRef.setInput('urlDelResumen', `/pacientes/${PERSONA}`);
    for (const [clave, valor] of Object.entries(entradas)) {
      fixture.componentRef.setInput(clave, valor);
    }
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const raiz = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
  const texto = (f: ComponentFixture<unknown>) => (raiz(f).textContent ?? '').replace(/\s+/g, ' ');

  async function conDatos(
    persona = PERSONA_MARTA,
    evolucion = EVOLUCION_MARTA,
    entradas: Record<string, unknown> = {},
    antecedentes: unknown[] = [],
  ): Promise<ComponentFixture<ResumenClinicoDelPaciente>> {
    const fixture = await montar(entradas);
    http.expectOne(HISTORIA).flush({ id: persona.historiaClinicaId, antecedentes });
    await estabilizar(fixture);
    http
      .expectOne(`/api/v1/consultorios/3/historias/${persona.historiaClinicaId}/evolucion`)
      .flush(persona);
    await estabilizar(fixture);
    http.expectOne(`/api/v1/consultorios/3/casos/${evolucion.casoId}/evolucion`).flush(evolucion);
    http.expectOne(`/api/v1/consultorios/3/casos/${evolucion.casoId}/actividades`).flush([]);
    await estabilizar(fixture);
    return fixture;
  }

  it('mientras lee dice que está cargando', async () => {
    const fixture = await montar();
    expect(texto(fixture)).toContain('Cargando el resumen clínico…');
    http.expectOne(HISTORIA).flush({ id: 90 });
    http.expectOne('/api/v1/consultorios/3/historias/90/evolucion').flush({ casos: [] });
  });

  it('paciente con 4 casos: el caso en tratamiento con sus cifras y las demás tarjetas', async () => {
    const fixture = await conDatos(
      PERSONA_MARTA,
      EVOLUCION_MARTA,
      {
        financiador: 'OSDE',
        avisosExtra: [
          {
            texto: 'Credencial vencida el 01/12',
            requiereAccion: true,
            ruta: ['/pacientes', PERSONA, 'coberturas'],
          },
        ],
      },
      [{ tipo: 'QUIRURGICO', descripcion: 'apendicectomía', anio: 2012 }],
    );
    const html = raiz(fixture);
    const titulo = html.querySelector('#resumen-caso-titulo')!;
    expect(titulo.textContent?.replace(/\s+/g, ' ').trim()).toBe('En tratamiento Rodilla derecha');
    const enlace = html.querySelector<HTMLAnchorElement>('a[href$="/casos/40"]')!;
    expect(enlace.textContent?.trim()).toBe('Abrir el caso');
    const t = texto(fixture);
    expect(t).toContain('Caso 4 · desde 05/10/2026 · Lic. Gómez');
    const cifras = Array.from(html.querySelectorAll('.resumen__cifra')).map((c) =>
      Array.from(c.children)
        .map((hijo) => (hijo.textContent ?? '').trim())
        .join(' ')
        .trim(),
    );
    expect(cifras).toEqual([
      'Sesiones del plan 13 de 16 Quedan 3',
      'Dolor (0–10) 7 → 3',
      'Meta · Subir escaleras 6 de 10 Empezó en 3',
    ]);
    expect(t).toContain('Última sesión, 07/12:');
    expect(t).toContain('Cubre OSDE');
    expect(t).not.toContain('autorización: ');
    // Dolor con su tendencia.
    expect(html.querySelector('app-tendencia-mini svg')).not.toBeNull();
    // «Para hoy»: sin la sesión del plan ni el turno, y con el aviso de la ficha al final.
    const hoy = html.querySelector('app-para-hoy-del-resumen')!;
    const renglones = Array.from(hoy.querySelectorAll('li')).map((li) => li.textContent);
    expect(renglones.at(-1)).toContain('Credencial vencida el 01/12');
    expect(hoy.textContent).not.toContain('Sesión 13 de 16');
    expect(hoy.textContent).not.toContain('Turno hoy');
    expect(hoy.textContent).toContain('Perímetro de rodilla medida hace 3 sesiones');
    // Antecedentes y casos anteriores (los 2 primeros y «+1»).
    expect(html.querySelector('app-antecedentes-del-resumen')!.textContent).toContain(
      'apendicectomía (2012)',
    );
    const casos = html.querySelector('app-casos-anteriores-del-resumen')!;
    expect(casos.textContent).toContain('Hombro izquierdo');
    expect(casos.textContent).toContain('+1');
  });

  it('paciente con un solo caso: sin casos anteriores ni cobertura', async () => {
    const fixture = await conDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
    const t = texto(fixture);
    expect(t).toContain('Tobillo izquierdo');
    expect(t).not.toContain('Cubre');
    expect(raiz(fixture).querySelector('app-casos-anteriores-del-resumen li')).toBeNull();
  });

  it('paciente con 6 casos: los anteriores son 5 y el botón dice +3', async () => {
    const cerrados = [1, 2, 3, 4, 5].map((n) => ({
      casoId: 100 + n,
      numeroCaso: n,
      estado: 'CERRADO',
      problema: `Zona ${n}`,
      abiertoEn: `2024-0${n}-01`,
      cerradoEn: `2024-0${n}-20`,
      motivoCierre: 'Alta: objetivos cumplidos',
      sesiones: 6,
    }));
    const persona = {
      historiaClinicaId: 90,
      casos: [PERSONA_MARTA.casos![0], ...cerrados],
    };
    const fixture = await conDatos(persona, EVOLUCION_MARTA);
    const casos = raiz(fixture).querySelector('app-casos-anteriores-del-resumen')!;
    expect(casos.textContent).toContain('Zona 5');
    expect(casos.textContent).toContain('Zona 4');
    expect(casos.textContent).not.toContain('Zona 3');
    expect(casos.textContent).toContain('+3');
  });

  it('el turno es una línea dentro del caso y «Ver el turno» lo abre', async () => {
    const alVerElTurno = vi.fn();
    const fixture = await conDatos(PERSONA_MARTA, EVOLUCION_MARTA, {
      turno: { tipo: 'turno', rotulo: 'Próximo turno', cuando: 'Jue 17/12 · 15:30' },
      alVerElTurno,
    });
    const linea = raiz(fixture).querySelector('.resumen__caso app-linea-de-turno')!;
    expect(linea.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Próximo turno: jue 17/12 · 15:30 · Ver el turno',
    );
    linea.querySelector('button')!.click();
    expect(alVerElTurno).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('turno', {
      tipo: 'turno',
      rotulo: 'Turno de hoy',
      cuando: 'Hoy · 15:30',
    });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Turno de hoy: 15:30');

    fixture.componentRef.setInput('turno', { tipo: 'sin-turno' });
    await estabilizar(fixture);
    expect(raiz(fixture).querySelector('app-linea-de-turno p')?.textContent?.trim()).toBe(
      'Sin turno próximo',
    );

    fixture.componentRef.setInput('turno', undefined);
    await estabilizar(fixture);
    expect(raiz(fixture).querySelector('app-linea-de-turno p')).toBeNull();
  });

  it('lo vacío no ocupa una tarjeta: sin antecedentes, los casos anteriores van a todo el ancho', async () => {
    const fixture = await conDatos(PERSONA_MARTA, EVOLUCION_MARTA);
    expect(raiz(fixture).querySelector('app-antecedentes-del-resumen')).toBeNull();
    const casos = raiz(fixture).querySelector('app-casos-anteriores-del-resumen')!;
    expect(casos.classList).toContain('ancho-completo');
    expect(raiz(fixture).querySelector('.resumen__linea-vacia')).toBeNull();
  });

  it('con antecedentes y casos anteriores, cada uno a media pantalla', async () => {
    const fixture = await conDatos(PERSONA_MARTA, EVOLUCION_MARTA, {}, [
      { tipo: 'QUIRURGICO', descripcion: 'apendicectomía', anio: 2012 },
    ]);
    expect(raiz(fixture).querySelector('app-antecedentes-del-resumen')?.classList).toContain(
      'ancho-mitad',
    );
    expect(raiz(fixture).querySelector('app-casos-anteriores-del-resumen')?.classList).toContain(
      'ancho-mitad',
    );
  });

  it('sin caso, sin pendientes, sin antecedentes ni casos anteriores: una tarjeta y una línea', async () => {
    vi.spyOn(TestBed.inject(PermissionsStore), 'tiene').mockImplementation(
      (permiso) => permiso === 'hc:write',
    );
    const fixture = await montar({ turno: { tipo: 'sin-turno' } });
    http.expectOne(HISTORIA).flush({ id: 90 });
    await estabilizar(fixture);
    http.expectOne('/api/v1/consultorios/3/historias/90/evolucion').flush({ casos: [] });
    await estabilizar(fixture);
    const caso = raiz(fixture).querySelector('.resumen__caso')!;
    expect(caso.classList).toContain('ancho-completo');
    expect(caso.textContent).toContain('Sin turno próximo');
    expect(raiz(fixture).querySelector('app-para-hoy-del-resumen')).toBeNull();
    expect(raiz(fixture).querySelectorAll('.tarjeta')).toHaveLength(1);
    const linea = raiz(fixture).querySelector('.resumen__linea-vacia')!;
    expect(linea.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Sin antecedentes ni casos anteriores · Agregar antecedente',
    );
  });

  it('sin caso abierto lo dice y, con permiso de escritura, ofrece abrir uno en la historia', async () => {
    vi.spyOn(TestBed.inject(PermissionsStore), 'tiene').mockImplementation(
      (permiso) => permiso === 'hc:write',
    );
    const fixture = await montar();
    http.expectOne(HISTORIA).flush({ id: 90 });
    await estabilizar(fixture);
    http
      .expectOne('/api/v1/consultorios/3/historias/90/evolucion')
      .flush({ historiaClinicaId: 90, casos: PERSONA_MARTA.casos!.slice(1) });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Sin caso en tratamiento');
    const abrir = raiz(fixture).querySelector<HTMLAnchorElement>('.resumen__caso a')!;
    expect(abrir.textContent?.trim()).toBe('Abrir un caso');
    expect(abrir.getAttribute('href')).toBe(`/historia-clinica/personas/${PERSONA}`);
  });

  it('sin caso abierto y sin permiso de escritura no ofrece abrir uno', async () => {
    const fixture = await montar();
    http.expectOne(HISTORIA).flush({ id: 90 });
    await estabilizar(fixture);
    http.expectOne('/api/v1/consultorios/3/historias/90/evolucion').flush({ casos: [] });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Sin caso en tratamiento');
    expect(raiz(fixture).querySelector('.resumen__caso a')).toBeNull();
  });

  it('si el servidor pide el motivo, una línea con enlace a la historia y nada más', async () => {
    const fixture = await montar();
    http.expectOne(HISTORIA).flush(SIN_RELACION, { status: 403, statusText: 'Forbidden' });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Para ver lo clínico hay que declarar el motivo de acceso.');
    const enlace = raiz(fixture).querySelector<HTMLAnchorElement>('a')!;
    expect(enlace.textContent?.trim()).toBe('Abrir la historia clínica');
    expect(enlace.getAttribute('href')).toBe(`/historia-clinica/personas/${PERSONA}`);
    expect(raiz(fixture).querySelector('app-para-hoy-del-resumen')).toBeNull();
    expect(raiz(fixture).querySelector('dialog, [role="dialog"]')).toBeNull();
  });

  it('con un error muestra el mensaje y reintenta', async () => {
    const fixture = await montar();
    http.expectOne(HISTORIA).flush({ status: 500 }, { status: 500, statusText: 'Error' });
    await estabilizar(fixture);
    expect(raiz(fixture).querySelector('[role="alert"]')).not.toBeNull();
    raiz(fixture).querySelector<HTMLButtonElement>('button')!.click();
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Cargando el resumen clínico…');
    http.expectOne(HISTORIA).flush({ id: 90 });
    http.expectOne('/api/v1/consultorios/3/historias/90/evolucion').flush({ casos: [] });
  });

  it(
    'no tiene violaciones de accesibilidad con datos',
    async () => {
      const fixture = await conDatos(PERSONA_MARTA, EVOLUCION_MARTA, { financiador: 'OSDE' });
      await esperarSinViolaciones(raiz(fixture));
    },
    TIMEOUT_AXE,
  );

  it(
    'no tiene violaciones de accesibilidad con el acceso que pide motivo',
    async () => {
      const fixture = await montar();
      http.expectOne(HISTORIA).flush(SIN_RELACION, { status: 403, statusText: 'Forbidden' });
      await estabilizar(fixture);
      await esperarSinViolaciones(raiz(fixture));
    },
    TIMEOUT_AXE,
  );
});
