# CLAUDE.md — Apaña

Plataforma de gestión personal (finanzas, suscripciones, agenda, personas, compras, vehículos,
salud). Ver `README.md` para stack, puesta en marcha y despliegue.

> **Este archivo se mantiene vivo.** Al terminar cada cambio (feature, fix, migración, decisión),
> actualiza las secciones afectadas: *Estado*, *Mapa del código*, *Trampas conocidas*,
> *Pendientes* y agrega una línea en *Historial*. Corto y verificable: nada que se deduzca
> leyendo el código, solo lo que ahorra tiempo o evita errores.

## Reglas de trabajo

- Rama de trabajo: **`main`**, directo (sin ramas ni PR por ahora).
- Una fase a la vez. Cambios estructurales: proponer plan y esperar OK.
- Al terminar: correr pruebas y builds de front y back, y reportar qué quedó probado y qué no.
- Nunca afirmar que algo funciona si no se probó.
- No correr migraciones contra producción ni comandos destructivos sin permiso explícito
  (las corre la persona con `! npm run db:migrate:deploy --prefix backend`).
- No hacer push si hay migraciones sin aplicar que el código nuevo necesita: rompería producción.
- Nunca commitear cartolas, estados de cuenta ni datos reales; las pruebas usan datos inventados.

## Arquitectura

- **Front** (`src/`): Angular 21 standalone + signals, Bootstrap 5.3 con tokens propios
  (`src/styles/_tokens.scss`). Supabase se usa **solo para la sesión** (`core/supabase.ts`).
- **Back** (`backend/`): Fastify 5 + Prisma 7 + Zod. Un módulo por dominio en
  `backend/src/modules/<dominio>/` (`*.repository.ts` + `*.routes.ts` + `*.types.ts`). Las
  dependencias se inyectan en `buildApp` (`app.ts`), así las pruebas usan repositorios en memoria
  (`src/test/fakes.ts`, `src/test/fake-people.ts`). `main.ts` arma las reales.
- **Vercel**: `api/index.mjs` → `backend/dist/vercel.js`. Rutas de la API con prefijo `/api`.
  `vercel.json` reescribe `/api/:path*` → `/api?__path=…` y `vercel.ts` restaura la URL original.
- **Base**: Supabase Postgres, schema `app`. Host del pooler: `aws-1-us-west-2.pooler.supabase.com`
  (6543 = app/`DATABASE_URL`, 5432 = migraciones/`DIRECT_URL`).

## Seguridad (no negociable)

- Toda tabla nueva vive en el schema `app`, con `ENABLE ROW LEVEL SECURITY` en su migración
  (más el bloque `REVOKE` para `anon`/`authenticated`, copiar de una migración existente).
- Toda consulta filtra por `userId` tomado de `currentUser(request)`, **nunca** de un parámetro
  del cliente. Cada endpoint nuevo lleva una prueba de que el usuario B no ve lo del A.
- Única excepción sin sesión: `GET /api/public/splits/:token` (enlace de invitados, código de
  192 bits, revocable, sin datos de contacto). Cualquier ruta pública nueva necesita el mismo cuidado.
- Excepciones al filtro por dueño: `/api/people/shared/*` (grupos de otro donde el dueño te
  enlazó como amigo). Filtra por `split_participants.linked_user_id = currentUser`, nunca expone
  `contactId`, `shareToken` ni ids de cuenta, y solo deja informar pagos propios (`confirmed=false`).
  Y `/api/chats/*`: amigos (clave de la conversación armada con `currentUser` + amigo; escribir exige
  amistad vigente) y grupos (dueño o `linked_user_id`). Los mensajes nunca llevan `authorId`.
- Amigos: solo ven nombre, cumpleaños (día y mes) y teléfono **solo si el otro activó `share_phone`**.
  Nunca correo, año ni otros módulos. El apodo que uno le pone a un amigo es privado (no se lo ve el amigo).
- Dinero: `BigInt` en unidad mínima + `currency`. Nunca `Float`/`number` con decimales.
- Fechas: `timestamptz` para instantes, `date` para días; zona por defecto `America/Santiago`.
- La bitácora (`AuditRepository.record`) guarda acciones e identificadores, **nunca** valores
  personales, financieros ni médicos (hay pruebas que lo verifican por módulo).
