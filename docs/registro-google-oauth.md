# Registrar la aplicación de Google para el acceso con Google

Este documento es el recorrido completo por la consola de Google hasta tener los dos valores (`GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`) que necesita P21. Son unos 25 minutos y **nada de lo que hay aquí se puede hacer desde el repositorio**: es una interfaz web y la hace una persona.

Al terminar, la aplicación podrá ofrecer «Entrar con Google» en la pantalla de acceso (RF-102), con `state` y PKCE y vinculación por correo verificado (SEC-03).

## 0. Qué se consigue y qué no

- **Se consigue** un identificador de cliente y un secreto, y un permiso de Google para que `ludoteca.floyd303.com` reciba a la persona después de que autorice el acceso.
- **No se consigue** nada de correo, ni de calendario, ni de contactos: solo se pide quién es (su dirección de correo verificada y su nombre).
- **No cuesta dinero** y no hay cuota que ampliar. El acceso con Google es gratuito.
- **No hay que activar ninguna API** en «APIs y servicios». Con «Entrar con Google» no se llama a ninguna API de Google, así que no busques una pantalla que habilitar: no existe.

## 1. Antes de empezar

Tres decisiones que conviene tomar antes de crear nada, porque cambiarlas después cuesta:

| Decisión | Lo que se hace | Por qué |
|---|---|---|
| **Con qué cuenta** | La de la asociación (Menteludic), no una personal | El proyecto pertenece a quien lo crea. Añade un segundo propietario (una persona de confianza) para que no dependa de un solo correo. |
| **Tipo de usuario** | **Externo** (*External*) | Es la única opción que sirve para que entren personas de fuera de una organización. El modo **Personal** que ofrece la consola ata el proyecto a una sola cuenta y no se puede convertir en Externo. |
| **Cuántos clientes** | Dos, uno por entorno | El secreto de pruebas no sirve para producción si son distintos, igual que `DNI_KEY`. La pantalla de consentimiento (nombre, permisos) es del proyecto y la comparten los dos. |

Necesitas a mano:

- La cuenta de Google de la asociación.
- Un correo de soporte que exista (el de la asociación vale).
- Acceso al DNS de `floyd303.com` (Cloudflare) **solo si** Google te pide verificar el dominio; lo normal es que lo pida al pedir la verificación de marca, no antes.

## 2. Los pasos

### Paso 1 · Crear el proyecto

1. Abre **https://console.cloud.google.com/projectcreate**
2. En **Project name** (*Nombre del proyecto*) escribe `ludoteca`.
3. En **Location** deja **No organization** (la asociación no tiene organización de Google Workspace).
4. Pulsa **Create** (*Crear*). Espera unos segundos y asegúrate de que arriba, en el selector de proyecto, pone **ludoteca**; si no, selecciónalo.

### Paso 2 · Abrir la plataforma de autenticación

1. Abre **https://console.cloud.google.com/auth/overview**
2. Pulsa **Get started** (*Empezar*). Si en vez de eso ves el panel ya montado, salta al paso 3.
3. **App information**:
   - **App name**: `Ludoteca`
   - **User support email**: el correo de la asociación.
4. **Audience**: marca **External** (*Externo*). No elijas **Personal**.
5. **Contact information**: tu correo (o el de la asociación) en *Email addresses*.
6. Marca la casilla de aceptación de la política y pulsa **Create** (*Crear*).

### Paso 3 · Dominios y marca (Branding)

1. Abre **https://console.cloud.google.com/auth/branding**
2. En **Authorized domains** (*Dominios autorizados*) pulsa **Add domain** y añade: `floyd303.com` — el dominio raíz, no el subdominio. Vale para `ludoteca.` y `ludoteca-stg.` a la vez.
   - **Hazlo antes que los redirect URI** (paso 5): Google exige que el dominio esté autorizado antes de aceptar direcciones de retorno.
   - Si la consola te pide verificar la propiedad, se hace en **https://search.google.com/search-console** con un registro TXT en el DNS de Cloudflare. Es una sola vez y sirve para todo el dominio. Hasta que no esté verificado, el proyecto funciona igual, pero **no se puede pedir la verificación de marca** (paso 7).
3. En **App domain** (*Dominio de la aplicación*) rellena, si los tienes:
   - **Application home page**: `https://ludoteca.floyd303.com`
   - **Application privacy policy link**: la página de privacidad, cuando exista (hoy no está publicada; ver PEN-21).
   - **Application terms of service link**: opcional.
