import { enlaceAgregarAGoogleCalendar } from './enlace-de-calendario';

describe('enlaceAgregarAGoogleCalendar', () => {
  it('arma la plantilla de Google con las fechas en UTC y los textos codificados', () => {
    expect(
      enlaceAgregarAGoogleCalendar({
        titulo: 'Turno de Kinesiología - Sede Centro',
        inicio: '2027-03-01T09:00:00-03:00',
        fin: '2027-03-01T12:45:00.000Z',
        lugar: 'Av. Colón 100, Córdoba',
      }),
    ).toBe(
      'https://calendar.google.com/calendar/render?action=TEMPLATE' +
        '&text=Turno%20de%20Kinesiolog%C3%ADa%20-%20Sede%20Centro' +
        '&dates=20270301T120000Z/20270301T124500Z' +
        '&location=Av.%20Col%C3%B3n%20100%2C%20C%C3%B3rdoba',
    );
  });

  it('no arma nada con una fecha inválida', () => {
    expect(enlaceAgregarAGoogleCalendar({ titulo: 'Clase', inicio: 'x', fin: 'y' })).toBeNull();
  });
});