- Secretos solo en `backend/.env` / Vercel. El front solo conoce la clave **publicable**.
- Al agregar un módulo con datos: sumarlo a `AccountRepository.deleteAllData` y a `/me/export`.
- Archivos (boletas, documentos): subida directa a Supabase Storage con URL firmada; nunca a
  través de la función (límite de payload de Vercel ~4,5 MB). Las cartolas se leen en el
  navegador y **no** se guardan: solo los datos.

## Diseño

- Español de Chile, tuteo estándar. Formatos: `core/format/format.ts` (CLP, fechas por zona).
- Base monocromática estilo shadcn/ui (tokens en `_tokens.scss`): canvas `#f5f5f5`, tarjetas
  blancas con hairline `#e5e5e5` + sombra sutil, barra lateral `#fafafa`, acción principal negra
  (`btn-primary` = `#171717`), `btn-outline-primary` = borde hairline, inputs con relleno gris.
  Tipografía Geist (`@fontsource-variable/geist`), cuerpo 14px, títulos peso 600 con tracking negativo.
- Radios: 18px botones/inputs/badges, 24px tarjetas/modales, 10px anidados, 6px pequeños.
- Texto secundario = `$apana-ink-soft` (`#525252`); nunca más claro que `$apana-mid` (`#737373`,
  solo placeholders).
- Color solo como acento: cada módulo tiene el suyo (`$apana-modules`, CSS `--apana-module-<clave>`)
  para íconos, avatares y detalles pequeños; pestañas/toggles activos van en negro. Verde/rojo solo
  para estados. Sin degradados.
- Responsivo siempre: móvil (barra inferior), tablet, escritorio (barra lateral).
- Estados vacíos honestos: nunca cifras de ejemplo en el dashboard.
- Enlaces de volver (← Mensajes, ← Gastos compartidos): clase `.apana-back` (botón fantasma gris, sin subrayado).
- Rojo de domingos/feriados = `--bs-danger` (`#e7000b`, también destructivo/errores).

## Estado (actualizar al cerrar cada cambio)

| Módulo | Estado | Dónde |
|---|---|---|
| Base (auth, perfil, export, borrar cuenta, bitácora) | ✅ | `modules/profile`, `account`, `audit` |
| Finanzas: cuentas, movimientos, cuotas, estados de cuenta, suscripciones (correo + notas), resumen, importación BCh/CMR/Santander | ✅ | `modules/finance`, `features/finanzas` |
| Agenda: calendario, feriados CL, pagos del mes con estado pagado/por pagar/sin confirmar, cumpleaños | ✅ | `features/agenda`, `core/calendar`, `GET /finance/calendar` |
| Personas: contactos + cumpleaños, gastos compartidos (iguales / montos / ítems de boleta, propina 10 %), saldos, pagos, enlace invitados, exportar a Excel / Google Sheets | ✅ (sin probar en navegador) | `modules/people`, `features/personas`, `features/public` |
| Personas etapa 3: amigos (invitación por enlace o QR), cumpleaños propio, grupos compartidos con amigos (ven, informan pagos, el dueño confirma, recordatorio) | ✅ (sin probar en navegador) | `modules/friends`, `people.shared.routes.ts`, `features/personas/amigos.ts`, `compartido-conmigo.ts`, `unirse.ts` |
| Finanzas → Deudas: me deben / debo, con abonos o plan en cuotas mensuales, días sin pagar, cuotas atrasadas y fecha de pago; suma los saldos de gastos compartidos (propios y de amigos), todo en CLP, por persona y en la lista de contactos | ✅ (sin probar en navegador; migración pendiente) | `modules/debts` (`/finance/debts`), `features/finanzas/deudas.*` |
| Finanzas → Cuentas fijas: agua, luz, internet… con monto estimado, pago real de cada mes ("Pagada"), suman al gasto base, en Agenda y próximos pagos | ✅ (sin probar en navegador; migración pendiente) | `modules/bills` (`/finance/bills`), `features/finanzas/cuentas-fijas.*` |
| Chat: entre amigos (ex amigos = solo lectura) y por grupo de gastos, no leídos en la navegación | ✅ (sin probar en navegador) | `modules/chat`, `features/personas/chat-thread.ts`, `mensajes.ts`, `chat.service.ts` |
| Salud fase A: consultas por especialidad, "repetir en" 1/6/12 meses o fecha a mano, próximos controles ("Ya fui"), en la Agenda | ✅ (sin probar en navegador; migración pendiente) | `modules/health` (`/health/visits`), `features/salud` |
| Salud fase B: recambios cada N días ("Los cambié hoy") y medicamentos cada N horas (tomada/omitida por toma), pestaña "Remedios y recambios" y tarjeta en Inicio | ✅ (sin probar en navegador; migración pendiente) | `health.trackers.*` (`/health/trackers`), `features/salud/trackers.*` |
| Salud fase C (documentos en Storage) | ⏳ | plan acordado: ver *Pendientes* |
| Compras, Vehículos | ⏳ | `layout/navigation.ts` → `UPCOMING_MODULES` |

