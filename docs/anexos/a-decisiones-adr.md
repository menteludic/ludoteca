# Anexo A · Registro de decisiones (ADR)

Cada decisión se mantiene mientras no se revise por escrito. Una ADR sustituida se marca, no se borra.

## ADR-001 · Tablas de estado y auditoría, sin Event Sourcing

- **Contexto.** El documento original pedía Event Sourcing con CQRS. El alcance final tiene un solo agregado con reglas y tres transiciones.
- **Decisión.** Tablas de estado (`loans`, `games`, `events`) más una tabla de auditoría de solo anexión con hash encadenado.
- **Alternativa.** Libro de eventos con proyecciones: 15.000 asientos por evento, reconstrucción y migraciones por replay.
- **Consecuencia.** Menos código que mantener y ninguna consulta que dependa de reconstruir. Se pierde la posibilidad de reconstruir el estado en una fecha pasada; el historial de préstamos y la auditoría cubren las preguntas reales.

## ADR-002 · SQLite con WAL

- **Contexto.** 50 MB al año, 5 escrituras por segundo en el pico y una sola persona administrando.
- **Decisión.** SQLite en modo WAL, con `node:sqlite` incluido en Node.
- **Alternativa.** PostgreSQL: un servidor más que actualizar, copiar y vigilar, para un volumen que no lo pide.
- **Consecuencia.** Copia de seguridad = copiar un fichero; instalación = un contenedor. Un solo escritor a la vez, que con este volumen no se alcanza. La salida a PostgreSQL está aislada en el repositorio.

## ADR-003 · Hono en lugar de Express

- **Contexto.** Se prohíben `class`, `new` y `this` en el código propio; Express arrastra un modelo de middleware con estado compartido.
- **Decisión.** Hono 4 con validación zod.
- **Alternativa.** Express 5 (maduro, ecosistema enorme) y Fastify (más rápido, plugins con estado).
- **Consecuencia.** Rutas como funciones, composición clara y 14 kB de dependencia. Ecosistema más pequeño y menos ejemplos en foros.

## ADR-004 · Catálogo por CSV

- **Contexto.** El acceso automatizado a BGG devuelve 403 de Cloudflare y la API exige token con aprobación.
- **Decisión.** Importación por el CSV que el propio BGG exporta; la API queda como mejora opcional.
- **Alternativa.** Scraper (bloqueado) o API desde el primer día (depende de una aprobación externa).
- **Consecuencia.** El catálogo se actualiza a mano cuando cambia. A cambio, el sistema no depende de un tercero para arrancar y no hay imágenes en el MVP.

## ADR-005 · Fomantic-UI

- **Contexto.** Semantic UI no tiene desarrollo activo.
- **Decisión.** Fomantic-UI, el fork mantenido, con las mismas clases.
- **Alternativa.** Semantic UI congelado; Tailwind; Bootstrap.
- **Consecuencia.** Se conserva el lenguaje visual pedido. Algunos módulos siguen necesitando jQuery; no se usan: solo CSS y nuestros propios componentes.

## ADR-006 · Configuración plana de ESLint

- **Contexto.** `eslint-config-google` está archivado desde el 1 de junio de 2026 y no tiene equivalente en configuración plana.
- **Decisión.** Configuración propia con las reglas equivalentes.
- **Alternativa.** Quedarse en ESLint 8 con el paquete congelado.
- **Consecuencia.** Mantenemos las reglas y las actualizamos con el lenguaje.

## ADR-007 · JavaScript con JSDoc y `checkJs`

- **Contexto.** Se pide JavaScript; conviene detectar errores antes de ejecutar.
- **Decisión.** JSDoc en las funciones públicas y comprobación de tipos en CI.
- **Alternativa.** TypeScript: más garantías, un paso de compilación y un lenguaje distinto del pedido.
- **Consecuencia.** Menos seguridad de tipos que TypeScript. A cambio, el código que se ejecuta es el que se lee.

## ADR-008 · Sesiones opacas en base de datos

- **Contexto.** Hay que poder expulsar a alguien al retirarle un rol.
- **Decisión.** Token aleatorio de 256 bits, guardado como hash, con caducidad y revocación.
- **Alternativa.** JWT: sin consulta por petición, pero revocación complicada.
- **Consecuencia.** Una consulta indexada por petición autenticada. A cambio, retirar un rol surte efecto inmediato.

