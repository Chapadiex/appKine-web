# CLAUDE.md — appKine-web

Workflow de trabajo y comportamiento esperado del agente en el frontend de AKINE.

> **Reglas técnicas y de negocio: `AGENT.md`.** Leerlo completo antes de cualquier tarea.
> Este archivo define _cómo_ trabajar, no _qué_ construir.

---

## 1. Protocolo de sesión inicial

1. `/caveman` — activar modo de ahorro de tokens.
2. `mem_search` con keywords del tema (Engram) — recuperar contexto de sesiones anteriores.
3. Leer `AGENT.md` completo (o confirmarlo en memoria).
4. Verificar estado del repo con `git status` y `git log`. **No correr tests al arrancar** (ver §4).
5. **Verificar que la rama coincide con la del backend** si vas a probar contra la API.
6. Identificar el próximo paso — ver §7 "Estado actual".

## 2. Skills instaladas y sus triggers

### Plugin `superpowers` (v6.3.0)

| Skill                                        | Cuándo se usa                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `superpowers:brainstorming`                  | **Obligatorio** antes de cualquier trabajo creativo: pantalla nueva, componente, cambio de comportamiento |
| `superpowers:writing-plans`                  | Ya hay spec/requisitos y falta el plan, antes de tocar código                                             |
| `superpowers:executing-plans`                | Ejecutar un plan escrito con checkpoints de revisión                                                      |
| `superpowers:test-driven-development`        | Opcional, sólo si se pide: por defecto, código primero (ver §4)                                           |
| `superpowers:systematic-debugging`           | **Obligatorio** ante cualquier bug o comportamiento inesperado, antes de proponer un fix                  |
| `superpowers:subagent-driven-development`    | Tareas independientes dentro de la misma sesión                                                           |
| `superpowers:dispatching-parallel-agents`    | 2+ tareas sin estado compartido                                                                           |
| `superpowers:using-git-worktrees`            | Trabajo que necesita aislamiento del workspace principal                                                  |
| `superpowers:requesting-code-review`         | Al completar tareas o antes de mergear                                                                    |
| `superpowers:receiving-code-review`          | Al recibir feedback de un PR                                                                              |
| `superpowers:finishing-a-development-branch` | Implementación completa, tests en verde                                                                   |
| `superpowers:verification-before-completion` | **Obligatorio** antes de decir "listo" o "funciona" — evidencia antes de afirmar                          |

### Skills globales (`~/.claude/skills/`)

| Skill              | Trigger                                                                   |
| ------------------ | ------------------------------------------------------------------------- |
| `engram-sdd-flow`  | Cambios no triviales — ciclo explore → propose → apply → verify → archive |
| `debugging-code`   | Debugger interactivo, inspección de estado en runtime                     |
| `playwright-skill` | Tests E2E y de API con Playwright                                         |

### Skills built-in relevantes al frontend

| Skill / comando    | Uso                                                                       |
| ------------------ | ------------------------------------------------------------------------- |
| `/caveman`         | Modo ahorro de tokens (~75 %)                                             |
| `/simplify`        | **Obligatorio** después de implementar: reuso, simplificación, eficiencia |
| `/code-review`     | Review de correctitud sobre el diff, un PR o una rama                     |
| `/security-review` | Review de seguridad de los cambios pendientes                             |
| `/run`             | Levantar la app y verificar un cambio en la app real                      |
| `dataviz`          | **Antes de escribir cualquier gráfico o dashboard** (M23 Reportes)        |
| `artifact-design`  | Antes de publicar cualquier artifact de diseño                            |
| `design`           | Mockups y wireframes multi-artboard antes de implementar una pantalla     |

### Skill del proyecto `impeccable` (v4.8.0, desde el 29/10/2026)

Skill de diseño de [impeccable.style](https://impeccable.style/), instalada en
`.claude/skills/impeccable/` con `npx impeccable install --providers=claude --scope=project`.
Antes de diseñar lee `PRODUCT.md` (usuarios, principios, voz) y `DESIGN.md` (tokens y reglas del
sistema "El Mostrador Ordenado"), los dos en la raíz. Comandos: `/impeccable critique`, `audit`,
`polish`, `distill`, `layout`, `clarify`, `harden`, `typeset`, `document`, entre otros.

- **Hooks** en `.claude/settings.json`: después de cada `Edit`/`Write` sobre un archivo de UI corre
  el detector, y al cerrar el turno una pasada completa. Solo se cargan si la sesión se abre en
  este repo o en un worktree suyo.
- **El escaneo estático casi no ve Angular** (el CSS de componente no queda enlazado a su
  plantilla). La evidencia que vale es la renderizada: `live-server` e inyectar `detect.js` en una
  página con sesión iniciada.
- El motor (`scripts/bin/`) no se versiona: el lanzador lo baja una vez y verifica su checksum.
- Excepciones del detector y `telemetry: false` en `.impeccable/config.json`; las críticas quedan
  en `.impeccable/critique/`.

### Plugin `playwright` (MCP)

Browser automation para QA y E2E. Herramientas `mcp__plugin_playwright_playwright__*`.

### Plugin `engram` — memoria persistente

`mem_save`, `mem_search`, `mem_context`, `mem_session_summary`. Ver §5.

> **No existen** `/sdd-new`, `/sdd-apply`, `/sdd-ff`, `/sdd-archive` ni la skill `judgment-day`
> en esta instalación. El ciclo SDD corre por `engram-sdd-flow` y el paso adversarial de
> diseño está definido explícitamente en §3.

## 3. Workflow — Spec Driven Development

Todo cambio no trivial pasa por exploración y especificación antes de tocar código.

### Ciclo canónico

```
brainstorming → explore → propose → spec → design → DESIGN CHALLENGE
              → tasks → apply → /simplify → verify
              → verification-before-completion → archive
```

| Fase                           | Qué produce                                                        | Herramienta                                                    |
| ------------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| brainstorming                  | Intent y requisitos explorados antes de comprometerse              | `superpowers:brainstorming` — **obligatorio**                  |
| explore                        | Análisis del código, del RF/CA aplicable y del contrato disponible | `engram-sdd-flow`                                              |
| propose                        | Propuesta con intent, scope y enfoque                              | `engram-sdd-flow`                                              |
| spec                           | Requisitos y escenarios trazados a `RF-MXX-NNN` / `CA-MXX-NNN-YY`  | `engram-sdd-flow`                                              |
| design                         | Estructura de componentes, estado, rutas, contrato consumido       | `engram-sdd-flow` + `AGENT.md`                                 |
| **design challenge**           | Revisión adversarial del diseño — ver abajo                        | **obligatorio**, paso manual                                   |
| tasks                          | Checklist implementable y ordenada                                 | `superpowers:writing-plans`                                    |
| apply                          | Código real, con los tests que la regla exige (ver §4)             | —                                                              |
| simplify                       | Reuso, simplificación, eficiencia, deuda                           | `/simplify` — **obligatorio**                                  |
| verify                         | Tests de lo tocado + verificación en la app real; E2E en el CI     | `/run`, Playwright, `/code-review`                             |
| verification-before-completion | Evidencia de completitud antes de cerrar                           | `superpowers:verification-before-completion` — **obligatorio** |
| archive                        | Cierre y persistencia del estado                                   | `mem_save` + `mem_session_summary`                             |

### Design challenge — paso obligatorio al cerrar `design`

Antes de pasar a `tasks`, el agente debe desafiar su propio diseño respondiendo por escrito:

1. **Contrato** — ¿todos los datos que necesita esta pantalla existen en el cliente generado?
   ¿Estoy por escribir un DTO a mano? Si falta algo, **es un pedido al backend**, no un parche acá.
2. **Ubicación** — ¿esto va en `core/`, `shared/` o `features/`? ¿`shared/` está sabiendo
   de dominio?
3. **Zoneless / OnPush** — ¿el estado son signals? ¿Hay alguna mutación in-place que no
   dispare re-render?
4. **Contexto tenant** — ¿qué pasa con esta pantalla si el usuario cambia de Organización
   o de Consultorio? ¿Queda estado viejo en memoria?
5. **Permisos** — ¿estoy tratando un guard como si fuera seguridad? El backend rechaza igual.
6. **Reglas maestras** — ¿la pantalla confunde Turno con Sesión, HC con Caso, u Obligación
   con Cobro o Caja?
7. **Accesibilidad** — ¿navegable por teclado? ¿labels reales? ¿contraste AA?
8. **El caso que rompe la pantalla** — nombrar el escenario más adverso (lista vacía, error
   de red, token expirado a mitad de flujo, 500 campos) y decir cómo lo resuelve.

Si alguna respuesta es insatisfactoria, se vuelve a `design`. No se avanza a `tasks`.

### Flujos por tipo de tarea

**Pantalla o feature nueva**

```
/caveman → brainstorming → (design skill para mockup si aplica)
→ engram-sdd-flow (explore/propose/spec/design) → DESIGN CHALLENGE
→ writing-plans → código → /simplify → tests de lo tocado + /run → /code-review
→ verification-before-completion → mem_save
```

**Fix o cambio pequeño**

```
/caveman → systematic-debugging → test que reproduce → fix → /simplify → tests → mem_save
```

**Refactor o cambio complejo**

```
/caveman → brainstorming → using-git-worktrees → writing-plans → DESIGN CHALLENGE
→ executing-plans → /simplify → tests de lo tocado → /code-review
→ verification-before-completion → finishing-a-development-branch → mem_save
```

**Regeneración del cliente API**

```
backend publica akine-api.yaml vX.Y.Z → regenerar src/app/api/generated/
→ compilar (los breaking changes aparecen acá) → ajustar servicios de feature
→ tests + contract/E2E → actualizar la versión declarada del contrato
```

Nunca editar el cliente generado a mano. Nunca asumir commit atómico con el backend.

**Reportes y dashboards (M23)**

```
/caveman → dataviz (ANTES de escribir la primera línea de gráfico) → brainstorming → ...
```

## 4. Protocolo de cambios

- **Nada de código sin un RF/CA que lo respalde.** Si no existe, se pregunta.
- **Tests después y pocos.** Ver "Qué correr y cuándo", abajo.
- **El cliente generado no se edita.** Si falta un campo, se pide al backend.
- **Nada de DTO manuales duplicados.**
- **Signals para el estado.** Zoneless + OnPush: mutar no re-renderiza.
- **`shared/` sin reglas de dominio.**
- Accesibilidad AA en cada pantalla nueva.
- **Norma global de diseño UI/UX (regla permanente, 08/11/2026): toda pantalla nueva o tocada la
  cumple**, aunque el pedido no hable de diseño. Está en `DESIGN.md`, sección "Norma global de diseño
  UI/UX": paleta por tokens (ningún `#hex` fuera de `src/design-system.css`; la landing pública
  tiene los suyos en `features/landing/landing-tokens.css`), estados con color +
  texto + ícono, cinco niveles de jerarquía, una sola acción primaria, grilla de 12 en formularios,
  tablas con buscador, embudo, orden y paginación de 10, y los dos temas. Antes de cerrar se pasa la
  revisión de diez puntos de esa sección **en ejecución**, en claro y en oscuro, a 1440 y a 375 px,
  sin desborde horizontal. Una pantalla con problemas evidentes de jerarquía, contraste, distribución
  o temas no está terminada.