## Mapa del código (lo que no es obvio)

- Lectores de cartolas: `src/app/features/finanzas/import/` (un archivo por banco; PDF con
  pdfjs-dist 6 lazy, Excel con SheetJS desde el CDN). Dedupe por SHA-256 en `movementKeys`/`planKey`.
- Regla de cuotas: última cuota = total − (N−1)×cuota salvo que el banco informe la N/N
  (`lastInstallmentAmount`). Mes de la cuota n = mes del vencimiento del estado de cuenta.
- Gasto del mes = `expense` por fecha + cuotas que vencen ese mes. `transfer` y `card_payment` no son gasto.
- Gasto base: las suscripciones en USD/EUR se suman convertidas a CLP con el dólar/euro observado
  (`lib/exchange-rates.ts`, API pública mindicador.cl, caché 6 h, timeout 3 s; si cae, usa el último
  valor o deja la suscripción fuera del total y lo dice). Tipo de cambio como entero ×1e6, nunca float.
  Solo cuando la moneda principal es CLP; los meses siguientes usan el valor de hoy. El mismo valor se
  muestra en el apartado "Tipo de cambio" (`features/finanzas/tipo-cambio.ts`, al final del Resumen).
- Reparto de gastos: `backend/src/modules/people/split.math.ts` es la fuente de verdad. Hay una
  **copia** en `src/app/features/personas/split.math.ts` para la vista previa: si cambias uno,
  cambia el otro (las pruebas de ambos usan los mismos casos).
- Planillas: `shared/export/spreadsheet.ts` (`downloadXlsx`, montos como `money(valor, moneda)` → número con formato por moneda).
  Deudas → Excel por persona o de todos: `features/finanzas/debts-export.ts` (Resumen en CLP, Deudas, Abonos, Cuotas, Gastos compartidos;
  incluye lo pagado). Sus pruebas importan `deudas.ts`: correr con `npm test` (ng test), no con `npx vitest` directo.
- Exportar grupo: `features/personas/group-export.ts` (hojas Resumen/Gastos/Ítems/Pagos; .xlsx con SheetJS en carga diferida).
  "Abrir en Google Sheets" **no** usa la API de Google: copia el grupo como tabla (TSV) al portapapeles y abre `sheets.new`
  para pegarlo. Los montos van como número solo en la planilla (ahí se pierde la regla BigInt, a propósito).
- Feriados: `core/calendar/holidays-cl.ts` (por ley; solsticio tabulado 2021–2035; 2 de enero si cae lunes, Ley 20.983). No incluye
  regionales ni de elecciones.
- Esquemas Zod compartidos (dinero, día, texto, correo): `backend/src/lib/schemas.ts`.
- Lista base de tarjetas/cuentas (CMR, Santander, MACH…): `ACCOUNT_PRESETS` en `finance.models.ts`.
- Amistades: una fila por par con `user_a_id < user_b_id` (`orderedPair`, con CHECK en la base).
  Terminar la amistad o borrar la cuenta deshace `linked_user_id` y `friend_user_id` en ambos sentidos.
- Pagos informados por amigos: `split_settlements.confirmed=false`; `groupView` los excluye de saldos
  y el enlace público no los muestra. Recordatorio = `split_participants.reminded_at` (1 cada 20 h).
- Cumpleaños de Agenda/Inicio: `PeopleService.birthdayPeople()` junta contactos + amigos sin duplicar
  (`features/personas/friends.ts`). Validación compartida del cumpleaños: `backend/src/lib/birthday.ts`.