## ADR-009 · scrypt en lugar de argon2id

- **Contexto.** argon2id exige una dependencia nativa que hay que compilar en la imagen.
- **Decisión.** `crypto.scrypt` con `N=2^17`, `r=8`, `p=1` y sal de 32 bytes.
- **Alternativa.** argon2id (algo mejor en teoría) o bcrypt (peor).
- **Consecuencia.** Sin dependencias nativas y con parámetros equivalentes en la práctica. El coste por inicio de sesión ronda 300 ms, aceptable con 5 intentos por minuto.

## ADR-010 · Token QR aleatorio, no firmado

- **Contexto.** El QR se enseña en una pantalla y debe servir una sola vez.
- **Decisión.** 128 bits aleatorios, guardados como hash, con la caducidad del evento y marca de uso.
- **Alternativa.** JWT firmado dentro del QR: no se puede invalidar tras el primer uso.
- **Consecuencia.** Una fila por solicitud y una comprobación por escaneo. Garantiza el «un solo uso» que un JWT no da.

## ADR-011 · Una caja, un registro

- **Contexto.** El documento no aclaraba si un título con dos copias es uno o dos registros.
- **Decisión.** Cada copia física tiene su fila y su etiqueta de ejemplar; los duplicados se numeran.
- **Alternativa.** Un registro por título con contador de ejemplares.
- **Consecuencia.** Trazabilidad exacta y devoluciones sin ambigüedad. El catálogo muestra «Catan (2)» cuando hay dos cajas.

## ADR-012 · Sin funcionamiento sin conexión

- **Contexto.** Se asume red en el recinto y el sistema no es crítico.
- **Decisión.** Si no hay red, la aplicación lo dice y no acepta operaciones.
- **Alternativa.** Cola local con reconciliación: duplica el código de escritura y obliga a resolver conflictos.
- **Consecuencia.** Menos código y menos estados imposibles. Si la red falla, el mostrador espera; no se registran datos a medias.

## ADR-013 · Imágenes desde la API de BGG

- **Contexto.** El jugador elige mirando; el CSV no trae imágenes y el scraping está bloqueado.
- **Decisión.** Descargar las miniaturas con la API y el token de aplicación, a una petición por segundo, y guardarlas en el volumen de datos.
- **Alternativa.** Sin imágenes, o con una columna `image_url` rellenada a mano.
- **Consecuencia.** El catálogo se reconoce de un vistazo y el servidor no depende de BGG en cada visita. A cambio, hay un trámite previo y una descarga inicial de unos diez minutos.

## ADR-014 · Sin etiquetas QR en las cajas

- **Contexto.** Etiquetar 600 cajas es trabajo de campo y no hay un sistema de etiquetas fiable.
- **Decisión.** La devolución se identifica por el QR del jugador o por el nombre del juego entre los préstamos abiertos.
- **Alternativa.** Etiqueta por caja con QR impreso.
- **Consecuencia.** Cero trabajo previo y ninguna etiqueta que se caiga. A cambio, el controlador teclea parte del nombre cuando el jugador no está delante.


## ADR-015 · Correo solo para recuperar la contraseña

- **Contexto.** Sin correo, una cuenta local sin contraseña solo se arregla a mano en el mostrador. Con verificación de cuenta, un fallo del proveedor deja a alguien sin poder jugar.
- **Decisión.** Un único correo saliente: el enlace de recuperación. Nada de verificación, avisos ni resúmenes.
- **Alternativa.** Sin correo (restablecimiento por un administrador) o correo completo con verificación y avisos.
- **Consecuencia.** Quien escribe mal su correo puede recuperarlo igualmente pidiendo ayuda, y nadie se queda fuera por un rebote. A cambio, una cuenta con correo falso nunca se arregla sola: depende de que haya un administrador disponible.

## ADR-016 · Terminación TLS en Nginx Proxy Manager