- **Manual de usuario (20/11/2026):** si cambiás una pantalla que tiene ficha en
  `appKine-api/src/main/resources/manual/`, revisá su texto y corré `npm run manual:verificar`
  (cruza fichas, capturas e íconos y, con la pila levantada, que cada elemento marcado siga
  existiendo). Si cambió lo marcado, regenerá sus capturas con `MANUAL_FICHA=<id> npm run
  manual:capturas`. Una pantalla nueva del menú lleva su ficha.
- Datos sintéticos únicamente. Jamás datos reales de pacientes.
- Sin secretos en el bundle.
- `main` siempre desplegable. Trabajo incompleto detrás de feature flag.
- Commits y PRs en prosa normal, no en caveman.

### Qué correr y cuándo

La suite completa es del CI, no de la sesión. **No se corre al arrancar ni antes de cada commit.**

| Momento | Qué se corre |
|---|---|
| Al arrancar | Nada. `git status` y `git log`; el estado de `main` lo dice su CI |
| Mientras se trabaja | Sólo lo que toca el cambio, con los comandos de abajo |
| Al abrir el PR | Nada más: el CI corre todo. Se lee su resultado en vez de repetirlo en local |
| Antes del deploy | La suite completa y el QA manual del §6 |

Unitarios de una carpeta:

```bash
npx ng test --watch=false --no-coverage --include "src/app/features/billing/pages/caja/**/*.spec.ts"
```

Un E2E (necesita la pila levantada):

```bash
npx playwright test e2e/flujo-caja.spec.ts --project=agenda
```

**Sin TDD obligatorio:** código primero, tests después y pocos. Van tests para reglas de negocio,
concurrencia y lo que reproduce un defecto; no para comportamiento del framework ni para subir un
número. Los que corren contra el motor real —integración, concurrencia, E2E— son los que encuentran
defectos: ésos no se recortan.

## 5. Memoria — Engram

### Guardar (`mem_save`) — proactivamente, sin que lo pidan

Inmediatamente después de: decisión de arquitectura o UX, convención establecida, bug fijado
(con causa raíz), elección de librería con tradeoffs, descubrimiento no obvio, gotcha de
Angular 21 / zoneless, patrón de naming o estructura, preferencia del usuario.

Auto-check después de cada tarea:
_"¿Tomé una decisión, fijé un bug, aprendí algo no obvio o establecí una convención?
Si sí → `mem_save` ahora."_

Tipos: `bugfix`, `decision`, `architecture`, `discovery`, `pattern`, `config`, `preference`.

### Topic keys estables

```
akine/web/{feature}/design
akine/web/{feature}/decisions
akine/web/etapa/{AKINE-XX.YY}
akine/web/gotchas
akine/contract/openapi
```

### Buscar (`mem_search`)

Al inicio de sesión, antes de empezar algo que pudo hacerse antes, y cuando el usuario dice
"recordá", "qué hicimos", "cómo resolvimos".

### Cierre de sesión (`mem_session_summary`) — obligatorio antes de decir "listo"

Goal · Discoveries · Accomplished · Next Steps · Relevant Files.

### Después de compactación de contexto

1. `mem_session_summary` con el contenido compactado.
2. `mem_context` para recuperar sesiones anteriores.
3. Recién entonces continuar.

## 6. QA manual y gate de deploy

`.claude/qa-config.md` es **bloqueante**: sin él no corre el QA manual post-verify y no se
puede deployar ni pushear a `main`.

Es personal de cada máquina y está **gitignored**.
Template: `~/.claude/templates/qa-config-template.md`.

Reglas innegociables del QA:

- **Mismo branch que el backend.** Si no, se prueban dos versiones distintas.
- Validación de persistencia **contra la DB directamente** después de cada write/update/delete.
  Un `200` en la Network tab no prueba que el dato quedó bien guardado.
- Verificar aislamiento de tenant: cambiar de Organización no debe dejar datos de la anterior
  en pantalla ni en memoria.
- **No maquillar la DB para forzar estados.** Si un flujo no llega, se registra como hallazgo.
- Si hay Local API Switch, cambiarlo a localhost antes de probar y **revertirlo siempre**
  al terminar, haya pasado o fallado el QA.

## 7. Estado actual

### 11/11/2026 — biblioteca del centro (M30) en la rama `akine-biblioteca-web`