4. Pulsa **Save** (*Guardar*).

### Paso 4 · Permisos (Data access)

1. Abre **https://console.cloud.google.com/auth/scopes**
2. Pulsa **Add or remove scopes** (*Añadir o quitar permisos*).
3. Añade **exactamente estos tres** y ninguno más:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
4. Pulsa **Update** (*Actualizar*) y luego **Save** (*Guardar*).

Estos tres son **no sensibles**: con ellos Google **no pide revisión** para publicar la aplicación. Si algún día se añade otro permiso (Gmail, Drive, Calendar…), la aplicación pasa a necesitar verificación y la pantalla de consentimiento avisa de que no está verificada.

### Paso 5 · El cliente de producción

1. Abre **https://console.cloud.google.com/auth/clients**
2. Pulsa **Create client** (*Crear cliente*).
3. **Application type**: **Web application** (*Aplicación web*).
4. **Name**: `Ludoteca producción`.
5. **Authorized JavaScript origins**: déjalo **vacío**. Este flujo es de servidor; aquí no se pone nada.
6. **Authorized redirect URIs** (*URI de redirección autorizados*) → **Add URI**, y añade estas tres, una a una:
   - `https://ludoteca.floyd303.com/auth/google/callback`
   - `https://ludoteca-stg.floyd303.com/auth/google/callback`
   - `http://localhost:4000/auth/google/callback`

   Las tres rutas son las que el código usará (`/auth/google/callback`, ya fijada en el anexo B del documento de proyecto, «Matriz de permisos por endpoint»). Se admiten varias porque el mismo cliente sirve a producción, a pruebas y a tu portátil.
7. Pulsa **Create** (*Crear*).
8. En el diálogo **OAuth client created** copia **Client ID** y **Client secret** a un sitio seguro temporal. El secreto se puede volver a ver después, pero no se muestra en la lista.

### Paso 6 · El cliente de pruebas

Repite el paso 5 con dos cambios:

- **Name**: `Ludoteca pruebas`.
- **Authorized redirect URIs**: solo `https://ludoteca-stg.floyd303.com/auth/google/callback` y `http://localhost:4000/auth/google/callback`.

Así el secreto que se instale en staging no vale para producción.

### Paso 7 · Publicar (Audience)

1. Abre **https://console.cloud.google.com/auth/audience**
2. En **Publishing status** (*Estado de publicación*) pulsa **Publish app** (*Publicar aplicación*) y confirma.

Qué cambia y qué no:

- Con solo `openid`, `email` y `profile`, **ya funcionaba sin publicar**: Google exime del aviso y del límite de 100 usuarios de prueba a las aplicaciones que solo piden esos tres permisos. Publicar es lo correcto igualmente para una aplicación de la asociación.
- Publicar **no dispara ninguna revisión** mientras no haya permisos sensibles. Si la consola ofrece «Prepare for verification», es señal de que hay un permiso de más en el paso 4.
- La **verificación de marca** (que el usuario vea el nombre y el icono en la pantalla de consentimiento, en lugar del dominio) es **opcional**. Si no se pide, el usuario verá `ludoteca.floyd303.com` y la pantalla funcionará igual. Si se quiere el nombre, hace falta: dominio verificado en Search Console, página de inicio pública, política de privacidad publicada y en el mismo dominio. Es una decisión de la asociación y está en ADR-028.

### Paso 8 · Anotar el resultado

Anota en un sitio seguro, separados por entorno:

| Entorno | Cliente | `GOOGLE_CLIENT_ID` | `GOOGLE_CLIENT_SECRET` |
|---|---|---|---|
| Producción | Ludoteca producción | … | … |
| Staging | Ludoteca pruebas | … | … |

## 3. Dónde van los dos valores

En el servidor, en el `.env` de cada entorno (runbook del servidor, §1.5): `/home/ubuntu/docker/ludoteca/prod/.env` y `/home/ubuntu/docker/ludoteca/stg/.env`, propiedad `ubuntu:ubuntu` y modo `0600`. Se añaden dos líneas:

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Dos cosas que conviene saber:

