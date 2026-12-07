# Inventario del backend (rama `feat/integracion`)

Basado en el código actual de la rama.

## 1. Seguridad y Autenticación

**JWT, encriptación y roles**
- Login y registro usan `bcryptjs` (10 rondas). El JWT dura 8 h y lleva `{ id, email, role_code }`.
- `verifyToken` (`auth.middleware.js`) valida el `Bearer` y consulta la BD en cada petición. Si el usuario no existe o no está `ACTIVE`, responde 403.
- `authorizeRoles(...)` restringe cada ruta por rol: `ADM`, `TRN` o `CLI`.
- El registro público solo permite crear `TRN` o `CLI`.

| Endpoint | Roles | Qué hace | Tablas |
|---|---|---|---|
| `POST /api/auth/register` | Público (`authLimiter`) | Crea el usuario y valida que el correo sea único. | `users`, `role` |
| `POST /api/auth/login` | Público (`authLimiter`) | 401 si las credenciales fallan; 403 si `profile_status` no es `ACTIVE`. Actualiza `last_login` y emite el JWT. | `users` |
| `PATCH /api/auth/change-password` | Autenticado | Pide `current_password` y `new_password` (mín. 8 caracteres, distinta a la actual). Verifica con bcrypt y guarda nuevo hash y `updated_at`. | `users` |
| `POST /api/auth/recover-password` | Público (`recoverPasswordLimiter`) | Genera una contraseña aleatoria de 12 caracteres, la guarda hasheada y la envía por correo. Si el correo falla, restaura la anterior. 404 si el email no existe; 403 si la cuenta no está activa. | `users` |
| `PATCH /api/users/me/password` | Autenticado (`passwordChangeLimiter`, por usuario) | Segundo endpoint de cambio de contraseña (módulo del compañero). | `users` |
| `GET /api/users` | ADM | Lista usuarios con filtros y paginación, sin `password_hash`. | `users` |
| `GET /api/users/:id` | ADM | Detalle con perfiles. | `users`, `trainer_profile`, `client_profile` |
| `PATCH /api/users/:id/status` | ADM | Cambia `profile_status`. No puede desactivarse a sí mismo. | `users` |
| `PATCH /api/users/:id/role` | ADM | Cambia `role_code`. No puede cambiar su propio rol. | `users` |

**Rate limiting** (`express-rate-limit`, configurable por variables de entorno, ventana de 15 min por defecto)
- Global en `/api` (excepto `/health`): 100 peticiones.
- Login y registro: 10 (los logins exitosos no cuentan).
- Recuperar contraseña: 5.
- Cambio de contraseña: 5, por usuario.
- IA: 20, por usuario.
- Responde 429 con `retryAfterSeconds`. `TRUST_PROXY` permite ver la IP real detrás de un proxy.

**Anti-IDOR** (`access.helper.js` → `canAccessClient`)
- `CLI`: solo sus propios datos.
- `TRN`: solo clientes con relación `ACTIVE` en `trainer_client`.
- `ADM`: todo.
- Se aplica en `assignments/.../active`, `analytics`, `history`, `sessions/client/:id` e IA con `target_client_id`.
- Además `helmet` y `cors` están activos.

## 2. Arquitectura y Rendimiento

**Caché Redis** (`config/redis.js` y `middlewares/cache.middleware.js`)
- `ioredis` con `REDIS_URL` (TLS si empieza con `rediss://`).
- Fail-open: si Redis falta o falla, el servidor sigue sin caché.
- Las invalidaciones usan `SCAN` (no `KEYS`).
- Cabeceras `X-Cache: HIT|MISS` y `X-Cache-TTL`.

| GET cacheado | TTL | Scope | Lo invalidan |
|---|---|---|---|
| `/api/exercises` | 900 s | global | `POST /api/exercises`, `PUT /api/exercises/:id`, `DELETE /api/exercises/:id` |
| `/api/routines`, `/api/routines/:id` | 300 s | global | `POST /api/routines` |
| `/api/assignments/client/:clientId/active` | 180 s | param (+ usuario) | `POST /api/assignments`, `POST /api/routines` |
| `/api/analytics/client/:clientId/summary` | 180 s | param (+ usuario) | `POST /api/assignments`, `POST /api/sessions` |
| `/api/history/client/:clientId` | 120 s | param (+ usuario) | `POST /api/history` |
| `/api/subscriptions/me`, `/api/subscriptions/trainer/summary` | 60 s | user | `POST /api/subscriptions` |

Sin caché: auth, `trainer-client/pending`, `ai` y perfiles.

**Zod**
- Un esquema por módulo en `src/schemas/`: auth, user, recoverPassword, profile, trainerClient, subscription, exercise, routine, assignment, session, history, ai, analytics.
- Validan `body` y `params` y devuelven 400 con detalles.

**Transacciones Prisma (`$transaction`)**
- `POST /api/assignments`: pasa las asignaciones `ACTIVE` previas del cliente a `COMPLETED` y crea la nueva.
- `POST /api/sessions`: guarda `workout_session` junto con sus `set_record`.
- Los controladores manejan `P2002` → 409, `P2025` → 404, `P2003` → 400.

## 3. Lógica de Negocio y Módulos Core

