# Reglas de este repositorio

Aplicación de préstamo de juegos para los eventos de la asociación. Este fichero manda sobre el `AGENTS.md` del directorio padre en lo que no contradiga el documento de proyecto.

## Comandos

| Qué | Cómo |
|---|---|
| Instalar | `make install` (`npm ci`, requiere `package-lock.json` en el repo) |
| Comprobar todo | `make check` = lint + tipos + pruebas con cobertura + banco de pruebas del script de despliegue |
| Auditar dependencias | `npm audit --audit-level=high` — el pipeline lo ejecuta además de `make check`, y ahí se para el merge |
| Solo pruebas | `make test` |
| Arrancar | `make start` |
| Despliegue local | `docker compose up` con `deploy/compose.yaml` adaptado |

Nada se da por terminado sin `make check` en verde y su salida real pegada en el informe.

## Idioma

- **Todo el código en inglés**: nombres, claves, comentarios, JSDoc, mensajes de error y de log. Nada de castellano dentro de `src/` ni de `test/`.
- **La documentación en castellano**: `docs/`, `README.md`, este fichero.
- Textos que ve la persona (títulos y detalles de error, etiquetas) en un único catálogo `src/web/ui/es.json`, con claves estables. El código los busca por clave; nunca escribe una frase en castellano.

## Arquitectura

```
src/
  domain/      reglas puras (sin I/O, sin reloj, sin aleatorio)
  app/         casos de uso; reciben dependencias ya construidas
  infra/       sqlite, repositorios, csv, imágenes, correo, hash, sesiones
  http/        rutas Hono, esquemas zod, middleware de permisos
  web/         vistas snabbdom, estilos, textos
  bootstrap/   arranque y composición: el único sitio con efectos globales
test/
deploy/        compose del servidor, preflight, scripts de despliegue
```

Dependencias hacia dentro: `domain` importa solo módulos relativos y `ramda`; `app` importa `domain`; `infra` y `http` importan `app`; `bootstrap` importa todo. La regla se comprueba con ESLint, no con buenas intenciones.

### Módulos

Un módulo **no expone funciones sueltas**: expone una fábrica y el objeto con sus operaciones.

```js
const Result = () => {
  const ok = (value) => ({ok: true, value});
  return Object.freeze({ok});
};

export {Result};
```

- El objeto que recibe la fábrica es su configuración: `Database({path})`, `Problem({titles})`, `Migrations({database, clock})`.
- La instancia se crea donde se compone (`src/bootstrap/`, `src/cli.js`) o en la prueba. Nunca una instancia suelta a mitad de un módulo.
- El estado privado vive en el closure: quien usa `Database` no ve el driver, solo `exec`, `prepare`, `isHealthy`, `backup` y `close`.
- **Las funciones privadas de un closure empiezan por `_`.** Lo que el objeto de retorno no entrega es interno, y el guion bajo lo dice en la declaración y en cada uso (`_readUrl`, `_refusalOf`, `_wantsDownload`). Las que se exponen conservan su nombre — una propiedad abreviada en el `return` las publica tal cual — y las constantes de datos (una tabla, un patrón) y los colaboradores que llegan en `config` no llevan guion.
- Se puede exportar la fábrica y nada más. La excepción se justifica en el propio fichero.

**Qué se inyecta y qué no.** La regla que evita que las firmas crezcan sin control:

| Módulo | Cómo llega |
|---|---|
| Tiene configuración, estado o efectos (`Database`, `Migrations`, `Prune`, `Problem`, `App`, `JsDate`) | Siempre inyectado. Sin valores por defecto ocultos: si falta, falla al construir, no al usarlo. |
| Es puro y no tiene configuración (`Result`, `Health`) | Lo construye el compositor una vez y viaja en el objeto de dependencias del caso de uso. |

Un caso de uso recibe las dependencias primero y los datos después: `createLoan(deps, input)`. Así añadir un módulo no cambia la firma de cada llamada, y el dominio sigue recibiendo datos y devolviendo datos. Dentro de una función pura no se instancia nada.

### Estilo de funciones