- **La dirección de retorno no se configura en el `.env`**: el código la construye como `${BASE_URL}/auth/google/callback`, y `BASE_URL` ya está en cada `.env`. Si algún día cambia el dominio, hay que cambiarlo en los dos sitios (el `.env` y la consola de Google).
- **El secreto no se pega en el chat, ni en un issue, ni en el repositorio.** Lo escribe quien administra el servidor, directamente en el `.env`. Si se filtra, se borra el cliente en la consola y se crea otro.

## 4. Qué hará el código con esto (P21)

Para que los pasos de arriba se entiendan, esto es lo que se implementará:

1. La pantalla de acceso muestra el botón «Entrar con Google» solo si el evento lo permite (RF-103).
2. Al pulsarlo, la aplicación genera un `state` de un solo uso y un verificador PKCE, guarda el primero y manda al usuario a Google con `scope=openid email profile` y `redirect_uri=${BASE_URL}/auth/google/callback`.
3. Google devuelve a esa ruta con un código; la aplicación lo canjea **desde el servidor** (el secreto no sale de ahí), valida el emisor, el público y que el correo venga verificado (SEC-03), y comprueba que el `state` es el suyo y no se ha usado.
4. Si el correo ya existe como cuenta local, se vincula a esa cuenta en lugar de crear otra (RF-102). Si no existe, se crea con `password_hash` a `null` (cuentas solo de OAuth, ya previstas en el esquema).

## 5. Errores frecuentes y qué significan

| Lo que ves | Qué pasa | Qué hacer |
|---|---|---|
| `redirect_uri_mismatch` | La dirección que pide la aplicación no está entre las autorizadas, o no es idéntica | Copia la del paso 5 tal cual: mismo `https`, mismo dominio, misma ruta, sin barra final |
| *Invalid Origin: URIs must not contain a path* | Pegaste la ruta de retorno en **Authorized JavaScript origins** | Esa caja se queda vacía; la ruta va en **Authorized redirect URIs** |
| «Acceso bloqueado: esta aplicación no está verificada» | Se pidió un permiso sensible y el proyecto no está verificado | Vuelve al paso 4 y deja solo los tres permisos básicos |
| «Acceso bloqueado: la aplicación no ha completado el proceso de verificación» y estás en **Testing** | Con permisos básicos no debería pasar; si pasa, el estado es *Testing* y el permiso no es de los tres básicos | Revisa los permisos o publica la aplicación (paso 7) |
| `invalid_client` | El `GOOGLE_CLIENT_ID` o el secreto del `.env` no son los del cliente que corresponde a ese entorno | Comprueba que en staging está el cliente de pruebas, no el de producción |
| El nombre del proyecto no aparece en el selector | Se creó en otra cuenta | Cierra sesión y entra con la cuenta de la asociación |

## 6. Lo que no hay que hacer

- **No crear el proyecto en modo Personal.** Queda atado a una sola cuenta y no se puede convertir en Externo.
- **No añadir permisos «por si acaso».** Cada permiso de más es una revisión de Google y una pantalla de consentimiento más larga.
- **No activar APIs** ni crear cuentas de servicio: no hacen falta.
- **No reutilizar un cliente entre producción y pruebas** ni copiar el `.env` de una a otra.
- **No pegar el secreto en el chat** ni en ningún sitio que quede escrito fuera del `.env` del servidor.

## 7. Verificación final

- [ ] El proyecto `ludoteca` existe y lo ves con la cuenta de la asociación.
- [ ] **Audience** dice **External** y el estado de publicación es **In production**.
- [ ] **Data access** lista solo `openid`, `userinfo.email` y `userinfo.profile`.
- [ ] **Authorized domains** contiene `floyd303.com`.
- [ ] Existen **dos** clientes: `Ludoteca producción` y `Ludoteca pruebas`.
- [ ] El de producción tiene las tres direcciones de retorno; el de pruebas, dos.
- [ ] Los cuatro valores (dos identificadores y dos secretos) están anotados y cada uno irá a su `.env`.
- [ ] Hay un **segundo propietario** en el proyecto.

## 8. Decisiones y pendientes

- Las decisiones de este registro están en **ADR-028** (`docs/anexos/a-decisiones-adr.md`): proyecto de la asociación, tipo Externo, un cliente por entorno, permisos básicos y verificación de marca opcional.
- El pendiente de que esto lo haga una persona está en **PEN-35** (`docs/pendientes.md`) y en la tabla de bloqueos externos del plan.
- La página de privacidad pública (**PEN-21**) solo hace falta si la asociación quiere la verificación de marca; el acceso con Google funciona sin ella.