Pantallas `/biblioteca` y `/biblioteca/:libroId` (subir, reemplazar, reprocesar, activar, desactivar,
eliminar, detalle con pedazos sospechosos y "Probar búsqueda"), cliente **0.164.0**. Espera al backend de
la rama `akine-biblioteca-rag` de `appKine-api`, que no está en `main`: hasta que entre, `api:check`
falla en local contra el contrato hermano. Probada el 11/11 contra ese backend (base `akine_rag`,
configuraciones `akine-api-rag` y `akine-web-rag` de `.claude/launch.json`, puertos 8098 y 4298), con el
modelo de embeddings de prueba y con la biblioteca apagada. Bundle inicial 446,09 kB (tope 448). El nginx
de la imagen acepta 101 MB sólo en la ruta de libros.

### Estado al 22/10/2026, sobre `4fabeff`

> Esta subsección **supersede** a la del 19/10 en tests, E2E, PR y pendiente. Medido el 22/10 sobre
> `origin/main` y por la API de GitHub.

**Refactor UX/UI.** Entró **#125** (merge `4fabeff`, 22/10, nueve checks en verde): el shell nuevo
(barra lateral agrupada en acordeón, barra superior, cerrar sesión) y el diseño del canvas _AKINE ·
Pantallas_ en las ~88 pantallas, sólo como presentación. Reglas que fijó el usuario y que toda
pantalla nueva sigue (`docs/ux/00-plan-refactor-ux-ui.md` §3.2 y §3.4):

- Las explicaciones van detrás de un "?" (`app-ayuda`); quedan visibles datos, estado, advertencias
  irreversibles e instrucciones de un paso obligatorio. Un panel de ayuda nunca tiene acciones.
- Un buscador único + un embudo de filtros avanzados (`app-filtros`); tablas ordenables y
  paginadas con `tablaLocal` donde la lista llega entera; el alta en la fila del título.
- Pestañas (`app-pestanas`) entre pantallas hermanas; la ruta de navegación vive en la barra superior
  (UX-13, `publicarMigas` para los niveles con nombre propio; `app-migas` ya no existe).