- Deudas: saldo, estado y `paidAt` se derivan de los abonos (`debtView` en `debts.routes.ts`), no se
  guardan. Días sin pagar = hoy − (último abono ?? fecha de la deuda), calculado en el front. El nombre
  de la persona se guarda aunque venga de un contacto (si se borra el contacto, `contact_id` queda null).
  Plan en cuotas: `installments` + `first_due_date` (ambos o ninguno, CHECK en la base). El calendario no se guarda:
  `installmentSchedule` (`debts.math.ts`) lo arma con los abonos cubriendo las cuotas en orden; la vista previa del
  formulario (`splitInstallments` en `deudas.ts`) repite la regla de la última cuota. Atrasadas = vencidas antes de hoy (front).
  Formulario: el monto puede ser el total o el valor de la cuota (total = cuota × N) y, al crear, "¿cuántas ya pagaste?"
  (`paidInstallments`, solo en POST): el servidor anota un abono por cuota en su vencimiento. Con cuotas pagadas la fecha
  pedida es la de la **próxima** cuota; `resolvePlan` (`deudas.ts`) calcula la primera hacia atrás y adelanta "¿Desde cuándo?" si hace falta.
- Nombre de un amigo en un grupo: lo fija el **servidor** desde el perfil del amigo (`friendNames` en `people.routes.ts`), nunca el
  apodo. El apodo solo se muestra en la vista del dueño (cruce en el front con `friends()`). Grupos anteriores pueden tener apodos guardados.
- Cerrar sesión: `AuthService.onSignedOut(fn)` avisa con el botón, un 401, el evento de Supabase o al eliminar la cuenta; Profile y Chat
  se limpian ahí. La API responde 401 solo con token inválido (`isInvalidTokenError`); si falla el JWKS/red, 503 `AUTH_UNAVAILABLE`.
- Eliminar cuenta: `AuthAdmin.isConfigured()` se revisa **antes** de borrar; sin `SUPABASE_SECRET_KEY` responde 503 y no toca datos.
- Cuentas del hogar (antes "cuentas fijas") en USD/EUR se convierten como las suscripciones (`foreignBills`, `excluded` si no hay tipo de cambio).
  Pestañas de Finanzas: "Bancos y tarjetas" (`/finanzas/cuentas`) y "Cuentas del hogar" (rutas sin cambios).
- Salud: "Ya fui" es atómico (`createVisitCompleting`); tomas sin marcar siguen visibles 24 h (`pendingDoses`); "Los cambié" no acepta días
  futuros. La tarjeta de Salud de Inicio vive en `dashboard/health-highlights.ts`. `/chats/unread` usa `unreadCount` (una consulta).
- Instalable (pantalla de inicio): `public/manifest.webmanifest`, íconos en `public/icons/` + `apple-touch-icon.png` (fondo completo, iOS
  redondea solo) y etiquetas `apple-*` en `index.html`. **Sin service worker** (nada de caché offline que deje versiones viejas).
  `core/pwa/install.service.ts` captura `beforeinstallprompt` al arrancar; Ajustes → "Instalar en tu celular" (botón en Android, pasos en iPhone).
  Los íconos tienen caché de 1 año en Vercel: si cambian, cambiarles el nombre.
- Selector de persona en Deudas: `personChoices` (`debts.overview.ts`) agrupa "Ya te deben/Ya les debes" (con lo pendiente),
  otras personas de tus deudas y contactos sin deudas. El valor es `personKey` (id de contacto o `nombre:<minúsculas>`).
- Deudas + gastos compartidos: `GET /finance/debts/overview` = deudas a mano + `groupDebts` (`debts.groups.ts`), que **no se guardan**:
  salen de las transferencias de `groupView` donde participas (propios: `isMe`; de amigos: `linked_user_id`). Grupo saldado = historial
  con los pagos confirmados entre ustedes. Persona = tu contacto (por `contactId` o por amistad vía `friend_user_id`) o el nombre; en grupos
  de otros solo se cruza por amistad y nunca salen ids de cuenta. Todo lleva `pendingClp` (USD/EUR al observado; null si no hay tipo de cambio)
  y el front suma en pesos (`features/finanzas/debts.overview.ts`: totales, por persona y saldo en la lista de Contactos).