- **Contexto.** El VPS ya publica todas sus aplicaciones con Nginx Proxy Manager: DNS en Cloudflare (solo DNS), proxy host en esa herramienta, certificado gestionado por ella y la aplicación escuchando en un puerto interno. Un Caddy propio en el compose añadiría un segundo terminador TLS y un segundo juego de certificados.
- **Decisión.** La aplicación sirve HTTP en un puerto configurable (`APP_PORT`, 4000 en producción y 4001 en staging), publicado solo en `127.0.0.1` y unido a la red Docker `proxy`, donde el proxy la resuelve por nombre de servicio. El proxy enruta el dominio, emite el certificado y aplica HSTS; la app emite las cabeceras de seguridad de SEC-07 y lee la IP y el esquema reales con `TRUST_PROXY_HOPS=1` (Cloudflare en solo DNS).
- **Alternativa.** Caddy en el compose (lo que decía 15.7): TLS automático, pero dos proxys delante del mismo host y dos formas de renovar certificados que mantener.
- **Consecuencia.** Un contenedor menos y el TLS en la herramienta que el sysop ya usa. A cambio, la app depende de `X-Forwarded-For`/`X-Forwarded-Proto` para el límite por IP y para los enlaces absolutos; mal configurado, SEC-06 cuenta a todos los clientes como uno. El límite de subida y los timeouts largos pasan al proxy. Si algún día se activa la nube naranja de Cloudflare, `TRUST_PROXY_HOPS` sube a 2.

## ADR-017 · Entrega continua con Actions, GHCR y etiqueta por SHA

- **Contexto.** El repositorio es público, hay un VPS con acceso SSH y se pide que un push probado llegue a producción sin intervención.
- **Decisión.** GitHub Actions ejecuta `quality`, `contract` y `e2e`; solo en `main` construye la imagen, la publica en GHCR etiquetada `sha-<corto>` y despliega por SSH con un wrapper que solo acepta `deploy <tag>`, `rollback` y `status`. El wrapper hace backup, migraciones, `up -d`, comprueba que `/health` declara el tag desplegado y revierte si no.
- **Alternativa.** Usar `latest` con un webhook de Portainer (más simple, sin rollback determinista) o Watchtower (despliega sin puerta de pruebas).
- **Consecuencia.** Cada versión en producción es una imagen inmutable que pasó las pruebas, y volver atrás es una orden. A cambio, el servidor guarda una clave SSH restringida por `command=` y el compose del servidor se actualiza a mano cuando cambia, no en cada despliegue.

## ADR-018 · Portainer como panel de operación, no como vía de despliegue

- **Contexto.** El VPS se administra con Portainer, y existe la tentación de dejar que Portainer haga el redeploy desde el repositorio Git.
- **Decisión.** Portainer queda para observar y operar (logs, estado, reinicio de emergencia). El despliegue lo hace el pipeline por SSH; el stack se levanta con `docker compose` desde `/srv/ludoteca`.
- **Alternativa.** Stack gestionado por Portainer con GitOps y webhook: Portainer actualiza el compose, pero no promueve etiquetas de imagen, así que acaba usando `latest`.
- **Consecuencia.** Una sola fuente de verdad del despliegue y rollback reproducible. A cambio, el stack aparece en Portainer como contenedores externos, sin botón de redeploy, y hay que resistir la tentación de editar contenedores desde su interfaz.

## ADR-019 · Puerto único interno y sin publicación en el host

- **Contexto.** Con dos entornos en el mismo VPS, mapear el puerto de fuera al 4000 de dentro (4000 prod, 4001 stg) hacía que el proxy, el healthcheck y el `.env` tuvieran que coincidir en tres sitios. El primer intento chocó con otro servicio que ya ocupaba el 4000 del host.
- **Decisión.** La app escucha en 4000 dentro del contenedor en todos los entornos y no se publica ningún puerto en el host. El proxy llega por la red Docker con el nombre del contenedor y el script de despliegue comprueba la salud con `docker compose exec`.
- **Alternativa.** Publicar en `127.0.0.1:${APP_PORT}` y que el proxy y el healthcheck usaran ese puerto: funciona, pero cualquier servicio del host puede ocuparlo y el fallo aparece como 502 solo en un entorno.
- **Consecuencia.** Un solo puerto que recordar y ningún choque posible. A cambio, no se puede hacer `curl` desde el host para comprobar: se usa `docker compose exec`, y si el contenedor no arranca, `exec` falla (que es justo lo que el despliegue necesita saber).

## ADR-020 · Módulos por fábrica, Ramda en el núcleo y código en inglés

