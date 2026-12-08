import { expect, ingresar, navegar, respuestaDe, test } from './support/agenda-real';
import { abrirAcciones, abrirFiltros } from './support/filtros';
import { esperarFormularioEnlazado, nonce } from './support/akine';

/**
 * E2E de espacios y boxes (M04, AKINE-02.02) contra el backend REAL: alta del box por pantalla y
 * baja con motivo, que lo deja en el histórico.
 *
 * <p>Hasta V83 el test también reservaba un turno en el box para ver el 409
 * `espacio-has-active-references`. Desde que el turno individual es de una práctica ningún turno
 * ocupa box, así que ese camino ya no se puede sembrar.
 */
test.describe('Espacios y boxes contra el backend real', () => {
  test.beforeEach(async ({ page, centro }) => {
    await ingresar(page, centro);
  });

  test('alta del box y baja con motivo', async ({ page }) => {
    const nombre = `Box E2E ${nonce()}`;

    // --- Alta por pantalla ---
    await navegar(page, '/espacios');
    await page.getByRole('button', { name: 'Dar de alta un espacio' }).click();
    // Desde el 10/11/2026 el alta es un panel lateral sobre el listado: el buscador de la tabla
    // tambien se llama "Nombre del espacio", asi que todo se busca dentro del panel.
    const panelDeAlta = page.getByRole('dialog', { name: 'Nuevo espacio' });
    await esperarFormularioEnlazado(panelDeAlta.getByLabel('Nombre del espacio'));
    await panelDeAlta.getByLabel('Nombre del espacio').fill(nombre);
    await panelDeAlta.getByLabel('Capacidad').fill('1');
    const alta = respuestaDe(page, 'POST', /\/espacios$/);
    await panelDeAlta.getByRole('button', { name: 'Dar de alta el espacio' }).click();
    const creado = await alta;
    expect(creado.status(), await creado.text()).toBe(201);
    // UX-12: el alta vuelve sola al listado y el resultado va al aviso global.
    const notificaciones = page.getByRole('region', { name: 'Notificaciones', exact: true });
    await expect(notificaciones.getByText('Espacio dado de alta')).toBeVisible();
    await expect(notificaciones.getByText(nombre, { exact: false })).toBeVisible();
    await expect(page).toHaveURL(/\/espacios$/);
    // UX-14: el listado pagina de a 10 y el centro sembrado puede tener mas boxes; se busca por
    // nombre, y la cuenta queda en la barra de la tabla.
    const listado = respuestaDe(page, 'GET', /\/espacios$/);
    await page.getByLabel('Nombre del espacio').fill(nombre);
    await page.getByLabel('Nombre del espacio').press('Enter');
    expect((await listado).status()).toBe(200);
    await expect(page.locator('.filtros-barra__resultados')).toHaveText('1 espacio');
    await expect(page.getByText('Mostrando 1–1 de 1')).toBeVisible();
    const fila = page.getByRole('row').filter({ hasText: nombre });
    await expect(fila).toBeVisible();
    await expect(fila.getByText('En servicio', { exact: false })).toBeVisible();

    // --- Baja con motivo: el box queda en el historico ---
    await abrirAcciones(fila);
    await fila.getByRole('button', { name: 'Dar de baja' }).click();
    await page.getByLabel('Motivo de la baja').fill('Se reforma el box');
    const baja = respuestaDe(page, 'POST', /\/espacios\/\d+\/deactivate$/);
    await page.getByRole('button', { name: 'Confirmar la baja' }).click();
    expect((await baja).status()).toBe(200);
    await expect(fila).toHaveCount(0);
    // Con la busqueda puesta y sin resultados activos: el vacio filtrado ofrece limpiar.
    await expect(
      page.getByRole('status').filter({ hasText: 'Ningún espacio coincide' }),
    ).toBeVisible();

    await abrirFiltros(page);
    await page.getByLabel('Mostrar').selectOption({ label: 'Solo los dados de baja' });
    const historico = page.getByRole('row').filter({ hasText: nombre });
    await expect(historico).toBeVisible();
    await expect(historico.getByText('Motivo: Se reforma el box')).toBeVisible();
    // UX-11: la fila de un espacio dado de baja no ofrece acciones (antes lo decia con un texto).
    await expect(historico.getByRole('button', { name: 'Editar' })).toHaveCount(0);
    await expect(historico.getByRole('button', { name: /^Más acciones de / })).toHaveCount(0);
  });
});