|                | Valor                                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `main`         | **482 commits**, último merge `4fabeff` (#125)                                                                                                                                                   |
| Tests          | **195 archivos / 2.059 tests, 0 fallos** (local, rama de #126); cobertura st 90,26 % · rama 81,53 % · fn 83,30 % · ln 91,19 %                                                                    |
| E2E            | **150 tests** en el job contra el backend real (CI de #125). `flujo-sedes`, `flujo-suscripcion` y un test de `cuenta-ciclo-real` sólo corren en el CI: necesitan el admin de plataforma sembrado |
| Bundle inicial | **418,6 kB** contra un límite de 420 kB: fuentes `@fontsource/*/latin-*.css` y estilos de acceso en `shared/styles/acceso.css`, fuera del CSS global                                             |
| Contraste      | claro, oscuro y móvil 375 px en verde. El arnés no exige contorno a un botón sin borde ni relleno en reposo (se mide su texto, WCAG 1.4.11)                                                      |

**Trampas que costaron el 21–22/10:** el lock pierde `@emnapi/core` y `@emnapi/runtime` cuando se
instala en Windows (copiarlos del lock de `main`); un script de tildes convirtió `class="boton"` en
`class="botón"` y ni `tsc` ni `ngc` lo ven (buscar atributos de código con tilde después de toda
pasada de texto); el fondo `#F5F6F8` bajó el borde de control a 2,84:1 (`--color-borde-control`
pasó a `#808a99`); `--color-acento-claro` en oscuro era un azul brillante usado como tinte de fondo.

**Abiertos:** **#126** (migas y cabecera de la persona en `shared` y `core`), la rama
`akine-web-ux-canvas-decisiones` (menú "⋯", paneles de auditoría y aranceles, asistente de
importación, filtros rápidos, medidor de contraseña, "Nuevo turno") y los pedidos al backend de
**DP-45** (`appKine-api` #174). Detalle en `docs/ux/canvas-pendientes.md`.

### Estado al 19/10/2026, sobre `05d81c4`

> Esta subsección **supersede** a la del 14/10 en cliente, tests, E2E, PR y pendiente; la del 14/10
> queda como historia. Medido el 19/10 sobre `origin/main` y por la API de GitHub. Los números son
> los de `05d81c4`; **esa misma tarde entró #121** (cliente 0.143.0, merge `0209715`): la fila del
> cliente y el pendiente 1 lo reflejan.

`main` tiene **447 commits** y el último merge es `05d81c4` (PR #117); los ocho checks de ese commit
están en verde (lint/build/tests, contrato alineado, contraste, E2E contra el backend real, imagen y
SBOM, CodeQL en dos lenguajes y Sonar, que pasa porque se saltea). Desde el 14/10 entraron los PR **#77 a #117** (todos
mergeados salvo los Dependabot #88 y #115, cerrados sin merge) y el **#4** (historia clínica en pantalla, mergeado el 15/10). Siguen abiertos Dependabot **#53, #55, #56,
#57** y **#84** (Angular 22 y Vitest 5, DP-41: después del RC), **#118** (imagen `node`) y **#119**
(grupo `npm-menores`).

|                  | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cliente generado | **0.143.0** desde #121 (`0209715`, mergeado el 19/10 a la tarde), igual que `appKine-api` `main` (api #172). En `05d81c4` era 0.134.0, **8 minors atrás** del contrato 0.142.0; #121 trajo las pantallas de 0.137.0 (catálogo global de financiadores, en plataforma y en el centro), 0.140.0 (`RETIRADO` en recepción y feriados en series) y 0.142.0 (caso por oferta, atención sin turno, reemplazo de profesional y ventana de enmienda), con E2E contra el backend real de las cuatro |
| Tests            | **184 archivos de spec / 1.977 tests, 0 fallos**, leídos del log de "Lint, build y tests" de `05d81c4` (el 14/10 eran 142 / 1.523). Cobertura del mismo log: st **90,43 %** · rama **81,86 %** · fn **85,79 %** · ln **91,44 %**, sobre el piso de 80 % en las cuatro                                                                                                                                                                                                                      |
| E2E              | **68 specs** en `e2e/` (`ls e2e/*.spec.ts`; el 14/10 eran 34). El job "E2E Playwright contra el backend real" pasó en `05d81c4`. No se corrieron localmente para este documento                                                                                                                                                                                                                                                                                                            |

Lo que entró desde el 14/10, con su PR:

| Qué                                                                                                                                     | PR                                               |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Historia clínica en pantalla: timeline, casos y plan (D-a, D-b, D-c, D-e)                                                               | #4, #83                                          |
| Atención clínica: mediciones, tratamientos, caso, enmiendas y versiones (D-d, D-g); ajustes por api #127                                | #80, #90                                         |
| F9 en pantalla: asistencia, clases e inscripciones, nombres y box, productos y pases, abonos y vencimiento, renovación y avisos         | #79, #81, #91, #92, #98, #103                    |
| Atención clínica grupal (08.05) y derivación a un participante (08.04)                                                                  | #104, #108                                       |
| Reportes de clases y de pases y abonos (cliente 0.121.0); E2E del circuito de F9                                                        | #107, #106                                       |
| Hardening de las pantallas de F9: a11y, guards, CSP con nonce                                                                           | #109                                             |
| Oferta `POR_CLASE` con la deuda de la clase en la asistencia (U-39) y aviso de lotes saturados (503, U-49 c)                            | #112, #113                                       |
| Reparos documentales, débito parcial y permisos de lectura (DP-36, DP-37)                                                               | #116                                             |
| Honorarios por clase (DP-38), rentabilidad por servicio (DP-39) y renovación apagada (DP-40)                                            | #117                                             |
| Cliente regenerado en 0.101.0, 0.104.0, 0.107.0, 0.109.0, 0.111.0, 0.115.0, 0.118.0, 0.123.0 y 0.130.0                                  | #85, #89, #95, #96, #101, #102, #105, #110, #116 |
| Fechas de billing y `datetime-local` en la zona de la sede; CSV de reportes con el nombre del servidor                                  | #86                                              |
| E2E contra el backend real: inventario no clínico, pantallas de más riesgo, huecos del inventario, carrera pago vs anulación de egreso  | #82, #94, #97, #110, #111                        |
| Estabilidad del E2E (login de plataforma con 429) y chequeo de tipos y lint de `e2e/`                                                   | #93, #100                                        |
| Seguridad y dependencias: CodeQL (U-06, #77), `overrides` de `basic-ftp@^6` (U-05, #114), Dependabot ignora las mayores de Vitest (#87) | #77, #114, #87                                   |

#### Pendiente

1. **Mergear #123**, las correcciones de la revisión de #121 (prepago de un turno `RETIRADO`
   descrito como "antes del check-in", historial de recepción con enums crudos, búsqueda del catálogo
   del centro sin cancelar el pedido anterior, `rotuloDeCaso` duplicado, dos formatos de fecha en la
   enmienda), y los Dependabot #118 y #119 (el lock de #119 perdía `@emnapi/core` y
   `@emnapi/runtime`, peers opcionales que Windows no escribe y `npm ci` en Linux exige; se
   repusieron a mano desde el lock de `main`).
2. **Dependabot de versión mayor** (Angular 22, TypeScript 6, Vitest 5): se hace después del
   despliegue del RC (DP-41).
3. **El QA manual del §6 de `appKine-api`** y la aprobación y el deploy, que son del usuario.
4. **Secretos sin cargar:** `SONAR_TOKEN`/`SONAR_HOST_URL`; el job de Sonar se saltea en este repo y en `appKine-api` (confirmado en el log del 19/10).

### Estado al 14/10/2026, sobre `dcfe064` (histórico)

> Esta subsección **supersede** a la del 11/10, que sigue abajo como historia, en cliente, tests,
> E2E y próximo paso. Medido el 14/10 sobre `origin/main` y por la API de GitHub.

`main` tiene **308 commits** y el último merge es `dcfe064` (PR #76). Desde el 11/10 entraron
**los PR #60 a #76** salvo #70 (Dependabot); los seis checks del último merge (los cinco
obligatorios más Sonar) están en verde. Siguen abiertos **#4** (historia clínica en pantalla) y Dependabot **#53, #55, #56, #57**
(Angular 22) y **#70** (`@vitest/coverage-v8` 5).

|                  | Valor                                                                                                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cliente generado | **0.99.0** (`contractVersion` en los dos `environment`), igual que `appKine-api` `main`. Regenerado contra 0.85.0 (#61), 0.89.0 (#71), 0.98.0 (#73) y 0.99.0 (#76, `TurnoDelDia.coberturaId`)                                                                                     |
| Tests            | **142 archivos de spec / 1.523 tests, 0 fallos**, medidos con `npm ci && npm run test:ci` sobre `dcfe064` el 14/10. Cobertura st **91,11 %** · rama **82,76 %** · fn **87,12 %** · ln **92,10 %**, sobre el piso de 80 % en las cuatro; el chequeo de cableado del contraste pasa |
| E2E              | **34 specs** en `e2e/` (`ls e2e/*.spec.ts`). El job "E2E Playwright contra el backend real" pasó en `dcfe064`. No se corrieron localmente para este documento                                                                                                                     |

Lo que entró desde el 11/10, con su PR:

| Qué                                                                                                                                                                                                                                        | PR  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| Fechas por defecto con "hoy" en la zona de la sede                                                                                                                                                                                         | #60 |
| 503 `service-unavailable` y 16 `problemType` sin pantalla                                                                                                                                                                                  | #62 |
| F-5: egresos y pagos de la sede (M22)                                                                                                                                                                                                      | #63 |
| ESLint prohíbe imports entre features (ADR-0004); servicios usa el rol de plataforma                                                                                                                                                       | #65 |
| Tablas sin sombra bajo el texto y pantallas a 375 px sin desborde                                                                                                                                                                          | #66 |
| LCP móvil con margen: Brotli estático, precarga y resumen del 360 en paralelo                                                                                                                                                              | #69 |
| Cliente 0.98.0: egresos con `version` y 409 `concurrent-modification`, 409 `idempotency-key-conflict` del alta, cobros anulados en el listado                                                                                              | #73 |
| **Pantallas del contrato 0.98.0**: botón _Exportar CSV_ del lote de presentación, cobertura elegida al reservar, marca "N consumos a revisar" por autorización y datos administrativos de la HC en el Paciente 360 (sin contenido clínico) | #74 |
| **E2E contra el backend real** de esas cuatro pantallas: `flujo-presentacion-csv`, `flujo-cobertura-al-reservar`, `flujo-consumos-a-revisar`, `flujo-historia-administrativa`                                                              | #75 |

Y los E2E de #64 (pantallas del 08 al 11/10), #67 (feriado de hoy en el sembrado), #68
(configuración y padrón) y #72 (sedes y desvinculación con turnos, cierre de F2). El E2E de #75
destapó que `TurnoDelDia` no traía la cobertura elegida: lo corrigió `appKine-api` #116 (0.99.0).

#### Pendiente

1. **Las pantallas clínicas del PR #4** (D-a, D-b, D-c, y lo que siga de D-d, D-g): se trabajan en
   otro chat. `features/clinical` no se tocó en #74.
2. **Dependabot de versión mayor**: Angular 22 (#53, #55, #56, #57) y `@vitest/coverage-v8` 5
   (#70). Son saltos mayores; ver U-37 en `appKine-api/docs/fases/decisiones-pendientes.md`.
3. **El QA manual del §6 de `appKine-api`**, que sigue siendo del usuario.

### Estado al 11/10/2026, sobre `680b508` (histórico)

> Esta subsección **supersede** a la del 07/10, que sigue abajo como historia, y al "Próximo paso"
> del final de esta sección.

`main` tiene **233 commits** y el último merge es `680b508` (PR #41, G-6), pusheado a
`Chapadiex/appKine-web`. Entre el 08/10 y el 11/10 entraron **24 PR, del #24 al #48**: todos
salvo el **#47** (LCP móvil, abierto). Sigue abierto también el **#4** (historia clínica en
pantalla: D-a, D-b, D-c), sin tocar desde el 06/10. `main` está **protegida** en GitHub con
cinco checks obligatorios —lint/build/tests, cliente alineado, contraste, imagen Docker y E2E
contra el backend real— y es la rama por defecto (consultado por la API el 11/10).

|                  | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cliente generado | **0.84.0** (`contractVersion` en los dos `environment`), igual que `openapi/akine-api.yaml` de `appKine-api` `main`. Se regeneró cinco veces: 0.71.0 (#27), 0.72.0 (#31), 0.80.0 (#38), 0.82.0 (#45) y 0.84.0 dentro de #48. `npm run api:check`: alineado, **131 `problemType` usados**, todos declarados en un catálogo de 195                                                                                                                                                                                                                                                                                                                                                                    |
| Tests            | **133 archivos de spec / 1.423 tests, 0 fallos**, medidos con `npm ci && npm run test:ci` sobre `680b508` el 11/10. Cobertura st **91,03 %** · rama **82,49 %** · fn **87,44 %** · ln **92,06 %**, sobre el piso de 80 % en las cuatro; el chequeo de cableado del contraste pasa. `npm run lint` y `npm run format:check` limpios, medidos el mismo día                                                                                                                                                                                                                                                                                                                                            |
| E2E              | **16 specs** en `e2e/`. **14 corren contra el backend real** en el job `e2e` del CI desde G-9 (#30): proyecto `agenda` (`agenda-buscador`, `agenda-reserva`, `agenda-ciclo`, `agenda-recepcion` y `flujo-caja`, `flujo-presentaciones`, `flujo-series`, `flujo-prepago`, con el sembrado por API de `agenda-setup`) y proyecto `chromium` (`auth-flujo`, `contexto-sin-fuga`, `errores-sin-internals`, `smoke`, `cuenta-ciclo-real`, `cobertura-autorizacion`). Los **2 de contraste** corren sin backend en su job. Desde #43 el navegador corre en una zona cuyo día es **distinto** del de la sede, a propósito. No se corrieron localmente para este documento: el número sale del CI de los PR |
| Dependencias     | G-6 (#41): Dependabot semanal, `npm audit --omit=dev --audit-level=high` en el job `build` (0 vulnerabilidades de producción) y job `sonar` que se saltea sin `SONAR_TOKEN`/`SONAR_HOST_URL`. Angular 21.2.25. Abierta: la cadena `openapi-generator-cli → … → basic-ftp ≤ 6.2.0` (5 altas, sólo en `api:generate`, nunca en el bundle). Ver `docs/calidad.md`                                                                                                                                                                                                                                                                                                                                      |

Lo que entró en pantalla del 08/10 al 11/10, con su PR:

| Paquete               | Qué                                                                                                                                                                                      | PR       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| G-7                   | Anillo de foco global, contorno de controles 3:1 (WCAG 1.4.11), foco que vuelve al cerrar paneles y gate `contraste-no-textual` (34/34 en `a11y:contraste`)                              | #24      |
| B-7                   | Importación masiva de aranceles de un convenio desde CSV o planilla pegada, con vista previa y confirmación todo o nada                                                                  | #28      |
| A-11                  | Impacto previo (cuenta exacta) al editar o dar de baja disponibilidad y excepciones; coberturas del 360 por campos                                                                       | #29      |
| A-9 · A-3             | Prácticas de una oferta `/servicios/ofertas/:ofertaId/practicas`, y reintento de notificaciones (reemplazado por #46)                                                                    | #32      |
| F-3                   | Anulación, reintegro de saldo a favor e imputación posterior de cobros                                                                                                                   | #33      |
| E-3                   | Reprogramar una serie con alcance y previsualización; `components/selector-de-horario` compartido                                                                                        | #34      |
| B-4 · A-8b            | Historial de cada autorización y situación de la orden; aviso de turnos que quedan fuera del horario de la sede                                                                          | #39      |
| DP-21 · DP-17 · DP-22 | Versión vieja = `concurrent-modification` en todos los features; `oferta-sin-precio` al cerrar con enlace a los precios; sección Pacientes y rutas de `person` detrás de `paciente:read` | #40      |
| F-4                   | Concepto, convenio y alerta DP-11 de cada deuda en la cuenta corriente                                                                                                                   | #42      |
| —                     | La agenda, la recepción y el ciclo del turno toman "hoy" en la zona de la sede (`hoyEnZona`)                                                                                             | #43      |
| G-5                   | Permisos adicionales: el selector ofrece sólo lo que `permisos-otorgables` admite para el rol, marca los grants "No vigente con el rol actual" y traduce `permiso-no-otorgable-al-rol`   | #44, #48 |
| A-3                   | Listado de notificaciones fallidas `/organizacion/colaboradores/notificaciones` con reintento por fila                                                                                   | #46      |

Y los E2E contra el backend real: E-2 (#26, agenda, ciclo y recepción), A-6 y B-6 (#36, cuenta
y cobertura → autorización → vencimiento), las verticales de caja, cobro, presentaciones, series
y prepago (#35), y el job del CI (G-9, #30). #37 sacó el `test.fail()` que documentaba la
auditoría legible desde otro contexto, cuando `appKine-api` #70 lo corrigió.

#### Los defectos reales del frontend desde el 07/10

| #   | Qué pasaba                                                                                                                                                                                          | PR  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 1   | La recepción del día quedaba **en blanco** al entrar desde la agenda: sin `?fecha=`, `withComponentInputBinding` pone el input en `undefined` y el cliente generado lanzaba antes de salir a la red | #26 |
| 2   | El buscador de agenda mostraba la **ventana vieja**: con dos consultas en vuelo ganaba la que llegaba última                                                                                        | #26 |
| 3   | El ciclo del turno tenía un **409 sin salida**: la respuesta de la última transición le ganaba a cualquier relectura                                                                                | #26 |
| 4   | El **skip link navegaba a la raíz** desde cualquier pantalla que no fuera `/` (`<base href="/">` resuelve `#contenido` a `/#contenido`)                                                             | #30 |
| 5   | La agenda, la recepción y la reprogramación arrancaban con el "hoy" del **navegador**: entre las 21 y las 24 de Córdoba, un navegador en UTC ya está en el día siguiente                            | #43 |

Dos E2E intermitentes quedaron deterministas: el foco de la recepción en `contraste-no-textual`
(#34, 4 fallas en 50 → 80/80) y `contexto-sin-fuga` › "sin contexto elegido" (#42, `count()` sin
reintento). Los E2E también destaparon defectos del backend, corregidos allá: cuatro de la agenda
(`appKine-api` #66), los logins simultáneos (#67), el `Retry-After: 0` (#69) y la auditoría legible
desde otro contexto (#70).

> **Lo que sigue sin verificar contra el backend real:** B-7, A-11, A-9, F-3, E-3, B-4, A-8b, la
> cuenta corriente de F-4, los permisos otorgables y el listado de notificaciones. Cada PR lo
> declara: tests unitarios con `HttpTestingController`, sin E2E.

#### Próximo paso

1. **El QA manual del §6 de `appKine-api` (G-12):** la guía está en `appKine-api/docs/qa/` desde
   el 11/10 y la ejecución es del usuario. Es lo único que verifica las pantallas de arriba.
2. **Mergear o cerrar el PR #4** (D-a, D-b, D-c), sin actualizar desde el 06/10: `main` avanzó
   unos cuarenta PR desde entonces, así que necesita rebase y regenerar el cliente.
3. **El PR #47 (LCP móvil)**: G-10 midió 2,85–4,10 s en 4G contra un SLO que no cumple.
4. **Pantallas que siguen faltando:** alertas de consumo y selector de autorización (D-f),
   mediciones y tratamientos en la atención (D-d), entrada a la HC desde el 360 (D-e), enmiendas
   (D-g) y egresos y pagos a profesionales (F-5: el cliente tiene `EgresosService` y ningún feature
   lo usa). `npm run api:check` lista 67 `problemType` declarados que ninguna pantalla maneja.

Pendientes que arrastra el frontend:

- [x] ~~E2E de espacios, catálogo, horarios, servicios y del alta de padrón por pantalla~~ — `flujo-espacios`, `flujo-catalogo`, `flujo-horarios`, `flujo-servicios` y `flujo-padron` (ver `docs/e2e-ci.md`)
- [x] ~~Protección de rama en `main`~~ — hecha: cinco checks obligatorios (API de GitHub, 11/10)
- [x] ~~Activar el job E2E del pipeline~~ — G-9 (#30)
- [x] ~~Regla de ESLint que prohíba imports entre features (ADR-0004)~~ — `akine/sin-imports-entre-features`, 12/10
- [ ] Completar los `PENDIENTE(F1)` de `.claude/qa-config.md`
- [x] ~~`organization.routes.spec.ts` no pasa `format:check`~~ — `npm run format:check` limpio el 11/10
- [ ] La cadena `basic-ftp` del generador de cliente (decisión de G-6)
- [ ] Activar Sonar: cargar `SONAR_TOKEN` y `SONAR_HOST_URL` (`docs/calidad.md`)

### Estado al 07/10/2026, sobre `e22d75d` (histórico)

> Esta subsección **supersede** al párrafo del 30/08 que sigue y al "Próximo paso" del 29/09 del
> final de esta sección. Lo demás queda como historia.

`main` tiene **146 commits**, el último merge es `e22d75d` (PR #23) y está pusheado a
`Chapadiex/appKine-web`. El 07/10 entraron **18 PR, del #6 al #23**. Después de esa medición entró el **#24** (G-7, accesibilidad no textual), que no se volvió a medir acá. Queda abierto el **#4**
(historia clínica en pantalla: D-a, D-b, D-c), sin mergear.

|                  | Valor medido                                                                                                                                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cliente generado | **0.69.0** (`contractVersion` en los dos `environment`), igual que el contrato de `appKine-api` `main`. Se regeneró tres veces en el día: 0.63.0 (#6), 0.66.0 (#11) y 0.69.0 (#19)                                                                                                                                |
| Tests            | **128 archivos de spec / 1.348 tests, 0 fallos**, medidos con `npm ci && npm run test:ci` sobre `e22d75d` el 08/10. Cobertura st 91,07 % · rama 82,81 % · fn 87,29 % · ln 92,19 %, sobre el piso de 80 % en las cuatro; el chequeo de cableado del contraste pasa                                                 |
| E2E              | Ocho specs en `e2e/`: `auth-flujo`, `contexto-sin-fuga`, `errores-sin-internals`, `smoke`, los dos de agenda (con `route.fulfill`), `contraste` y `contraste-no-textual` (G-7, #24). **Ninguna pantalla del 07/10 tiene E2E**                                                                                     |
| Imagen Docker    | **G-3 cerrado** (#18): `Dockerfile` multi-stage → `nginx-unprivileged` (UID 101, puerto 8080, `HEALTHCHECK` en `/healthz`), proxy de `/api/` a `AKINE_API_URL` resuelto en runtime —el mismo bundle para todos los entornos—, SBOM CycloneDX embebido y job `imagen` en el CI. Detalle en `docs/imagen-docker.md` |

Features: `auth`, `organization`, `platform`, `resource`, `catalog`, `offering`, `person`,
`contracting`, `scheduling`, `clinical`, `billing` y, desde el 07/10, **`reporting`**.

Lo que el 07/10 puso en pantalla, con su PR:

| Paquete | Qué                                                                                                                                                                                                                                | PR       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| F-6     | Caja diaria de la sede, `/caja` (`caja:operate`): apertura, movimientos manuales, reversión, arqueo y cierre                                                                                                                       | #7       |
| E-4     | Recepción del día sobre la máquina de estados propia (DP-16): llegada, validación, Particular con motivo, espera, llamado y anulación                                                                                              | #8       |
| F-7     | Presentaciones a financiadores, `/presentaciones` y `/presentaciones/:id` (`cobro:register`): bandeja, armado, revisión, factura, débito, pagos y conciliación                                                                     | #9       |
| E-3     | Series de turnos: alta con previsualización, detalle `/agenda/series/:serieId` y cancelación con alcance                                                                                                                           | #10      |
| G-8     | Tablero de reportes, `features/reporting`, `/reportes` (`reporte:read`): fuente y criterio de fecha por indicador, secciones omitidas y CSV                                                                                        | #12      |
| A-7     | Consola de plataforma en `features/platform`, `/plataforma/solicitudes`, con `PlatformRoleStore` y `platformAdminGuard`                                                                                                            | #13      |
| E-6     | Prepago como anticipo: política en la oferta, aviso en la recepción y modo prepago del registro de cobro                                                                                                                           | #14      |
| B-3     | Cobertura aplicable por oferta (componente `app-cobertura-aplicable` en Coberturas del paciente), arancel por oferta y precios particulares `/servicios/ofertas/:ofertaId/precios`; filtro por oferta en el arancel efectivo (#23) | #15, #23 |
| B-5     | Sección de coberturas en el Paciente 360                                                                                                                                                                                           | #16      |
| A-10    | Impacto de desvinculación al revocar y turnos afectados al editar disponibilidad                                                                                                                                                   | #17      |
| E-8     | Bandeja de series `/agenda/series` (#20) y prepago visible antes del check-in (#21)                                                                                                                                                | #20, #21 |
| A-8     | Alta de sede con primer box y horario general en un acto; horario general en el calendario de la sede                                                                                                                              | #22      |

> **Nada de esto se verificó contra el backend real.** Cada uno de esos PR lo declara: los tests
> son unitarios con `HttpTestingController`, que no negocia contenido ni prueba que el servidor
> emita cada `problemType`. Es la misma deuda que el QA manual del §6 de `appKine-api`.

> **El defecto de contrato que destapó G-8.** El contrato 0.66.0 publicaba para los reportes los
> schemas del Paciente 360 (springdoc nombra por el nombre simple y los dos módulos usaban
> `IndicadorResponse`/`SeccionResponse`). #12 entró con un puente manual de tipos; el backend lo
> corrigió en 0.67.0 (`appKine-api` #58) y el puente se borró (`e62253f`). No quedan DTO manuales.

### Estado al 30/08/2026 (histórico)

**Rama `akine-01.02-identidad`, working tree CON cambios sin commitear** (30/08/2026). Nada
pusheado todavía: el remote `Chapadiex/appKine-web` existe, pero la rama es local. El conteo de
commits sale de `git log` y este archivo no lo repite: se desactualiza con su propio commit.
Cerradas 00.01, 00.02, 01.01, 01.02, 01.03, 02.01, 02.02, 02.03, 02.04, 02.05 y 02.06; 03.01 está
commiteada pero **no declarada cerrada**. Cliente generado y fijado en el contrato **0.13.0**.
**640 tests en 74 archivos**, lint limpio y los cuatro pisos de cobertura sobre 80 % (rama en
80,39 %, que es el más ajustado).

Features: `auth`, `organization`, `platform`, `resource`, `catalog`, `offering`, `person`.

> **Hay dos cosas distintas sin commitear en el árbol de trabajo.** Una es el frontend de **02.07**
> —la pantalla de habilitaciones de la oferta y los cambios de `offering`—, que quedó a medio hacer
> cuando esa etapa se escribió en paralelo con 03.01. La otra es la corrección del motivo opcional
> del 30/08 que describe el bloque de abajo. **No las mezcles en un commit.**

> **El motivo de la confirmación era obligatorio siempre, y eso dejaba una acción inejecutable.**
> `shared/components/confirmacion-con-motivo` tenía `Validators.required` fijo en el control. Las
> cuatro pantallas de baja que lo usan lo querían así, pero el padrón de personas rotula su campo
> "Motivo (opcional)" —el contrato lo declara `NOT_REQUIRED`— y con el campo vacío el botón no
> emitía nada: sin petición, sin error en consola, sin síntoma. RF-M07-008 no se podía ejecutar
> desde la pantalla. Ahora hay un input `motivoObligatorio` que **por defecto vale `true`**, y el
> validador se aplica en un `effect`: el valor de un signal input no está disponible en el
> inicializador del `FormControl`.
>
> **La lección es de dónde salió el hueco.** El spec del padrón verificaba el _texto_ del panel y
> nunca enviaba el formulario; y ninguna de las cuatro pantallas de baja afirmaba que el motivo
> vacío **bloquea** el envío. Un test que mira lo que la pantalla dice no prueba lo que la pantalla
> hace.

> **Los bloques de abajo son el registro por etapa y quedaron congelados en su fecha.** Los
> números de 01.02 —"3 commits", "sin commitear", cobertura del momento— describen ese cierre y
> no el estado de hoy: el de hoy es el párrafo de arriba. Mapa verificado del proyecto:
> `../appKine-api/docs/producto/PROJECT_MAP.md`.

> **Sin E2E desde 01.02.** `e2e/` sigue teniendo los mismos cuatro archivos —`auth-flujo`,
> `contexto-sin-fuga`, `errores-sin-internals` y `smoke`— y ninguna de las pantallas de espacios,
> catálogo, horarios ni servicios está cubierta. No es que no se corrieron: no existen.

> **El contraste de color ya está medido, y es un gate.** Lo que decía este bloque —"no está
> verificado en ninguna parte"— era cierto durante veinte etapas y dejó de serlo. `e2e/contraste.spec.ts`
> corre la regla `color-contrast` de axe contra **Chromium**, que sí calcula layout, sobre ocho
> estados de pantalla reales y en **los dos temas** (`npm run a11y:contraste`, job propio del
> pipeline). No necesita backend: la API se simula con `route.fulfill`, igual que los dos E2E de
> agenda.
>
> **La causa del hueco era más fea que el hueco.** El arnés de jsdom pedía `incomplete` en sus
> `resultTypes` desde 01.02 y **nunca leía ese array**: cuarenta auditorías pasaban en verde
> declarando un contraste que ninguna había podido medir. El censo instrumentado sobre los 110
> archivos de spec dio **58 `incomplete`, todos de `color-contrast`** — ninguna otra regla de las
> cinco etiquetas exigidas se queda sin veredicto bajo jsdom, así que el documento acertaba en el
> alcance y erraba en creer que "incomplete" se estaba mirando.
>
> Ahora `esperarSinViolaciones` **falla** ante cualquier `incomplete` que no esté en
> `REGLAS_SIN_VEREDICTO_EN_JSDOM`, un mapa de una sola entrada cuya justificación nombra dónde se
> mide de verdad. Y `scripts/check-contraste-medido.mjs`, encadenado a `npm run test:ci`, rompe la
> suite si alguien borra el spec de contraste, lo desconecta de `package.json`, deja de correr uno
> de los dos temas o amplía esa lista de tolerancias. La excusa y su contrapartida se sostienen
> entre sí o se caen juntas.
>
> **Resultado de la primera medición: cero violaciones de AA** en los 8 estados × 2 temas. Los
> ratios que la etapa de tokens había calculado a mano se confirman contra el navegador.

> **Dos huecos que la medición destapó y que el documento no preveía.**
>
> 1. **~~Ninguna tabla del producto es medible por una herramienta automática.~~ SALDADO el
>    12/10/2026** (rama `akine-web-tablas-y-movil`): el indicador de desborde dejó de ser un
>    degradé en el `background` y pasó a ser el **borde lateral** de `.tabla-scroll`, pintado con
>    `--color-desborde` (= `--color-borde-control`, 3:1) por una animación atada al propio scroll
>    (`animation-timeline: scroll(self inline)`). Vive afuera de la caja donde se recorta el
>    contenido, así que no oscurece ninguna letra, y axe mide todas las celdas sin `incomplete`: la
>    medición a mano (`FondoConDegrade`) se borró del arnés. Firefox, sin scroll-driven animations,
>    se queda con la barra de desplazamiento nativa. `contraste.spec.ts` suma el estado "tabla
>    desbordada, desplazada a la mitad". El `position: relative` que se agregó de paso arregló un
>    scroll horizontal de **página** en todas las tablas con un `.visualmente-oculto` adentro. El
>    texto original, como historia:
>
>    **Ninguna tabla del producto es medible por una herramienta automática.** La sombra que
>    anuncia el desborde horizontal está hecha con cuatro degradés en el `background` de
>    `.tabla-scroll`, y axe no puede aplanar un `background-image`: devuelve `incomplete` para
>    **cada celda que no traiga fondo propio**. Afecta a las **19 plantillas** que usan esa clase.
>    Se detectó porque las filas `.fila--revocada` **sí** se medían —pintan su propio fondo— y las
>    demás no. El arnés las mide contra el primer fondo opaco de la cadena en vez de darlas por
>    buenas, así que hay veredicto; lo que sigue **sin medir es la franja de ~14 px donde el
>    degradé sí pinta**, y ahí `--color-texto-suave` sobre la superficie oscurecida por
>    `--sombra-scroll` da **≈4,16:1 contra un mínimo de 4,5**. No se arregló porque el arreglo es
>    un rediseño: la técnica de sombra por degradé y la medición automática de contraste son
>    incompatibles sobre el mismo elemento, y poner fondo opaco a las filas —lo único acotado—
>    **tapa la sombra**, que es lo que ya le pasa hoy a las filas dadas de baja.
>
> 2. **axe no mide los controles deshabilitados, y nadie lo sabía.** WCAG 1.4.3 exime a los
>    componentes de interfaz inactivos, así que `color-contrast` los descarta antes de medirlos.
>    Se descubrió rompiendo `--color-deshabilitado` a propósito para comprobar que el gate lo
>    agarraba: **no lo agarraba**. Es decir que el estado más citado como problemático de
>    contraste es exactamente el que ninguna herramienta automática mira. Ahora lo mide el arnés
>    con la misma aritmética y el mismo mínimo; con el token real da **4,63:1** en claro.
>
> **Y lo que sigue sin cubrir:** WCAG **1.4.11** —contraste de lo que no es texto, 3:1: bordes de
> control, anillo de foco, bordes de pastilla— no lo mide ninguna regla automática de axe, y los
> estados `:hover` y `:focus-visible` tampoco se auditan.

### AKINE-00.01 — completada y verificada

Stack fijado: Angular **21.2.6** · Node 24.13 · npm 11.6 · Vitest 4 · Playwright ·
cliente generado con openapi-generator **7.24.0** (`typescript-angular`).

Evidencia: build OK · 4 tests unitarios · **5 E2E en verde contra el stack real**
(MySQL + Spring Boot + Angular).

<!-- PENDIENTE: agregar el remote de GitHub cuando se configure (el backend ya tiene
     https://github.com/Chapadiex/appKine-api.git) -->

### Rutas y comandos reales

```
appKine-web/
├── angular.json · package.json · tsconfig*.json
├── proxy.conf.json                    # /api → localhost:8080
├── openapi-generator.json             # config del generador
├── playwright.config.ts
├── scripts/check-contract-version.mjs
├── .prettierignore                    # excluye el cliente generado
├── .github/workflows/ci.yml
├── e2e/smoke.spec.ts
└── src/
    ├── environments/environment.ts · environment.prod.ts
    └── app/
        ├── app.ts · app.html · app.css · app.config.ts · app.routes.ts · app.spec.ts
        ├── api/generated/             # NO SE EDITA
        ├── core/
        │   ├── services/     auth-token.store.ts · tenant-context.store.ts · session.service.ts
        │   ├── interceptors/ auth.interceptor.ts · error.interceptor.ts
        │   ├── guards/       auth.guard.ts · context.guard.ts
        │   └── models/       rutas.ts
        ├── shared/{components,pipes,directives}/ · shared/pages/not-found/
        └── features/
            ├── auth/          # M02 — 7 pantallas (01.02)
            ├── organization/  # M01 — 3 pantallas (01.01)
            └── platform/      # pantalla de estado del baseline
```

```bash
npm start
```

Dev server en `http://localhost:4200` **con el proxy ya aplicado**. Usar siempre este
script, nunca `ng serve` pelado: sin el proxy, `/api` no resuelve.

```bash
npm run test:ci
```

Unitarios + **gate de cobertura** (falla bajo 80 %).

```bash
npm run lint
```

Incluye las reglas propias de AKINE y las de accesibilidad de plantilla.

```bash
npm run build
```

```bash
npm run api:generate
```

Regenera el cliente desde `../appKine-api/openapi/akine-api.yaml`.

```bash
npm run api:check
```

Verifica que `contractVersion` de `environment.ts` coincida con el contrato del backend.

```bash
npm run e2e
```

Requiere backend levantado. Playwright arranca el frontend solo.

### Decisiones de AKINE-00.01

| Decisión         | Elección                                           | Por qué                                                                            |
| ---------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Local API Switch | **Proxy de dev** (`proxy.conf.json`)               | Imposible commitear una URL de localhost. Nada que revertir tras el QA             |
| JWT              | **Access en memoria + refresh en cookie httpOnly** | AKINE maneja historia clínica: un XSS no puede leer memoria ni una cookie httpOnly |
| Generador        | openapi-generator `typescript-angular`             | El más maduro, output nativo de Angular                                            |
| Change detection | Zoneless + signals, declarado explícito            | Default de Angular 21                                                              |

> **Cuidado con el cliente generado y Prettier.** `src/app/api/generated/` está en
> `.prettierignore` a propósito: si Prettier lo reformatea, el gate de drift de CI falla
> en cada corrida porque el generador produce otro formato.

### AKINE-00.02 — completada

- [x] Commit inicial del baseline en `main`
- [x] **ESLint + `angular-eslint`**, con reglas propias de AKINE
- [x] **Umbral de cobertura al 80 %** (`scripts/check-coverage.mjs`). Medido: **98,7 %**
- [x] **Estructura de rutas y layout**: `App` es layout puro, páginas en `features/`, ruta 404
- [x] Tests de `core/`: stores de token y contexto tenant, ambos interceptores
- [x] **ADRs** en `docs/adr/` — 5 decisiones
- [x] Reporte reproducible: `../appKine-api/docs/producto/baseline-report.md`

**37 pruebas** (30 unitarias + 7 E2E). Cobertura 98,7 % statements, 92,3 % branches.

Reglas de lint propias:

| Regla                                                         | Qué previene                                                          |
| ------------------------------------------------------------- | --------------------------------------------------------------------- |
| `no-restricted-globals` sobre `localStorage`/`sessionStorage` | Que el token de historia clínica quede legible para un XSS (ADR-0001) |
| `no-console` (salvo `warn`/`error`)                           | Un dato clínico en la consola del navegador                           |
| `templateAccessibility`                                       | Incumplir WCAG 2.1 AA                                                 |

> El cliente generado está excluido de ESLint **y** de Prettier. Lintearlo o formatearlo
> rompe el gate de drift del pipeline en cada corrida.

### AKINE-01.01 — completada

Commit `9c3697c`. Primera feature de negocio: `features/organization` con tres pantallas
(`context-selector`, `organization`, `subscription`), cliente regenerado desde el contrato
**0.2.0** y 9 specs unitarias más la E2E.

> Ninguna de las tres pantallas era ejercitable de punta a punta al cerrar la etapa: sin login
> no había forma de obtener un contexto. Eso lo destraba 01.02.

### AKINE-01.02 — construida, sin commitear

Feature `auth` (M02) con **7 pantallas**: `ingresar`, `registro`, `activar`,
`reenviar-activacion`, `olvide-mi-contrasena`, `restablecer`, `sesion-expirada`. Se monta bajo
`/auth` con `loadChildren` y **sin guards**: son las únicas rutas que un usuario anónimo tiene
que poder abrir, y los enlaces de correo entran por `auth/activar` y `auth/restablecer`.

`core/services/session.service.ts` concentra la sesión: canje del refresh con **cola
single-flight** (`refreshEnVuelo`, línea 79) y rotación estricta del lado del backend
(documentada en la línea 137). `core/guards/auth.guard.ts` y `context.guard.ts` quedan
cableados en `app.routes.ts`: `authGuard` en `/seleccionar-contexto`, los dos en
`/organizacion`.

Cliente regenerado desde el contrato **0.3.0** (5 servicios y 12 modelos nuevos),
`contractVersion` subido en ambos `environment*.ts`.

**20 specs · 169 `it()`.** Cobertura del reporte en `coverage/akine-web/coverage-summary.json`:
**97,14 % statements · 97,45 % líneas · 97,85 % funciones · 88,98 % ramas**. Los E2E siguen
siendo 7 `test()` en `e2e/smoke.spec.ts`: **ningún flujo de auth está cubierto por E2E**.

> **El repo no tiene ningún commit de 01.02**: 64 rutas sin commitear en la rama
> `akine-01.02-identidad`. El cliente generado apunta a un contrato 0.3.0 que el backend
> tampoco commiteó todavía; la regla de coordinación §4 del workspace pide publicar primero
> del lado del backend.

Reglas que esta etapa dejó fijadas y que las siguientes heredan:

| Regla                                                                                          | Por qué                                                                                                     |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Las rutas de `auth` van **sin guards**                                                         | Un `authGuard` ahí deja la aplicación sin ninguna ruta alcanzable sin sesión                                |
| El token de la URL (`?token=...`) **no se persiste** en ninguna de las dos pantallas de correo | Es lo único que un correo puede abrir; guardarlo lo deja sobreviviendo a la navegación                      |
| Un solo canje de refresh en vuelo: **cola single-flight** en `SessionService`                  | La rotación del backend invalida el refresh presentado; dos canjes en paralelo se pisan y cierran la sesión |
| Los guards son **UX, no seguridad**                                                            | La autoridad de permisos es el backend, que rechaza igual si se llega por URL directa                       |
| Falta de contexto se resuelve mandando a `/seleccionar-contexto`, no mostrando un 403          | Sin eso la pantalla se abre vacía y el usuario no tiene cómo salir                                          |

### Próximo paso

> **Reescrito el 07/10/2026.** El del 29/09 pedía regenerar el cliente desde `0.29.0`: ya está en
> `0.69.0`, igual que el contrato.

1. **Verificar contra el backend real** lo que entró el 07/10 (QA manual del §6 de `appKine-api`,
   G-12) y escribir los E2E de las verticales que no tienen ninguno: clínica, F3, caja,
   presentaciones, recepción y series.
2. **Activar el job E2E del CI (G-9):** esperaba la imagen Docker, y las dos ya existen (backend
   `appKine-api` #29, frontend #18).
3. **Mergear o cerrar el PR #4** (historia clínica en pantalla, D-a a D-c), abierto desde antes del
   07/10.
4. **Las pantallas que siguen faltando:** anulación, reintegro e imputación posterior de cobros
   (F-3), edición de las prácticas de una oferta (A-9), alertas de consumo y selector de
   autorización (D-f), reprogramación de serie con alcance, reintento de notificaciones, y egresos
   y pagos a profesionales (el cliente tiene `EgresosService` y ningún feature lo usa).

Pendientes que arrastra el frontend:

- [ ] E2E de todo lo posterior a 01.03: espacios, catálogo, horarios, servicios y padrón. **Ninguno existe**
- [ ] Protección de rama en `main`. **Pushear ya está hecho** desde el 29/09 (`94d5a9c` en `Chapadiex/appKine-web`); falta protegerla en GitHub
- [ ] Activar el job E2E del pipeline (listo y comentado). Ya no espera nada: las imágenes de los dos repos existen desde el 07/10 (G-9)
- [ ] Regla de ESLint que prohíba imports entre features (ADR-0004, hoy depende de revisión)
- [ ] Completar los `PENDIENTE(F1)` de `.claude/qa-config.md`
- [ ] `src/app/features/organization/organization.routes.spec.ts` no pasa `format:check`. Preexistente, sin relación con ninguna etapa reciente
- [x] ~~Endpoint que diga si el usuario tiene rol de plataforma~~: existe desde A-7 (`GET /me/platform-role`, contrato 0.64.0) y lo consume `PlatformRoleStore` (#13). La pantalla de servicios todavía no lo usa para ocultar acciones

## 8. Checklist de cierre de tarea

- [ ] Tests de lo tocado en verde en local
- [ ] **El CI del PR** en verde, con los E2E
- [ ] Verificado en la app real (`/run` o Playwright), no solo en tests
- [ ] `/simplify` corrido
- [ ] `/code-review` sin hallazgos abiertos
- [ ] Cliente API regenerado si cambió el contrato
- [ ] Accesibilidad AA verificada en pantallas nuevas
- [ ] Local API Switch revertido si se tocó
- [ ] `superpowers:verification-before-completion` con evidencia real
- [ ] `mem_save` de decisiones y descubrimientos
- [ ] `mem_session_summary` antes de cerrar