- **Contexto.** El código inicial exportaba funciones sueltas (`export const ok = ...`), los comentarios y los mensajes estaban en castellano y no había librería funcional. Con la aplicación todavía pequeña, cambiar la forma de los módulos es barato; con veinte ficheros, no. Roberto pide cerrar esa convención ahora.
- **Decisión.** Tres reglas para todo el repositorio. (1) **Idioma**: todo el código en inglés —nombres, comentarios, JSDoc, mensajes de error y de log—, la documentación en castellano y los textos que ve la persona en `src/web/ui/es.json`. (2) **Fábricas**: cada módulo exporta una función que recibe su configuración y devuelve un objeto congelado con sus operaciones; el estado privado vive en el closure y la instancia se crea donde se compone. (3) **Ramda**: disponible en todo `src/`, incluido `domain`, usada donde simplifica y no para reescribir `map` o `filter` triviales.
- **Alternativa.** Mantener funciones sueltas (menos indirección, pero sin sitio natural para la configuración ni para el estado privado) y dejar Ramda fuera de `domain` (regla anterior: «domain no importa nada»). Traducir el código al inglés solo en los ficheros nuevos habría dejado dos estilos conviviendo.
- **Consecuencia.** El dominio acepta una dependencia externa por primera vez; se justifica porque Ramda son funciones puras sin I/O y no acopla a framework ni a base de datos, y la regla de lint sigue prohibiendo todo lo demás (`no-restricted-imports` con excepción explícita). Todo módulo nuevo nace con la forma fábrica-que-devuelve-objeto, y las pruebas instancian el módulo que necesitan en vez de importar singletons. Los textos de error del dominio pasan a ser un código estable con parámetros: quien redacta la frase es el catálogo, no la capa de reglas.

## ADR-021 · Un código estable por error, con su status en una sola tabla

- **Contexto.** El Anexo D fija once códigos estables (`EVENT_CLOSED`, `GAME_NOT_AVAILABLE`, `LOAN_ALREADY_ACTIVE`, `ADULT_REQUIRED`, `PROFILE_INCOMPLETE`, `QR_INVALID`, `QR_EXPIRED`, `QR_ALREADY_USED`, `GAME_ON_LOAN`, `FORBIDDEN`, `IMPORT_BLOCKED`) pero no dice con qué status HTTP se responde a cada uno. La capa HTTP venía pasando el status a mano en cada llamada (`asProblem(c, 404, 'NOT_FOUND', …)`), así que el mismo código podía salir con dos status distintos desde dos rutas, y la interfaz no tenía una lista cerrada de códigos contra la que programar.
- **Decisión.** Una única tabla en `src/domain/problems.js`: código → status, con los once del Anexo D más los dos que produce el transporte (`NOT_FOUND` 404, `INTERNAL` 500). El Anexo D declara `Conflict` para «regla de negocio incumplida» y `Forbidden` para «sin permiso»; de ahí salen las diez respuestas 409 y el 403 de `FORBIDDEN`. Las excepciones se justifican por lo que la petición es, no por lo que la regla quiere: `QR_INVALID` es 400 (el código que llega está mal formado), `QR_EXPIRED` es 410 (existió y ya no vale). `Problem.build(code, detail)` consulta el status en la tabla y ya no acepta un status como parámetro; un código desconocido no llega al cliente, revienta al construir la respuesta. Cada código tiene además su frase en `src/web/ui/es.json`, y una prueba falla si se añade un código sin frase o una frase sin código.
- **Alternativa.** Dejar el status en cada ruta (más libertad, pero dos fuentes de verdad para el mismo contrato y ninguna garantía de que la interfaz reciba siempre lo mismo) o poner la tabla en `http/` (deja el dominio sin la lista de sus propios errores y obliga a que la interfaz conozca dos módulos). También se consideró que el dominio lanzara al ver un código desconocido: la regla del core prohíbe `new`, y los errores del dominio son valores; quien decide romper es el borde.
- **Consecuencia.** El catálogo de errores es la lista cerrada contra la que se programa la interfaz y contra la que se escriben las pruebas: añadir un código cuesta un renglón en la tabla, su frase en el catálogo y su línea en el `enum` de `openapi.yaml`. Cambiar un status es cambiar un número en un sitio, y la prueba de cada código dice cuál. El dominio sigue sin `new`, sin reloj y sin red: `statusOf` devuelve `undefined` para un código que no conoce y es el transporte el que se niega a continuar.