- Chat: `thread_key` = `friend:<a>:<b>` (par ordenado) o `group:<id>` (CHECK en la base). Sin tiempo
  real: el front pregunta cada 4 s con la conversación abierta (`?after=`, inclusive, se dedupe por id),
  15 s en la lista y 30 s para el contador (`ChatService.watchUnread`, en el Shell). Responder marca
  como leído. Los mensajes de grupo caen con el grupo (FK cascade); la bitácora no guarda el texto.
- QR de invitación: `qrcode` (carga diferida) genera la imagen en el navegador; nunca usar un servicio
  externo de QR (el enlace es un código de un solo uso). `qrcode`/`dijkstrajs` van en `allowedCommonJsDependencies`.
- Apodo de un amigo = `nickname` del contacto enlazado (`PUT /friends/:id/nickname`; si no hay contacto, lo crea
  con el nombre del amigo y lo enlaza). `friendName()` muestra el apodo primero. Teléfono propio: `profiles.phone`
  + `share_phone` (apagado por defecto); `listFriends` lo entrega solo si está activo.
- Personas → Amigos: lista estilo agenda (búsqueda, letras, fila que se despliega) y selector superior
  "Amigos | Mensajes" (`amigos-tabs.ts`). Mensajes ya no es pestaña propia: la pestaña Amigos queda activa
  en `/personas/mensajes*` y lleva el contador de no leídos.
- Salud: `addMonths` (31 ene + 1 mes = 28 feb) vive en `health.routes.ts` y tiene una **copia** en
  `features/salud/salud.models.ts` para la vista previa: si cambias una, cambia la otra (mismos casos de prueba).
  `next_date` se guarda (se puede elegir a mano); con `repeatMonths` y sin `nextDate` lo calcula el servidor.
  "Ya fui" = `POST /visits` con `completesVisitId` (marca `next_done` en la anterior). Agenda muestra controles
  pendientes y horas agendadas (consultas con fecha futura). La bitácora solo guarda nombres de campos.
- Salud fase B: `health_trackers` (kind `replacement` | `medication`, CHECK en la base) + `health_tracker_events`. Recambio: ciclo
  desde max(inicio, último "changed"). Medicamento: la toma n.º n = inicio + n×N horas **de reloj** (sin zona, en la del perfil);
  se marca por número (`PUT /trackers/:id/doses/:n`). Cambiar día/hora/cada cuánto borra las tomas marcadas (los números ya no
  calzan). La lista trae los últimos 60 eventos; la exportación, todos. `lastDoseNumber` (back) tiene **copia** `doseCount` en
  `trackers.models.ts`. Salud usa `?vista=remedios` para la pestaña (Inicio enlaza ahí).
- Inicio: "Primeros pasos" se esconde cuando están todos listos; tarjeta Salud = tomas por marcar, próxima toma (24 h),
  recambios a ≤3 días y controles a ≤30 días.
- Cuentas fijas: `bills` + `bill_payments` (uno por cuenta y mes, `period` = día 1). Cálculos en `modules/bills/bills.math.ts`
  (vence en el mes, estimado = promedio redondeado de los últimos 3 pagos o el monto anotado). Gasto base = suscripciones +
  cuentas fijas (lo pagado o el estimado) + cuotas. **No** crean movimientos (con la cartola se contarían dos veces): no tocan
  "gasto del mes". En la Agenda quedan "pagadas" solo si se anotó el pago (no se cruzan con movimientos).
- Destino tras registrarse/Google: `core/auth/pending-redirect.ts` (localStorage), lo usa `auth-callback`.
  Registro sin confirmar correo ("Confirm email" apagado en Supabase): `signUp` trae sesión y `register.ts`
  navega directo al destino; si no trae sesión (correo ya registrado) muestra "revisa tu correo".
- Contraseña: solo se cambia desde el enlace del correo. `AuthService.recovering` se activa con el evento
  `PASSWORD_RECOVERY` (sessionStorage) y `updatePassword` lo exige; Perfil solo envía el enlace.
  El bloqueo real del lado servidor es "Secure password change" en el panel de Supabase.
- Config de Auth (Site URL, Redirect URLs, confirmación, plantillas de correo) vive solo en el panel de
  Supabase, no en el repo. Site URL = dominio de producción; si un `emailRedirectTo` no está en la lista
  de Redirect URLs, Supabase cae al Site URL.

## Trampas conocidas

