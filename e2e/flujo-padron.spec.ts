import { expect, ingresar, navegar, respuestaDe, test } from './support/agenda-real';
import { nonce } from './support/akine';
import { abrirAcciones } from './support/filtros';

/**
 * E2E del padron de personas (M07, AKINE-03.01) contra el backend REAL: alta por pantalla,
 * activacion del perfil de paciente SIN motivo, edicion y baja de la ficha desde el 360.
 *
 * <p>El caso que importa es el del 30/08/2026: el motivo de "Activar perfil" es opcional en el
 * contrato y la pantalla lo rotula "(opcional)", pero `confirmacion-con-motivo` lo exigia siempre y
 * el boton no enviaba nada —sin peticion, sin error, sin sintoma—. El spec unitario miraba el texto
 * del panel y nunca enviaba. Aca se afirma la PETICION que sale y lo que el servidor guardo.
 */
test.describe('Padron de personas contra el backend real', () => {
  test.beforeEach(async ({ page, centro }) => {
    await ingresar(page, centro);
  });

  test('alta, perfil de paciente sin motivo, edicion y baja de la ficha', async ({ page, api }) => {
    const apellido = `Padron${nonce()}`;
    // Unico por corrida: el detector de duplicados (RN-M07-001) compara el telefono, y uno fijo
    // hacia chocar el reintento —y dos corridas en paralelo— con la ficha del intento anterior.
    const telefono = `351${String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')}`;
    const fila = page.getByRole('row').filter({ hasText: apellido });

    await navegar(page, '/pacientes');
    await expect(page.getByRole('heading', { name: 'Padrón de personas', level: 1 })).toBeVisible();

    // --- Alta por pantalla ---
    await page.getByRole('button', { name: 'Dar de alta una persona' }).click();
    await page.getByLabel('Apellido', { exact: true }).fill(apellido);
    await page.getByLabel('Nombre', { exact: true }).fill('Marta');
    await page.getByLabel('Teléfono', { exact: true }).fill(telefono);
    const alta = respuestaDe(page, 'POST', /\/personas$/);
    await page.getByRole('button', { name: 'Dar de alta', exact: true }).click();
    const creada = await alta;
    expect(creada.status(), await creada.text()).toBe(201);
    const { id: personaId } = (await creada.json()) as { id: number };
    // UX-12: el resultado va al aviso global, no al cuerpo de la pantalla.
    const avisos = page.getByRole('region', { name: 'Notificaciones', exact: true });
    // Todo alta queda como paciente (05/12/2026): la pantalla activa el perfil en seguida.
    await expect(avisos.getByText('Paciente registrado', { exact: true })).toBeVisible();
    await expect(avisos.getByText(`${apellido}, Marta ya es paciente`)).toBeVisible();

    await page.getByLabel(/Documento, apellido, nombre/).fill(apellido);
    await expect(fila).toBeVisible();
    await expect(fila.getByText('Activa', { exact: true })).toBeVisible();

    // Ya es paciente: el menu "⋯" no ofrece activar el perfil.
    await expect(async () => {
      await abrirAcciones(fila);
      await expect(fila.getByRole('button', { name: 'Editar' })).toBeVisible({ timeout: 1_500 });
    }).toPass();
    await expect(fila.getByRole('button', { name: 'Activar perfil de paciente' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    const conPerfil = await api.exigir<{ esPaciente: boolean }>(
      'GET',
      `/api/v1/personas/${personaId}`,
    );
    expect(conPerfil.esPaciente).toBe(true);

    // --- Edicion ---
    await abrirAcciones(fila);
    await fila.getByRole('button', { name: 'Editar' }).click();
    await page.locator(`#edicion-telefono-${personaId}`).fill('3515550199');
    const edicion = respuestaDe(page, 'PATCH', new RegExp(`/personas/${personaId}$`));
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    expect((await edicion).status()).toBe(200);
    await expect(avisos.getByText('Cambios guardados', { exact: true })).toBeVisible();
    await expect(avisos.getByText(`${apellido}, Marta`, { exact: true })).toBeVisible();
    await expect(fila.getByText('3515550199')).toBeVisible();

    // --- Baja de la ficha desde el 360 ---
    // Toda la fila abre la ficha; el nombre es el enlace (05/12/2026).
    await fila
      .getByRole('link', { name: new RegExp(apellido) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/pacientes/${personaId}$`));
    // Las bajas van en el menu "⋯" de la cabecera de la ficha y se confirman en un panel lateral.
    await page.getByRole('button', { name: /^Más acciones de / }).click();
    await page.getByRole('button', { name: 'Dar de baja la ficha' }).click();

    // Aca el motivo SI es obligatorio (RF-M07-005): vacio no sale nada a la red.
    let bajasEnviadas = 0;
    page.on('request', (r) => {
      if (r.method() === 'DELETE' && new URL(r.url()).pathname.endsWith(`/personas/${personaId}`)) {
        bajasEnviadas++;
      }
    });
    await page.getByRole('button', { name: 'Confirmar la baja de la ficha' }).click();
    await expect(page.locator('#baja-persona')).toHaveAttribute('aria-invalid', 'true');
    expect(bajasEnviadas, 'con el motivo vacio la baja no se envia').toBe(0);

    await page.getByLabel('Motivo', { exact: true }).fill('Ficha duplicada en el E2E');
    const baja = respuestaDe(page, 'DELETE', new RegExp(`/personas/${personaId}$`));
    await page.getByRole('button', { name: 'Confirmar la baja de la ficha' }).click();
    expect((await baja).status()).toBe(200);
    await expect(
      avisos.getByText(`${apellido}, Marta quedó dada de baja del padrón`),
    ).toBeVisible();

    const dadaDeBaja = await api.exigir<{ estado: string; esPaciente: boolean }>(
      'GET',
      `/api/v1/personas/${personaId}`,
    );
    expect(dadaDeBaja.estado).toBe('INACTIVO');
    // La baja de la ficha arrastra la del perfil en la misma transaccion.
    expect(dadaDeBaja.esPaciente).toBe(false);
  });
});