## ADR-022 · Las globales se encapsulan y los números llevan nombre

- **Contexto.** El código llamaba a globales dentro del núcleo: `new Date(...)` en la conversión de zonas, `Date.now()` en el registro de peticiones, `new Date().toISOString()` como valor por defecto de las migraciones. Y dejaba números dentro de las expresiones (`86400000`, `256 * 1024 * 1024`, `slice(2)`, `4000`). Roberto lo señaló revisando el código: un número en medio de una operación no dice qué es, y una global hace que cambiar de librería toque muchos ficheros. La primera versión de esta ADR solo permitía `Date`, `Intl` y `Set` en el núcleo; esa decisión queda sustituida por esta.
- **Decisión.** Dos reglas. (1) **Las globales del entorno llegan como dependencia.** `Date` e `Intl` viven en un único adaptador, `src/infra/time/js-date.js` (`JsDate`), que expone `nowMs`, `toMs`, `toIso`, `fromUtcFields` y `formatParts`; el dominio recibe ese objeto y lo llama. `console`, `process`, `crypto` y `fs` se quedan en `src/bootstrap/`, `src/cli.js` y los adaptadores de `src/infra/`, que es donde se capturan; ninguna regla de negocio los nombra. (2) **Todo número con significado se declara como constante con nombre** justo donde se usa, con el porqué en el comentario: `MILLIS_PER_DAY`, `DIGITS_IN_A_DAY_FIELD`, `MAX_MEM_MIB`, `STORED_FIELDS`, `DEFAULT_PORT`, `EXIT_USAGE`, `ARGV_OFFSET`. La regla `no-magic-numbers` de ESLint lo comprueba en todo `src/` (ignora `0`, `1`, `-1`, índices de array y valores por defecto; no mira dentro de las tablas de datos, que son datos).
- **Alternativa.** Dejar las globales y confiar en la disciplina de revisión (ya falló una vez); permitir `Date` en el dominio, que es lo que hacía la versión anterior de esta ADR (más corto, pero ata las reglas a la librería del lenguaje); o una tabla de constantes compartida en un módulo aparte (acopla módulos entre sí y saca el número de su contexto, que es justo lo que se quiere evitar).
- **Consecuencia.** El núcleo no nombra ninguna global; tres módulos de dominio (`event-state`, `local-time` y los que lleguen) reciben el calendario en su constructor y fallan al construirse si no se lo dan, sin valores por defecto escondidos. Cambiar de librería de fechas es cambiar un fichero. `new Error` queda como única excepción a la prohibición de `new` en el núcleo: una dependencia que falta es un fallo de programación, no una librería que se vaya a sustituir, y devolverlo como valor lo convertiría en un error de negocio. Cada constante nueva es una línea más y una palabra menos que adivinar al leer.

## ADR-023 · El catálogo viene de Ludoya, no de BGG

**Contexto.** El capítulo de catálogo contaba con la API XML de BGG y un token de
aplicación. BGG no sirve imágenes por esa vía, restringe la descarga masiva y
obliga a mantener un token más. La asociación ya tiene la colección curada en
Ludoya: 644 juegos y sus expansiones, con jugadores, duración y fotos.

**Decisión.** La fuente es la colección de Ludoya de la asociación. La
importación es **puntual** —un comando, `node src/cli.js import:collection`— que
escribe un JSON normalizado y, más adelante, las filas del catálogo y las
imágenes en `IMAGES_DIR`. La aplicación **nunca** llama a Ludoya mientras sirve
una página.

El acceso está detrás de un puerto (`fetchPage(index)`), con un adaptador por
fuente: hoy el endpoint que usa la propia aplicación web de Ludoya, sin clave;
cuando la asociación contrate el plan Club, se añade el adaptador de la API
pública (`/public/v1/collection`, cabecera `X-Api-Key`) y el importador no cambia.

**Alternativa descartada.** BGG como fuente primaria: no da imágenes, sus
términos limitan la descarga y añade un token y un mapeo de nombres que Ludoya
hace innecesario. Se queda como enriquecimiento opcional, nunca como dependencia.