- **Plantillas Angular no aceptan literales BigInt** (`0n`): usar un helper (`sign(x) > 0`).
- Variables vacías en `.env` (`CLAVE=`) cuentan como no definidas (`config/env.ts`).
- `prisma migrate dev` no sirve sin Docker: generar SQL con `prisma migrate diff` (ver README),
  agregar RLS a mano, y revisar que no haya `DROP`.
- En Windows no hay `python`; para ediciones con scripts usar `node`.
- `NODE_ENV=production` en Vercel hacía que `npm ci` omitiera devDependencies (`ng: command not found`).
  Por eso `installCommand` usa `--include=dev`. No hace falta definir `NODE_ENV` en Vercel.
- La API exige `SUPABASE_SECRET_KEY` cuando `NODE_ENV=production`: sin ella la función se cae al
  arrancar (`FUNCTION_INVOCATION_FAILED` hasta en `/api/health`).
- El `tsconfig` del backend excluye `*.test.ts`: el typecheck no revisa las pruebas (vitest sí).
- `prisma migrate diff --from-config-datasource` compara con la base real (que puede ir atrasada).
  Para generar solo lo nuevo: copiar el schema antes de editarlo y usar `--from-schema <copia>`.
- `await import()` de un paquete CommonJS (`qrcode`) en el bundle solo trae `default`: los nombres
  sueltos (`const { toDataURL } = …`) llegan `undefined`. Usar `(mod.default ?? mod).fn`.
- Íconos: Font Awesome **Free 7** casi no trae estilo `fa-regular` (ej. `fa-pills`, `fa-user-doctor` no existen así):
  se ven como un cuadrado. Usar `fa-solid` salvo que exista `node_modules/@fortawesome/fontawesome-free/svgs/regular/<nombre>.svg`.
- npm 11 bloquea scripts de instalación: tras `npm ci` en `backend`, correr `npx prisma generate`.
- Tras cambiar `schema.prisma` (o hacer pull de un cambio): `npx prisma generate` en `backend` y reiniciar
  `dev:api`. Síntoma de cliente viejo: `Unknown field … for select` o `prisma.<modelo>` undefined.

## Pendientes

- Aplicar las migraciones pendientes (`db:migrate:status`): `20261129000000_debts`, `20261130000000_profile_phone`,
  `20261201000000_health_visits`, `20261202000000_bills`, `20261203000000_health_trackers`, `20261204000000_debt_installments`; luego push.
- Salud fase B, después: recambios y tomas en la Agenda, aviso push/correo de la toma.
- Salud fase C: documentos (PDF/JPG/PNG ≤10 MB) en bucket privado de Storage con URL firmada, asociables a una
  consulta; borrar archivos al eliminar la cuenta (requiere `SUPABASE_SECRET_KEY`).
- Panel de Supabase → Auth: apagar "Confirm email", Site URL = dominio de producción, agregar
  `<dominio>/auth/callback` y `<dominio>/auth/nueva-clave` a Redirect URLs, plantillas en español,
  activar "Secure password change".
- Probar en iPhone: agregar a inicio, que abra sin barra de Safari y que la sesión se mantenga (ingreso con Google dentro de la app instalada).
- Probar el chat en navegador con dos cuentas (amigos y grupo, móvil y escritorio).
- Chat, después: aviso push/correo, borrar mensajes propios, Supabase Realtime si el sondeo queda corto.
- Probar en navegador: importación (worker de pdf.js), Agenda, Personas, el enlace público y
  amigos (invitar → aceptar con otra cuenta, incluido registro nuevo desde el enlace).
- Revisar en navegador el rediseño monocromático (todas las pantallas, móvil y escritorio).
- Recordatorios solo dentro de la app: falta aviso por correo/push.
- `SUPABASE_SECRET_KEY` vacía en `backend/.env` (sin ella no funciona eliminar cuenta; obligatoria en producción).
- Ideas acordadas para después: marcar pagos como "revisado" a mano, foto de boleta con IA,
  propina con porcentaje elegible.

## Historial (más reciente arriba, una línea por cambio)

