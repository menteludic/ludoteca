# Ludoteca

Sistema de préstamo de juegos de mesa para los eventos de la asociación. Una web, sin instalar nada, para que un jugador pida un juego, lo recoja en el mostrador y lo devuelva, y para que la organización sepa en todo momento qué está fuera y quién lo tiene.

Pensado para un evento real: 600 juegos, 1.500 asistentes al día, 120 préstamos en hora punta y 4–6 puestos de control.

## Estado

**En construcción, desplegado.** Hay servicio con `/health`, base de datos con
migraciones, alta y entrada de personas (con correo o con Google), perfil con DNI cifrado, sesiones,
recuperación de contraseña, roles, eventos con sus franjas y su página pública, y
el catálogo importado de Ludoya con su pantalla de administración. Faltan el
préstamo, el mostrador, las estadísticas y la interfaz del jugador. El plan por
pasos está en `docs/plan-de-implementacion.md`.

## De dónde salen los datos

El catálogo es la colección de la asociación en **Ludoya**: 644 juegos y sus
expansiones, con jugadores, duración y fotos. Se importa con un comando, no con
el tráfico de la aplicación:

```sh
node src/cli.js import:collection --user menteludic --store
```

`--store` escribe el catálogo en la tabla `games`; `--out <fichero>` guarda además
la copia en JSON. El comando se puede repetir sobre la misma colección: un juego
se reconoce por su identificador de Ludoya, así que la segunda pasada actualiza
en vez de duplicar. De las 700 entradas que sirve la asociación quedan 678
juegos: 22 expansiones vienen repetidas con el mismo identificador (ADR-024).

Las fotos se descargan una vez, aparte, a `IMAGES_DIR`:

```sh
node src/cli.js import:images
```

También se puede repetir: lo que ya tiene su fichero se deja en paz y lo que
falló se intenta otra vez. Sólo se descarga de `images.ludoya.com`, sólo lo que
sea una imagen y con un tope de tamaño (SEC-17).

La aplicación nunca consulta a Ludoya mientras sirve una página: si la fuente
cierra, el servicio sigue igual. La decisión y sus consecuencias están en
`docs/anexos/a-decisiones-adr.md` (ADR-023).

## Qué hace

- **Jugador:** se registra, consulta el catálogo con imágenes, pide un juego, lo recoge con un QR y lo devuelve.
- **Controlador:** entrega y recibe juegos desde una página de mostrador; no ve datos personales que no necesite.
- **Organización:** abre y cierra el evento, bloquea juegos, consulta quién tiene qué y saca estadísticas al cerrar.
- **Sala:** un panel público, sin sesión, con los juegos que están fuera y los rankings del evento.

Una regla que ordena todo lo demás: **un juego por jugador a la vez**, sin reservas ni cola de espera.

## Arquitectura

| Pieza | Elección |
|---|---|
| Runtime | Node.js 24 LTS |
| HTTP | Hono 4 con contrato OpenAPI |
| Datos | SQLite en WAL con `node:sqlite`, en un volumen fuera del contenedor |
| Interfaz | snabbdom + Fomantic-UI, sin paso de compilación |
| Servidor | VPS con Nginx Proxy Manager; la app escucha HTTP en un puerto interno (ADR-016) |
| Pruebas | `node:test`, TDD, cobertura global del 90 % |

Sin Event Sourcing: tablas de estado y auditoría de solo anexión con hash encadenado. El detalle y las alternativas descartadas están en `docs/15-arquitectura.md` y `docs/anexos/a-decisiones-adr.md`.

## Estructura

```
.
├── README.md          Este fichero
├── deploy/            Compose de servidor y comprobador previo
└── docs/              Documentación de proyecto, un fichero por área
    ├── README.md      Índice de áreas
    ├── guia-de-usuario.md
    ├── 01..20-*.md    Capítulos
    ├── anexos/        ADR, matriz de endpoints, esquema SQL, OpenAPI, pruebas
    └── referencia/    Documento v1.0 completo, congelado
```

El código vivirá en `src/` con la estructura por capas que describe `docs/15-arquitectura.md`; todavía no existe.

## Documentación

Empieza por `docs/README.md`. Si buscas el documento completo de una vez, está en `docs/referencia/documento-proyecto-ludoteca-v1.0.html`.

## Puesta en marcha

Lo que hay que preparar en el VPS (usuario de despliegue, clave SSH restringida, proxy de Nginx, Cloudflare, copias) está en `docs/puesta-en-marcha-servidor.md`. Necesita el volumen de datos (`/home/ubuntu/docker/ludoteca/prod/data`) fuera del contenedor y una copia de seguridad probada antes del evento.

## Convenciones

- Código, nombres y commits en inglés; documentación de usuario y conversación, en castellano.
- Una rama por cambio. Nada de `push --force` ni `reset --hard` sobre trabajo ajeno.
- Antes de dar algo por terminado: lint limpio, pruebas en verde y la salida real pegada en el informe.