**Consecuencia.** Dependemos de un endpoint no documentado hasta que llegue el
plan Club: puede cambiar o cerrarse. Por eso el catálogo vive en nuestra base de
datos, la importación es manual y el fallo de la fuente no toca el servicio. La
cortesía es parte del acuerdo: `User-Agent` que nos identifica, una importación
cuando alguien la pide y ninguna petición desde el tráfico de la aplicación.

## ADR-024 · Un juego del catálogo se reconoce por su identificador en la fuente

**Contexto.** La colección de Ludoya sirve 700 entradas, pero sólo 678
identificadores distintos: 22 expansiones llegan dos veces con el mismo `id` y
el mismo nombre. El catálogo se importa una y otra vez a lo largo de la vida del
evento, y el alta manual convive con lo importado.

**Decisión.** La identidad de un juego en `games` es `external_id`: la columna
tiene un índice único parcial (admite `NULL` para los juegos que se den de alta a
mano, que se identifican por su fila) y la importación es un `upsert`. Repetir la
importación actualiza los campos que cambiaron y no crea filas nuevas. El nombre
por el que se busca se guarda normalizado en `search_name`, con índice propio.

**Alternativa descartada.** Emparejar por nombre: dos juegos pueden llamarse
igual («Catan» y «Catan Junior» no, pero dos ediciones sí) y un cambio de nombre
en la fuente crearía un duplicado en silencio. El identificador de la fuente es
el único dato estable.

**Consecuencia.** El catálogo tiene 678 filas y no 700, y las 22 expansiones
repetidas se cuentan una vez: la asociación no tiene dos copias de esos juegos,
las tiene listadas dos veces. Si algún día quiere dos copias de verdad, se
duplica el ejemplar con `copy_label`, no se importa dos veces.

## ADR-025 · Las páginas se construyen en tres piezas: datos, cuerpo y plantilla

**Contexto.** El capítulo 16 fija snabbdom para la interfaz. La primera página
pública salió con el CSS, el `head` y el cuerpo del evento en un solo módulo, y
Roberto señaló el acoplamiento: el estilo y el documento no son cosa del evento.

**Decisión.** La cadena es `EventData → EventPageHtml → PageTemplateHtml →
toHtml → bytes`, cada paso en su módulo:

| Pieza | Módulo | Qué sabe | Qué devuelve |
|---|---|---|---|
| Datos | `src/app/events.js` | El evento y su estado | `publicView`, con las horas ya escritas |
| Cuerpo | `src/web/event-page.js` | Qué se cuenta de un evento | `{title, body}`: `vnode`s y el título de la pestaña |
| Plantilla | `src/web/page-template.js` | `lang`, `charset`, `viewport`, la hoja de estilos | El documento, como texto |
| Constructor | `src/web/html.js` | Nada de páginas | `h` y `toHtml` |

El CSS vive en la plantilla porque es una hoja de la aplicación, no del evento.
`h` se importa de `snabbdom/build/h.js`, no del índice del paquete: el índice
carga los módulos de DOM (`style.js` lee `window`) y revienta en el servidor. El
escape lo pone snabbdom, así que un nombre con `<` sale como texto sin que nadie
tenga que acordarse.

**Trampa comprobada.** El serializador escapa el texto de *todos* los nodos,
`<style>` incluido: un selector `[data-open="true"]` llegaba al navegador como
`[data-open=&quot;true&quot;]` y no casaba con nada — la página se servía sin
estilos y sin un error. La hoja no lleva comillas (ni en selectores de atributo
ni en `font-family`) y una prueba comprueba que el `<style>` no trae entidades.

**Alternativa descartada.** Plantillas de cadena con un `escape()` propio: menos
dependencias, pero dos formas de construir interfaz y un escape que se puede
olvidar. Y meter la hoja de estilos dentro del módulo de la vista: ata el estilo
de toda la aplicación a una pantalla.

**Consecuencia.** `src/web/` depende de `snabbdom` y `snabbdom-to-html`. Una
pantalla nueva escribe su cuerpo y su título; el documento lo pone la plantilla.

## ADR-026 · Las pantallas usan formularios del navegador y redirección

**Contexto.** La administración (lista y alta de evento) y la entrada se han
escrito sin JavaScript y sin cliente: son formularios que el navegador envía.

