import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { AdjuntosClinicosService } from '../../../../api/generated/api/adjuntos-clinicos.service';
import { DatosDeclaradosService } from '../../../../api/generated/api/datos-declarados.service';
import { HistoriaClinicaService } from '../../../../api/generated/api/historia-clinica.service';
import { OcupacionesService } from '../../../../api/generated/api/ocupaciones.service';
import { DatosDeclaradosApi } from './datos-declarados.api';

const MOTIVO = 'Carga de datos';

/** Cada metodo llama al servicio generado que corresponde, con el motivo de acceso. */
describe('DatosDeclaradosApi', () => {
  const declarados = {
    verDatosDeclarados: vi.fn(() => of({})),
    declararAntecedente: vi.fn(() => of({})),
    declararAdjunto: vi.fn(() => of({})),
    verContenidoDeAdjuntoDeclarado: vi.fn(() => of({})),
    darDeBajaDatoDeclarado: vi.fn(() => of(undefined)),
    declararFichaDeIngreso: vi.fn(() => of({})),
  };
  const historias = {
    verFichaDeIngreso: vi.fn(() => of(null)),
    registrarFichaDeIngreso: vi.fn(() => of({})),
    revisarFichaDeIngreso: vi.fn(() => of({})),
    revisarAntecedente: vi.fn(() => of({})),
  };
  const adjuntos = { revisarAdjunto: vi.fn(() => of({})) };
  const ocupaciones = {
    listarOcupaciones: vi.fn(() => of([])),
    agregarOcupacion: vi.fn(() => of({})),
  };
  let api: DatosDeclaradosApi;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: DatosDeclaradosService, useValue: declarados },
        { provide: HistoriaClinicaService, useValue: historias },
        { provide: AdjuntosClinicosService, useValue: adjuntos },
        { provide: OcupacionesService, useValue: ocupaciones },
      ],
    });
    api = TestBed.inject(DatosDeclaradosApi);
  });

  it('lee, declara y da de baja con el motivo de acceso', () => {
    api.ver(5, MOTIVO).subscribe();
    api.declararAntecedente(5, 'QUIRURGICO', 'Menisco', MOTIVO, { anio: 2019 }).subscribe();
    api.darDeBaja(5, 'antecedentes', 9, 'Quitado', MOTIVO).subscribe();
    api.declararFicha(5, { pesoKg: 70 }, MOTIVO).subscribe();

    expect(declarados.verDatosDeclarados).toHaveBeenCalledWith(
      expect.objectContaining({ personaId: 5 }),
    );
    expect(declarados.declararAntecedente).toHaveBeenCalledWith(
      expect.objectContaining({
        personaId: 5,
        registrarAntecedenteRequest: { tipo: 'QUIRURGICO', descripcion: 'Menisco', anio: 2019 },
      }),
    );
    expect(declarados.darDeBajaDatoDeclarado).toHaveBeenCalledWith(
      expect.objectContaining({
        tipoDato: 'antecedentes',
        id: 9,
        bajaDeAntecedenteRequest: { motivo: 'Quitado' },
      }),
    );
    expect(declarados.declararFichaDeIngreso).toHaveBeenCalledWith(
      expect.objectContaining({ fichaDeIngresoRequest: { pesoKg: 70 } }),
    );
  });

  it('sube un archivo sin título vacío y descarga su contenido', () => {
    const archivo = new File(['x'], 'rx.pdf');
    api.declararAdjunto(5, archivo, 'ESTUDIO', '', MOTIVO).subscribe();
    api.declararAdjunto(5, archivo, 'INFORME', 'Informe', MOTIVO).subscribe();
    api.contenido(5, 3, MOTIVO).subscribe();

    expect(declarados.declararAdjunto).toHaveBeenNthCalledWith(
      1,
      expect.not.objectContaining({ titulo: expect.anything() }),
    );
    expect(declarados.declararAdjunto).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ titulo: 'Informe', categoria: 'INFORME' }),
    );
    expect(declarados.verContenidoDeAdjuntoDeclarado).toHaveBeenCalledWith(
      expect.objectContaining({ adjuntoId: 3 }),
      'response',
      false,
      { httpHeaderAccept: 'application/octet-stream' },
    );
  });

  it('la ficha y la revisión van por la historia clínica', () => {
    api.verFicha(5, MOTIVO).subscribe();
    api.registrarFicha(5, { alturaCm: 170 }, MOTIVO).subscribe();
    api.revisarFicha(5, MOTIVO).subscribe();
    api.revisarAntecedente(5, 9, MOTIVO).subscribe();
    api.revisarAdjunto(11, 3, MOTIVO).subscribe();

    expect(historias.verFichaDeIngreso).toHaveBeenCalled();
    expect(historias.registrarFichaDeIngreso).toHaveBeenCalledWith(
      expect.objectContaining({ fichaDeIngresoRequest: { alturaCm: 170 } }),
    );
    expect(historias.revisarFichaDeIngreso).toHaveBeenCalled();
    expect(historias.revisarAntecedente).toHaveBeenCalledWith(
      expect.objectContaining({ antecedenteId: 9 }),
    );
    expect(adjuntos.revisarAdjunto).toHaveBeenCalledWith(
      expect.objectContaining({ historiaClinicaId: 11, adjuntoId: 3 }),
    );
  });

  it('lista y agrega ocupaciones del catálogo', () => {
    api.ocupaciones().subscribe();
    api.agregarOcupacion('Docente').subscribe();

    expect(ocupaciones.listarOcupaciones).toHaveBeenCalled();
    expect(ocupaciones.agregarOcupacion).toHaveBeenCalledWith({
      altaDeOcupacionRequest: { nombre: 'Docente' },
    });
  });
});