- **La función devuelve lo que su nombre dice.** Si devuelve un booleano, empieza por `is`, `has` o `needs` (`isAcceptable`, `hasLengthAtLeast`, `needsRehash`). Si devuelve un motivo, el nombre lo anuncia (`validateLength` devuelve el motivo o `null`). `verify` no dice si contesta sí o no; `matches` sí.
- **Nunca `undefined` como valor de retorno.** O un valor, o `null`. `undefined` queda para lo que el lenguaje produce al leer algo que no existe.
- **Ninguna pregunta sin nombre.** Dentro de un combinador (`R.allPass`, `R.all`, `R.anyPass`, `R.cond`) no se escribe una flecha anónima: se nombra la pregunta (`hasTheLengthOf(shape)`, `isWorkFactorAt(fields)`) y, si necesita datos del padre, se construye con una fábrica de predicado. El código se lee por los nombres, no por las expresiones.
- **Predicados pequeños, combinados con Ramda.** `R.both`, `R.all`, `R.either`, `R.ifElse`, `R.cond` y `R.complement` componen la regla; `R.compose` es para transformaciones, no para combinar booleanos. Una comparación suelta se queda nativa, sin envolverla por envolverla.
- **El curry es una firma.** `hasLengthAtLeast(12)` devuelve el predicado y el número queda al lado de su nombre; no se pasan dos argumentos donde cabe uno.
- **Lo genérico va a `src/domain/utilities.js`**: preguntas que no saben nada de juegos (`isString`, `hasLengthAtLeast`, `isPositiveWholeNumber`). Entra cuando un segundo módulo lo necesita; cuando la lista crezca, se parte por cometido (`Strings`, `Numbers`) sin tocar a quien la usa.

### Ramda

`ramda` está disponible en todo `src/`, incluido `domain`: son funciones puras, sin I/O ni framework, así que no acoplan el núcleo.

**Por defecto el código es composición, y esto no se negocia módulo a módulo.** Un fichero que sale con cadenas de `if (…) return …; return …;` es un fichero que se escribe otra vez como funciones pequeñas con nombre y una tabla: `R.cond` para las puertas, `R.allPass` para las condiciones que se suman, `R.pipe` para los pasos, `R.when`/`R.ifElse`/`R.always` para el valor que falta. La forma imperativa es la excepción, y se justifica en el propio fichero.

Lo único que queda fuera: reescribir una comparación suelta o un `map` de tres elementos, donde la versión nativa se lee igual y no obliga a nadie a conocer la librería.

Nota de tipos: `@types/ramda` ensucia el retorno de `R.pipe` (`unknown`). El patrón que compila es una constante con `@type` en su bloque JSDoc, o una función declarada que envuelve la composición. El `if` de dentro de un `R.cond` no cuenta como rama.

## Prohibiciones

- `class`, `new` y `this` en `src/domain` y `src/app` (regla de lint, no sugerencia).
- Exportar funciones sueltas desde un módulo de `src/`: se exporta la fábrica.
- Importar en `src/domain` cualquier cosa que no sea un módulo relativo o `ramda`.
- Escribir castellano en el código: comentarios, mensajes o nombres.
- Llamar a una global del entorno (`Date`, `Intl`, `crypto`, `console`, `fs`, `process`) fuera de `src/bootstrap/`, `src/cli.js` y los adaptadores de `src/infra/`. Llegan como dependencia: el reloj y el calendario, a través de `JsDate` (`src/infra/time/js-date.js`).
- Leer la hora del sistema en el núcleo: el instante entra como parámetro.
- Escribir un número con significado dentro de una expresión. Se declara como constante con nombre donde se usa (`MILLIS_PER_DAY`, `EXIT_USAGE`, `MAX_MEM_MIB`); la regla `no-magic-numbers` lo comprueba en todo `src/`.
- Consultas construidas concatenando texto.
- Secretos, DNIs reales ni datos de producción en el repositorio o en las pruebas.
- `console.log` fuera de `src/cli.js` y `src/bootstrap/`.
- Bajar un umbral de cobertura o saltar una prueba para entregar antes.

## Cobertura

Umbral global 90 % (`src/domain` 95 %, `src/app` 90 %, `src/http` 85 %, `src/infra` 80 %, capítulo 16). Cubiertas `domain`, `app`, `http` e `infra`; `bootstrap` y `src/cli.js` se excluyen del cómputo porque son composición con efectos, y se verifican arrancando de verdad.

## Pruebas

`node:test`, un concepto por prueba, nombre en forma de frase. Los dobles van en los bordes (reloj, red, base de datos); el dominio se prueba con datos. Sin `sleep` para sincronizar.

## Commits

Conventional Commits en inglés (`feat:`, `fix`, `refactor`, `test`, `docs`, `chore`). Asunto en imperativo, menos de 72 caracteres. Una rama por cambio. Nunca `push --force` ni `reset --hard`.

## Decisiones

Las decisiones caras de revertir van a `docs/anexos/a-decisiones-adr.md` (convención del proyecto, no `docs/adr/`). Una ADR es una página: contexto, decisión, alternativa descartada y consecuencia.