**Decisión.** Un formulario `POST` y, cuando el estado cambia, un `303` a la
página que toca. Nunca un `200` con el resultado de una escritura: así el botón
de atrás no reenvía el alta y recargar no crea dos eventos. El rechazo de las
reglas vuelve a pintar el formulario con la frase junto a su campo y lo escrito
intacto, porque el dominio nombra el campo (`VALIDATION` + `field`).

Las horas del formulario son `datetime-local`, sin zona a propósito: la persona
quiere decir «las nueve de la mañana del evento». `LocalInstant` las lee en la
zona del evento con el calendario que ya se inyecta; la noche que el reloj salta
una hora cae después del salto y la que la repite se queda con la primera lectura.

La protección de los formularios es `SameSite=Lax` en la cookie de sesión, que
impide que otro sitio envíe un `POST` con la sesión puesta. No hay token aparte.

**Alternativa descartada.** Un cliente con snabbdom que llame a la API JSON:
más código, más estados que sincronizar y una pantalla que no funciona sin
JavaScript en un pabellón con mala cobertura.

**Consecuencia.** Las rutas JSON (`/events`, `/events/:id`…) siguen siendo la API;
las pantallas viven aparte (`/login`, `/admin/events`). Comparten los mismos casos
de uso, no la forma de responder.

## ADR-027 · Las pantallas guían, validan en el navegador y resumen sus errores

**Contexto.** El alta de evento no decía qué campos eran obligatorios ni qué
esperaba de cada uno, y un rechazo pintaba un único mensaje genérico junto a un
campo —a veces en ninguno, porque el nombre que devolvía el dominio (`dates`,
`requestTtl`) no coincidía con el del input (`startsAt`, `requestTtlMinutes`).

**Decisión.** Un estándar de pantalla único, aplicado a todas:

- **La etiqueta dice si el campo es obligatorio** (asterisco, con una nota que lo
  explica) y cada campo lleva una ayuda breve de lo que espera.
- **El navegador valida primero** con atributos nativos (`required`, `min`, `max`,
  `step`, `type`, `autocomplete`): es validación de frontend sin JavaScript, y
  respeta el ADR-026. El servidor valida siempre: es la fuente de verdad.
- **El dominio devuelve TODOS los campos que fallan**, cada uno con el código de
  su motivo (`REQUIRED`, `NOT_A_DATE`, `ENDS_BEFORE_START`, `UNKNOWN_ZONE`,
  `NO_ACCESS`, `OUT_OF_RANGE`), y el nombre del campo es el del input, nunca un
  identificador interno.
- **Un resumen de errores** encabeza el formulario, con un enlace a cada campo, y
  la frase vuelve a pintarse junto a su campo (`aria-invalid`, `aria-describedby`,
  `role=alert`). Las frases viven en `es.json`.
- **El contraste del error cumple AA** también en modo oscuro (antes quedaba en
  2,0:1, ilegible).

**Alternativa descartada.** Validación en vivo mientras se escribe, con
JavaScript: contradice el ADR-026 y no aporta en un pabellón con mala cobertura.
El grupo de formas de acceso (al menos una) no se puede exigir con HTML, así que
solo lo comprueba el servidor; la ayuda lo dice.

**Consecuencia.** El grupo de errores viaja como `params.fields`
(`[{field, code}]`); `params.field` sigue llevando el primero, así que la API JSON
no cambia. El umbral de aceptación de una pantalla: `axe` sin violaciones,
Lighthouse de accesibilidad 100, contraste AA (7:1 en mostrador) y las cifras de
RNF-06. `src/web/admin-page.js` se parte en la página (la lista) y el formulario
(`src/web/admin-form.js`), y las reglas de las franjas salen a
`src/domain/event-slots.js`.

## ADR-028 · El acceso con Google se registra en un proyecto de la asociación, con un cliente por entorno

**Contexto.** P21 necesita un cliente OAuth que solo se puede crear a mano en la
consola de Google. Las decisiones de ese registro —con qué cuenta, de qué tipo,
cuántos clientes, qué permisos— son caras de revertir: un proyecto en modo
Personal no se puede convertir en Externo, el tipo de un cliente no se cambia
después, y un permiso de más obliga a pasar por la revisión de Google. Además, la
dirección de retorno tiene que coincidir carácter a carácter con la que el código
pida, así que el registro y el código son una sola decisión repartida en dos
sitios.

