# TW Usability

Aplicación Fastify con una base de datos MySQL, preparada para ejecutarse con Docker Compose.

## Arranque con Docker

1. Copia `.env.docker.example` como `.env.docker` si todavía no existe y configura las contraseñas.
2. Construye y arranca los servicios:

   ```sh
   npm run docker:up
   ```

3. Con `HTTPS_ENABLED=false`, abre <http://localhost:3000> (o el puerto `APP_PORT`).
   Con `HTTPS_ENABLED=true`, usa HTTPS y el dominio de tu certificado.

La configuración está separada: `npm start` carga `.env.local` y Docker Compose
usa `.env.docker` mediante los comandos `npm run docker:*`. También puedes usar
directamente `docker compose --env-file .env.docker ...`; pasa ese argumento en
todos los comandos de Compose para mantener la misma configuración.
Los archivos reales están excluidos de Git y de la imagen Docker.
Los ejemplos activan HTTP. Si se omite `HTTPS_ENABLED`, el servidor usa HTTPS.
HTTPS requiere TLS 1.2 como mínimo. En este modo las
respuestas incluyen HSTS y la cookie de sesión usa `Secure`.
Esta configuración usa el soporte HTTPS de [Fastify](https://fastify.dev/docs/latest/Reference/Server/#https).

`CERT_DIRECTORY` indica una carpeta existente del host. Compose la monta en
`/cert` en modo de solo lectura. `TLS_CERT_FILE` y `TLS_KEY_FILE` indican archivos
relativos a esa carpeta. Configura esta ruta en `.env.docker`; para ejecución
local configura las rutas del equipo en `.env.local`.
Con HTTP puedes dejar `CERT_DIRECTORY=.`; no hacen falta archivos de certificados.

Por ejemplo, para Let's Encrypt:

```dotenv
HTTPS_ENABLED=true
CERT_DIRECTORY=/home/ivelascog/MediaServer/swag/config/etc/letsencrypt
TLS_CERT_FILE=live/ivelascog.duckdns.org/fullchain.pem
TLS_KEY_FILE=live/ivelascog.duckdns.org/privkey.pem
```

Monta la carpeta que incluye `live` y `archive` para conservar sus enlaces simbólicos.

Los certificados deben ser legibles por el usuario `node` del contenedor (UID 1000),
incluida la clave privada. Si faltan o no se pueden leer, la aplicación no arranca.
Tras renovar los certificados, ejecuta `docker compose --env-file .env.docker restart app` para recargarlos.

### Arranque sin certificado SSL

Establece `HTTPS_ENABLED=false` en `.env.docker` y ejecuta:

```sh
npm run docker:up
```

Abre <http://localhost:3000> (o el host y el puerto `APP_PORT`). Este modo establece
`HTTPS_ENABLED=false`, no lee certificados, omite HSTS y permite usar la cookie
de sesión por HTTP.

Fuera de Docker, copia `.env.local.example` como `.env.local`, configura las
credenciales de tu MySQL local y ejecuta `npm start`. El ejemplo local activa
HTTP y el modo debug; el ejemplo Docker desactiva el modo debug.
Puedes configurar `HTTPS_ENABLED=false` en `.env.local`.
También puedes establecer la variable en PowerShell:

```powershell
$env:HTTPS_ENABLED = 'false'
npm start
```

MySQL sigue siendo necesario. Para volver a HTTPS, establece `HTTPS_ENABLED=true`
y proporciona los certificados. Docker usa siempre el mismo `compose.yaml`.
`APP_PORT` también configura el puerto al ejecutar `npm start` (salvo que definas
`PORT`). `MYSQL_HOST` y `MYSQL_PORT` se usan localmente; Compose conecta a
`database:3306` con las credenciales de `.env.docker`.

Las variables definidas en la terminal tienen prioridad sobre las del archivo.
Localmente, si no existe `.env.local`, se admite el antiguo `.env` como respaldo;
si tampoco existe, se carga `.env.local.example` (o `.env.example`). Para elegir
otro archivo local, define `APP_ENV_FILE` con su ruta antes de `npm start`.
Dentro del contenedor, `APP_RUNTIME=docker` desactiva esta carga local:
se usan exclusivamente las variables que inyecta Docker.

Para consultar el estado y los logs:

```sh
docker compose --env-file .env.docker ps
npm run docker:logs
```

Cada arranque de la aplicación vacía y recrea las tablas del estudio. Los datos
se reinician aunque el volumen de MySQL se conserve. Para desactivar expresamente
este comportamiento, establece `RESET_DATABASE_ON_START=false`.

Para detener los servicios conservando los datos:

```sh
npm run docker:down
```

Para eliminar también la base de datos persistida (acción irreversible):

```sh
docker compose --env-file .env.docker down --volumes
```

El puerto público se puede cambiar con `APP_PORT` en cada archivo. Las variables
disponibles están documentadas en `.env.local.example` y `.env.docker.example`.

La versión de TimeWidget se configura una sola vez mediante `TIME_WIDGET_SCRIPT_URL`.
Si la variable queda vacía, la aplicación usa la URL predeterminada definida en
`src/routes.js`.

## Respuestas del estudio

La entrada `/` abre `public/informed-consent/informed-consent.html`. El documento
de información está en la misma carpeta, con el contacto `ivan.velasco@urjc.es`.
La aceptación exige las siete confirmaciones y registra la versión del documento
(SHA-256), la decisión y la fecha del servidor en `study_consents`. A continuación
se muestran las instrucciones en `/instructions.html`. Los identificadores de
Prolific se conservan durante este recorrido. Las tareas y sus API exigen una
sesión con consentimiento aceptado en producción. El modo debug permite
saltar entre todas las páginas sin aceptar el consentimiento ni completar pasos
previos. Si no hay sesión, crea una sesión identificada con el prefijo `debug:`,
sin registrar una aceptación de consentimiento. Con `STUDY_DEBUG_MODE=true`,
todas las páginas HTML muestran la misma navegación: consentimiento,
instrucciones, vídeo, controles de atención y comprensión, las nueve tareas,
cuestionario final y guía de referencia. Los enlaces conservan los parámetros
de Prolific e indican la página actual. La primera tarea reutiliza esa sesión.
En debug, la incompatibilidad de dispositivo, los fallos de controles y el
rechazo o retirada de consentimiento no redirigen fuera del estudio.

Las instrucciones incluyen el formulario demográfico: edad, género, estudios,
conocimientos de informática y familiaridad con herramientas de visualización.
`GET /demographics` recupera sus respuestas y `POST /demographics` las valida y
guarda en `study_demographics` antes de continuar al primer control de atención.
Ambas rutas exigen consentimiento aceptado. Una recarga permite revisar y editar
los datos guardados.

Rechazar sin una sesión previa no crea un participante. Desde las instrucciones
se puede volver al formulario y retirar el consentimiento; se registra la nueva
decisión y se bloquea el acceso posterior al estudio. La tabla de consentimientos
se crea al arrancar y se incluye en el reinicio del esquema configurado por
`RESET_DATABASE_ON_START`. Las capturas y pruebas de interfaz no requieren
reiniciar ni conectar la base de datos del estudio.

Las páginas y recursos de las tareas están en `public/tasks/`; los del
cuestionario final, en `public/final-questionnaire/`. Los ejemplos de atención
se encuentran en `public/attention-test/`. Las rutas siguen esa misma estructura.

Cada `public/tasks/task-N.html` contiene su título, enunciado (párrafos, listas
y negritas) y los campos de respuesta específicos dentro de
`<template id="task-answers">`. La estructura común está en
`public/tasks/shared/task-layout.html`: cabecera, estilos y scripts,
botón de inicio, guía, contenedor del widget, formulario y preguntas de facilidad
y comentarios. `src/task-pages.js` compone ambas partes en
el servidor para entregar un HTML completo al navegador. Los archivos de cada
tarea son fragmentos; para verlos se debe abrir la ruta de la aplicación.

`task-page.js` conecta ese HTML con el widget, el cronómetro, el progreso, el
guardado y la recuperación de respuestas; no genera los enunciados ni los
formularios. `reference-guide.js` gestiona la carga compartida de la guía.

El recorrido es consentimiento → instrucciones → Attention check 1 → vídeo →
Comprehension check 1 → Comprehension check 2 → tareas 1–3 → Attention check 2 →
tareas 4–9 → cuestionario final. `public/comprehension-check/` contiene las dos
páginas con las preguntas de comprensión y sus figuras de TimeWidget real.
La primera ilustra el modo Intersects con tres líneas; la segunda muestra dos
TimeBoxes en Group 1 con 7 estaciones seleccionadas y 23 sin seleccionar.
`study_checks` conserva la primera respuesta a cada control de atención y si es
correcta. Los controles de comprensión permiten dos intentos, guardados como
`comprehension-N-attempt-1` y `comprehension-N-attempt-2`; los reenvíos del mismo
intento conservan su respuesta original. El resultado definitivo se guarda como
`comprehension-N` al acertar o agotar los dos intentos. Recargar no los reinicia
y un resultado fallido no desbloquea el siguiente paso.
El vídeo solo registra su finalización. Fallar un control de atención redirige
a Prolific con el código `CV2E0QRH`; tras dos errores de comprensión se muestra
un mensaje para cancelar la participación y un enlace con el código `C1GWXOOU`.
El progreso permite retomar el paso pendiente, incluido el control tras la tarea 3.

Al enviar el cuestionario final tras completar las nueve tareas, el servidor
calcula el tiempo total desde `study_participants.first_seen_at` (creación de la
sesión al aceptar el consentimiento) hasta el primer `submitted_at` del
cuestionario. Si es inferior a 20 minutos, redirige a Prolific con `CS6GOTW0`;
con 20 minutos o más usa `CIIULKB9`. Reenviar el cuestionario o volver a la
página conserva el resultado original. El modo debug no redirige a Prolific.

Cada tarea muestra primero el enunciado y el botón `Start task`. El cronómetro
empieza al pulsarlo, cuando se muestra TimeWidget. `Submit answer` detiene el
cronómetro, guarda la respuesta y el estado del gráfico, y bloquea su edición.
Solo entonces aparecen las preguntas de dificultad y
comentarios, junto a `Continue`. Ese último envío completa la tarea sin
modificar el tiempo registrado. Si falla el guardado de la respuesta, el botón
permite reintentarlo manteniendo el tiempo detenido. Una recarga después de
guardar la respuesta recupera las preguntas finales pendientes.

En `study_task_attempts`, `response` es JSON: una respuesta única se guarda como
un número (`12`) y las respuestas múltiples como una lista (`[12, 8]` o
`["Coastal Stations", "Interior Stations"]`). `comments` conserva los comentarios
opcionales. `final_status` contiene exclusivamente el estado final del widget:
selección, grupos de TimeBoxes y TimeBoxes seleccionados.

La tarea 2 evalúa Intersects y la 3, Contains. La tarea 6 guarda tres respuestas:
el grupo con más estaciones y los recuentos de Group 1 y Group 2, por ejemplo
`["Group 1", 12, 8]`. La escala guardada en `difficulty` representa facilidad:
1 = Very difficult y 5 = Very easy. La pregunta de confianza se ha retirado;
`confidence` se guarda como NULL en los nuevos envíos y conserva los datos históricos.
Los datos anteriores que usaban la escala inversa de
dificultad requieren una interpretación separada; no se convierten al arrancar.
El campo histórico `without_assistance` del cuestionario final corresponde ahora
a «I was able to complete the tasks.».

Después de la tarea 9 se abre `final-questionnaire/final-questionnaire.html`, con ocho escalas de
acuerdo de 1 a 5 y tres preguntas abiertas opcionales. Las respuestas se guardan
en `study_final_questionnaires`, vinculadas al participante mediante
`participant_token`. Cada participante tiene un único cuestionario; los reintentos
de envío conservan la primera respuesta guardada. La tabla se crea al arrancar
y se incluye en el reinicio del esquema. El regreso a Prolific se realiza después
de guardar el cuestionario; en modo debug se muestra la confirmación en la página.

## Distribuir solo la imagen

Construye la imagen:

```sh
docker build -t tw-usability:latest .
```
