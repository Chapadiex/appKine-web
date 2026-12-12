import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AccionPropuestaTipoEnum } from '../../../../api/generated/model/accion-propuesta';
import {
  RespuestaAsistenteResponse,
  RespuestaAsistenteResponseResultadoEnum,
} from '../../../../api/generated/model/respuesta-asistente-response';
import { InterpretacionDtoIntencionEnum } from '../../../../api/generated/model/interpretacion-dto';
import { FuncionesIaStore } from '../../../../core/services/funciones-ia.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { AsistenteApi } from '../../services/asistente-api';
import { CharlaDelAsistente } from './charla-del-asistente';

const FUENTE = {
  libroId: 7,
  titulo: 'M2 — Paquete de rehabilitación',
  paginaDesde: 41,
  paginaHasta: 43,
  extracto: '«…ejercicio terapéutico…»',
};

describe('CharlaDelAsistente y la bibliografía del centro', () => {
  let permisos: ReturnType<typeof signal<readonly string[]>>;
  let funcionActiva: ReturnType<typeof signal<boolean>>;
  let respuesta: Partial<RespuestaAsistenteResponse>;
  let fixture: ComponentFixture<CharlaDelAsistente>;

  beforeEach(() => {
    permisos = signal<readonly string[]>([]);
    funcionActiva = signal(false);
    respuesta = {};
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PermissionsStore, useValue: { tiene: (p: string) => permisos().includes(p) } },
        {
          provide: FuncionesIaStore,
          useValue: { activa: (f: string) => f === 'BIBLIOTECA' && funcionActiva() },
        },
        {
          provide: AsistenteApi,
          useValue: {
            consultar: () =>
              of({
                texto: 'Según la bibliografía del centro…',
                interpretacion: { intencion: InterpretacionDtoIntencionEnum.AGENDA_DEL_DIA },
                resultado: RespuestaAsistenteResponseResultadoEnum.RESPONDIDA,
                filas: [],
                opciones: [],
                advertencias: [],
                herramientas: [],
                fuentes: [],
                ...respuesta,
              }),
          },
        },
      ],
    });
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Sede',
    });
    fixture = TestBed.createComponent(CharlaDelAsistente);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const aviso = (): string => el().querySelector('.asistente__aviso')!.textContent!.trim();
  const sugerencias = (): string[] =>
    [...el().querySelectorAll('.asistente__sugerencia')].map((b) => b.textContent!.trim());

  function conBiblioteca(...extra: string[]): void {
    permisos.set(['biblioteca:consultar', ...extra]);
    funcionActiva.set(true);
    fixture.detectChanges();
  }

  async function preguntar(): Promise<void> {
    (el().querySelector('.asistente__sugerencia') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('sinBibliotecaElAvisoYLasSugerenciasQuedanComoAntes', () => {
    expect(aviso()).toBe(
      'Responde con los datos de la sede activa y con tus permisos. Sólo consulta: no modifica nada.',
    );
    expect(sugerencias()).toHaveLength(3);
  });

  it.each([
    ['solo el permiso', ['biblioteca:consultar'], false],
    ['solo la función prendida', [], true],
  ])('con %s no menciona la bibliografía', (_caso, tiene, activa) => {
    permisos.set(tiene);
    funcionActiva.set(activa);
    fixture.detectChanges();

    expect(aviso()).not.toContain('bibliografía');
    expect(sugerencias()).toHaveLength(3);
  });

  it('conPermisoYFuncionSumaElAvisoYLaCuartaSugerencia', () => {
    conBiblioteca();

    expect(aviso()).toBe(
      'Responde con los datos de la sede activa, con tus permisos y con la bibliografía del centro. Sólo consulta: no modifica nada.',
    );
    expect(sugerencias()).toHaveLength(4);
    expect(sugerencias()[3]).toBe('¿Qué dice la bibliografía sobre la lumbalgia crónica?');
  });

  it('conAccionesElAvisoSigueNombrandoLaBibliografia', async () => {
    conBiblioteca();
    respuesta = {
      accion: {
        id: 1,
        tipo: AccionPropuestaTipoEnum.PAGO,
        titulo: 'Registrar un cobro',
        avisos: [],
        bloqueos: [],
        venceEn: '2999-01-01T00:00:00Z',
      },
    };
    await preguntar();

    expect(aviso()).toContain('con la bibliografía del centro. Antes de grabar algo');
  });

  it('muestraLasFuentesAbiertasSinEnlaceParaQuienNoAdministra', async () => {
    conBiblioteca();
    respuesta = { fuentes: [FUENTE] };
    await preguntar();

    const fuentes = el().querySelector('app-fuentes-de-bibliografia')!;
    expect(fuentes.querySelector('summary')?.textContent).toContain('Fuentes (1)');
    expect(fuentes.querySelector('details')?.open).toBe(true);
    expect(fuentes.textContent).toContain('págs. 41–43');
    expect(fuentes.querySelector('a')).toBeNull();
  });

  it('quienAdministraAbreElLibroDesdeLaFuente', async () => {
    conBiblioteca('biblioteca:manage');
    respuesta = { fuentes: [FUENTE] };
    await preguntar();

    expect(el().querySelector('app-fuentes-de-bibliografia a')?.getAttribute('href')).toBe(
      '/biblioteca?libro=7',
    );
  });

  it('sinFuentesNoHayDesplegableYElPasoDiceBuscarEnLaBibliografia', async () => {
    conBiblioteca();
    respuesta = {
      herramientas: [
        {
          herramienta: 'buscar_en_bibliografia',
          entrada: { pregunta: 'ondas de choque' },
          filas: 0,
          sinPermiso: false,
        },
      ],
    };
    await preguntar();

    expect(el().querySelector('app-fuentes-de-bibliografia')).toBeNull();
    expect(el().querySelector('.asistente__paso-nombre')?.textContent?.trim()).toBe(
      'Buscar en la bibliografía',
    );
    expect(el().querySelector('.asistente__paso-filas')?.textContent?.trim()).toBe('0 resultados');
  });
});