**Decisión.**

- **El proyecto vive en la cuenta de Google de la asociación**, con un segundo
  propietario nombrado, y se llama `ludoteca`. Una cuenta personal ataría la
  aplicación a la continuidad de una persona.
- **Tipo de usuario Externo** (*External*), no *Personal*.
- **Dos clientes en el mismo proyecto**, `Ludoteca producción` y `Ludoteca
  pruebas`, con el secreto de cada uno en el `.env` de su entorno: la misma regla
  que `DNI_KEY`, un secreto de pruebas no abre producción. La pantalla de
  consentimiento (nombre y permisos) es del proyecto y la comparten.
- **Solo `openid`, `userinfo.email` y `userinfo.profile`.** Son no sensibles: no
  hay revisión de Google para publicar, no hay aviso de aplicación no verificada y
  no se activa ninguna API.
- **La dirección de retorno es `${BASE_URL}/auth/google/callback`** y no una
  variable nueva: la ruta ya está fijada en el anexo B del documento de proyecto
  («Matriz de permisos por endpoint») y `BASE_URL` ya está en cada `.env`. Se
  autorizan tres: producción, staging y `http://localhost:4000` (Google exime a
  `localhost` del HTTPS).
- **Verificación de marca no solicitada por ahora**: el usuario verá el dominio en
  la pantalla de consentimiento en lugar del nombre. Se puede pedir más adelante,
  cuando exista página de privacidad pública (PEN-21), sin tocar el código.

**Alternativa descartada.** Un solo cliente compartido por los dos entornos: más
corto de montar, pero un secreto filtrado en pruebas serviría para producción. Un
proyecto por entorno: dos pantallas de consentimiento y dos listas de audiencia
que mantener a cambio de nada, porque las bases de datos ya son distintas y
staging nunca lleva datos reales. Modo Personal: ata el proyecto a una sola
cuenta y no admite que entren otras personas.

**Consecuencia.** El recorrido manual, con las direcciones y los clics exactos,
está en `docs/registro-google-oauth.md`, y el pendiente que lo asigna a una
persona es PEN-35. P21 leerá `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` de
entorno; cuando exista, `deploy/preflight.sh` los pedirá entre las claves
obligatorias del `.env`, como hoy pide `IMAGES_DIR`. Si la asociación quiere su
nombre y su icono en la pantalla de consentimiento, hacen falta el dominio
verificado en Search Console y una página de privacidad publicada: es la única
parte de este registro que depende de otro pendiente.

## ADR-029 · El código de 6 caracteres se guarda como hash

- **Contexto.** RF-401 devuelve, junto al QR, un código de 6 caracteres que la
  persona puede leer en voz alta y el mostrador teclear. El modelo de datos no le
  daba sitio: `qr_tokens` guarda `token_hash`, `loan_id`, `expires_at` y `used_at`,
  y el código no cabe en ninguno de ellos.
- **Decisión.** La migración 4 añade `code_hash BLOB` a `qr_tokens`, con índice
  único. El código se dibuja con el mismo cuidado que el token —seis caracteres
  de un alfabeto sin vocales y sin `0`, `1`, `I`, `L` ni `O`, para que nadie lo
  lea mal— y se guarda solo su SHA-256, igual que el token (SEC-12). Un código
  tecleado se hashea y se busca por ese hash.
- **Alternativa.** Guardarlo en claro: se lee mejor al depurar, pero deja en la
  base un valor con el que se puede localizar un préstamo ajeno. Y dejarlo fuera
  de P22 para decidirlo en el mostrador (P27): el requisito lo pide en la
  respuesta de la solicitud, así que llegaríamos a P27 con una columna menos y
  una prueba menos.
- **Consecuencia.** `/health` publica `schema: 4`. `code_hash` admite `NULL`,
  porque una migración no puede añadir `NOT NULL` sin valor por defecto: las
  filas escritas antes de la migración 4 no tienen código y el repositorio las
  trata como «sin código». La unicidad la garantiza la base, no una comprobación
  previa, así que dos solicitudes no pueden compartir código ni por accidente.