- 2026-12-10 · Deudas: Excel con el detalle por persona (o de todos): deudas, abonos, cuotas y gastos compartidos, también lo pagado.
- 2026-12-09 · Apaña instalable en la pantalla de inicio (iPhone y Android), con instrucciones en Ajustes.
- 2026-12-09 · Revisión completa de módulos (~90 arreglos): apodo ya no se filtra a amigos, editar deuda con contacto, borrar cuenta sin clave no borra datos, 503 en vez de cerrar sesión si falla Supabase, pagos dobles en grupos, signos/monedas en Movimientos, cuentas del hogar en USD, tomas de remedios, confirmaciones y textos más claros.
- 2026-12-09 · Gastos compartidos: descargar Excel y abrir en Google Sheets (copiar y pegar). Deudas: selector con quienes ya te deben / les debes y "+" por persona.
- 2026-12-07 · Deudas suma los gastos compartidos (me deben / debo por grupo, saldados como historial), todo en CLP, por persona y en Contactos.
- 2026-12-01 · Deudas en cuotas: ingresar el valor de la cuota en vez del total, y en qué cuota vas (las pagadas quedan como abonos).
- 2026-11-30 · Fix íconos como cuadrados en estados vacíos (pedían estilo regular, que Font Awesome Free no trae).
- 2026-11-30 · Deudas en cuotas (me deben y debo): N cuotas mensuales, abonos cubren las cuotas en orden, atrasadas en rojo.
- 2026-11-27 · Finanzas: pestañas en grilla (4 columnas en celular, barra que salta de línea en escritorio), sin deslizar.
- 2026-11-27 · Salud fase B: recambios (lentes…) y medicamentos cada N horas, con tarjeta en Inicio. Inicio esconde "Primeros pasos" completos.
- 2026-11-27 · Enlaces de volver con estilo propio (`.apana-back`), ya no como link subrayado.
- 2026-11-27 · Finanzas → Cuentas fijas (agua, luz, internet…): pago de cada mes y suman al gasto base, Agenda y próximos pagos.
- 2026-11-27 · Salud fase A: consultas por especialidad con "repetir en" y próximos controles, también en la Agenda.
- 2026-11-27 · Amigos como lista de contactos (búsqueda + letras) con selector Amigos | Mensajes arriba.
- 2026-11-27 · Amigos: apodo propio (en el contacto enlazado) y teléfono en el perfil, compartido solo si lo activas.
- 2026-11-27 · Perfil: la contraseña solo se cambia con el enlace del correo.
- 2026-11-27 · Amigos: un solo enlace de invitación a la vista (reusa el sin usar; "Crear otro enlace" y anular anteriores).
- 2026-11-27 · Registro entra directo si Supabase no exige confirmar correo (invitados van al tiro a aceptar).
- 2026-11-27 · Fix QR de invitación: el import diferido de `qrcode` solo trae `default`.
- 2026-11-27 · Celular: invitaciones con botones bajo el enlace, chat al alto de la pantalla, gasto base sin scroll.
- 2026-11-27 · Finanzas → Deudas: quién me debe y a quién le debo, con abonos y días sin pagar.
- 2026-11-27 · Finanzas → Resumen: apartado "Tipo de cambio" (dólar y euro observados con variación), `GET /finance/exchange-rates`.
- 2026-11-27 · Gasto base suma suscripciones en USD/EUR convertidas al dólar/euro observado.
- 2026-11-26 · Chat entre amigos y por grupo de gastos (sondeo, no leídos, exportación y borrado de cuenta).
- 2026-11-26 · Amigos: QR de la invitación (generado en el navegador).
- 2026-11-26 · Rediseño monocromático (DESIGN.md estilo shadcn/ui, híbrido con colores de módulo), fuente Geist.
- 2026-11-25 · Amigos: invitación por enlace, cumpleaños propio compartido, grupos compartidos con pagos por confirmar y recordatorio.
- 2026-11-26 · Personas: contactos/cumpleaños, gastos compartidos estilo Tricount, enlace invitados.
- 2026-11-25 · Suscripciones con correo y notas; lista base de tarjetas; fix variables `.env` vacías.
- 2026-11-25 · Agenda: calendario con feriados CL y pagos del mes cruzados con movimientos.
- 2026-11-25 · Finanzas completa + importación de cartolas; fix "Route GET not found" en Vercel.
- 2026-10-18 · Fase 1: base de Apaña.

## Comandos

```bash
npm start / npm test / npm run build          # front
npm run dev:api                               # back en local (puerto 8080)
cd backend && npm test && npm run typecheck   # back
npm run db:migrate:status --prefix backend    # qué migraciones faltan
```