| Módulo | Endpoint | Roles | Qué hace | Tablas |
|---|---|---|---|---|
| Ejercicios | `GET /api/exercises` | Autenticado | Catálogo de ejercicios. | `exercise` |
| | `POST /api/exercises`, `PUT /api/exercises/:id`, `DELETE /api/exercises/:id` | ADM, TRN | CRUD del catálogo. | `exercise` |
| Perfiles | `POST /api/profiles/trainer` | TRN | Crea el perfil y autogenera `invite_code` `COACH-XXXX` (reintenta si hay colisión). 409 si ya tiene perfil. | `trainer_profile` |
| | `POST /api/profiles/client` | CLI | Crea el perfil de cliente. | `client_profile` |
| | `GET /api/profiles/me` | Autenticado | Datos del usuario sin `password_hash`, con su perfil. | `users`, perfiles |
| Vinculación | `POST /api/trainer-client/request` | CLI | Recibe `{ invite_code }`. Exige `client_profile` (si no, 400). Crea la relación `PENDING`. 409 si ya existe. | `trainer_profile`, `client_profile`, `trainer_client` |
| | `GET /api/trainer-client/pending` | TRN | Solicitudes `PENDING` con datos del cliente. | `trainer_client`, `users`, `client_profile` |
| | `PATCH /api/trainer-client/:clientId/status` | TRN | Cambia a `ACTIVE` o `REJECTED`, solo para su propio `trainer_id`. | `trainer_client` |
| | `POST /api/trainer-client` | TRN, ADM | Vincula directamente (queda `ACTIVE`). | `trainer_client`, `users` |
| | `GET /api/trainer-client/my-clients` | TRN, ADM | Clientes `ACTIVE`. | `trainer_client`, `users` |
| Mensualidades | `POST /api/subscriptions` | TRN, ADM | Valida `end_date > start_date` y relación `ACTIVE`. Crea con `trainer_id = req.user.id`. | `client_subscription`, `trainer_client` |
| | `GET /api/subscriptions/trainer/summary` | TRN | `{ active, expiring_soon (≤5 días), expired }`. | `client_subscription`, `users` |
| | `GET /api/subscriptions/me` | CLI | Suscripción más reciente. | `client_subscription` |
| Rutinas | `POST /api/routines` | TRN, ADM | Crea rutina, días y ejercicios en una sola petición (escritura anidada). | `routine`, `routine_day`, `routine_exercise` |
| | `GET /api/routines`, `GET /api/routines/:id` | Autenticado | Lista y detalle con días y ejercicios ordenados. | las mismas |
| Asignaciones | `POST /api/assignments` | TRN, ADM | Exige relación `ACTIVE` y mensualidad `ACTIVE` vigente (`end_date >= hoy`), si no 403. Cierra la asignación previa en transacción. | `routine_assignment`, `trainer_client`, `client_subscription`, `routine`, `users` |
| | `GET /api/assignments/client/:clientId/active` | Autenticado + anti-IDOR | Rutina `ACTIVE` completa del cliente. | `routine_assignment`, `routine`, `routine_day`, `routine_exercise`, `exercise` |
| Sesiones | `POST /api/sessions` | CLI | Valida que la asignación sea del cliente y esté `ACTIVE`, y que el día pertenezca a la rutina. Guarda sesión y series. | `workout_session`, `set_record`, `routine_assignment`, `routine_day` |
| | `GET /api/sessions/client/:clientId` | Autenticado + anti-IDOR | Historial de sesiones con series. | `workout_session`, `set_record`, `routine_exercise`, `exercise` |
| Historial físico | `POST /api/history` | ADM, TRN, CLI | Registra una medición. `CLI` solo para sí mismo; `TRN` solo para clientes vinculados. | `client_history` |
| | `GET /api/history/client/:clientId` | Autenticado + anti-IDOR | Mediciones por fecha ascendente. | `client_history` |

## 4. Funcionalidades Avanzadas

**Analítica móvil** — `GET /api/analytics/client/:clientId/summary` (autenticado, anti-IDOR, caché 180 s)
- `total_sessions` y `adherence_percentage` (sesiones `COMPLETED` sobre el total).
- `total_volume_kg`: suma de `reps_performed × weight_kg` de series completadas.
- `personal_records`: peso máximo por ejercicio, con nombre, ordenado de mayor a menor.
- Tablas: `workout_session`, `set_record`, `routine_exercise`, `exercise`.

**Asistente IA contextual**
- `POST /api/ai/consult` (ADM, TRN, CLI; `aiLimiter`): body `{ request_type, prompt_sent, target_client_id? }`. Gemini es opcional (`GEMINI_API_KEY`); sin clave o con fallo de red devuelve una respuesta de respaldo. Siempre guarda en `ai_history`.
  - `GENERATE_ROUTINE`: inyecta `client_profile` y el catálogo real de `exercise`; pide un JSON compatible con `POST /api/routines`.
  - `LOAD_RECOMMENDATION`: inyecta las últimas 3 `workout_session` con `set_record` y `perceived_exertion`.
  - `GENERAL_INQUIRY`: inyecta la rutina `ACTIVE` del cliente.
  - `target_client_id` solo aplica a `TRN` y `ADM`; un `TRN` solo puede indicar clientes vinculados.
- `GET /api/ai/history` (autenticado): historial del propio usuario, más reciente primero.
- Tablas: `ai_history`, `client_profile`, `exercise`, `workout_session`, `set_record`, `routine_assignment`, `routine*`.

## Pendientes o mejoras opcionales
- **Cambio de contraseña duplicado:** existen `PATCH /api/auth/change-password` y `PATCH /api/users/me/password`; solo el segundo tiene rate limit. Conviene limitar el primero o dejar uno solo.
- **Mensualidades:** nada las marca como `EXPIRED` automáticamente; solo se clasifican al consultar el resumen.
- **`PLAN.md`:** todos sus módulos están conectados. Lo añadido fuera del plan original: invitación y solicitudes, mensualidades, analítica, caché, rate limit y gestión de usuarios por `ADM`.
