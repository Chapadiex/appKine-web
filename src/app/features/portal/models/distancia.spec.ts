import { distanciaKm, enlaceComoLlegar, textoDistancia } from './distancia';

describe('distancia de las sedes', () => {
  const centro = { latitud: -31.4167, longitud: -64.1833 };

  it('mide en línea recta: Córdoba centro a Nueva Córdoba ronda 1,5 km', () => {
    const nuevaCordoba = { latitud: -31.4285, longitud: -64.1905 };
    expect(distanciaKm(centro, nuevaCordoba)).toBeCloseTo(1.5, 0);
    expect(distanciaKm(centro, centro)).toBe(0);
  });

  it('escribe metros por debajo de 950 m y kilómetros con coma desde ahí', () => {
    expect(textoDistancia(0.02)).toBe('a 100 m');
    expect(textoDistancia(0.84)).toBe('a 800 m');
    expect(textoDistancia(0.97)).toBe('a 1,0 km');
    expect(textoDistancia(2.34)).toBe('a 2,3 km');
    expect(textoDistancia(15.6)).toBe('a 16 km');
  });

  it('arma el enlace para llegar con el punto, o con la dirección si no hay punto', () => {
    expect(enlaceComoLlegar(centro, 'Av. Colón 1234')).toContain('destination=-31.4167,-64.1833');
    expect(enlaceComoLlegar(null, 'Av. Colón 1234')).toContain('query=Av.%20Col%C3%B3n%201234');
    expect(enlaceComoLlegar(null, null)).toBeNull();
  });
});
