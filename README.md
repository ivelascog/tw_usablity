# TW Usability

Aplicación Fastify con una base de datos MySQL, preparada para ejecutarse con Docker Compose.

## Arranque con Docker

Hay dos despliegues Compose independientes que pueden funcionar simultáneamente:

| Entorno | Archivo | Acceso | Debug del estudio | Proyecto Compose |
| --- | --- | --- | --- | --- |
| Desarrollo | `compose.dev.yaml` | https://tu-dominio:3000 | Activado | `tw-usability-dev` |
| Producción | `compose.prod.yaml` | https://tu-dominio (443) | Desactivado | `tw-usability-prod` |

Cada despliegue tiene su propia imagen, red, MySQL y volumen de datos. MySQL no
publica puertos del host, por lo que ambos pueden arrancar juntos sin ocupar el
3306 local. Las aplicaciones esperan a que su MySQL esté disponible.
Ambas usan el código incluido en su imagen, sin recarga automática: ejecuta de
nuevo el comando `up` correspondiente para reconstruir y aplicar cambios.

### Desarrollo

Copia `.env.docker.dev.example` como `.env.docker.dev`, configura las contraseñas
y las rutas de certificados (`CERT_DIRECTORY`, `TLS_CERT_FILE`, `TLS_KEY_FILE`),
igual que en producción.
Después ejecuta:

```sh
npm run docker:dev:up
```

Abre `https://tu-dominio:3000`, usando el dominio del certificado. En el servidor
actual: <https://ivelascog.duckdns.org:3000>. El certificado del dominio no cubre
la IP `192.168.2.18` ni `localhost`.
Este despliegue fija `HTTPS_ENABLED=true`, `NODE_ENV=development` y
`STUDY_DEBUG_MODE=true`; monta los certificados en modo de solo lectura. Debug corresponde a la
navegación libre del estudio, sin un inspector de Node adicional.

En el servidor actual el despliegue está en `/home/ivelascog/tw-usability-dev` y
conserva el nombre de proyecto anterior `tw_usability` para mantener su volumen.
Para actualizarlo desde esa carpeta usa:

```sh
docker compose -p tw_usability -f compose.dev.yaml --env-file .env.docker.dev up --build -d
```

### Producción

Copia `.env.docker.prod.example` como `.env.docker.prod`, configura las contraseñas
y establece `CERT_DIRECTORY` con una carpeta existente que contenga los certificados.
Por ejemplo, para Let's Encrypt:

```dotenv
CERT_DIRECTORY=/home/ivelascog/MediaServer/swag/config/etc/letsencrypt
TLS_CERT_FILE=live/ivelascog.duckdns.org/fullchain.pem
TLS_KEY_FILE=live/ivelascog.duckdns.org/privkey.pem
```

Monta la carpeta que incluye `live` y `archive` para conservar sus enlaces simbólicos.
Los archivos se montan en `/cert` en modo de solo lectura y deben ser legibles por
el usuario `node` del contenedor (UID 1000), incluida la clave privada.
Si faltan o no se pueden leer, la aplicación no arranca.

```sh
npm run docker:prod:up
```

Abre `https://tu-dominio`. SWAG publica el puerto 443 del host y dirige las
peticiones por HTTPS al puerto 3000 interno de producción. Conecta SWAG a la red
externa `tw-usability-prod_default` y configura como upstream
`https://tw-usability-prod-app-1:3000`. La aplicación no publica puertos del host.
La conexión interna también usa TLS 1.2 como mínimo, HSTS y cookies `Secure`. Este despliegue fija `NODE_ENV=production`, `HTTPS_ENABLED=true` y
`STUDY_DEBUG_MODE=false`. SWAG conserva el puerto 443 público.

Tras renovar los certificados, recárgalos con:

```sh
docker compose -p tw-usability-prod -f compose.prod.yaml --env-file .env.docker.prod restart app
```

### Operación y datos

```sh
npm run docker:dev:ps
npm run docker:dev:logs
npm run docker:dev:down

npm run docker:prod:ps
npm run docker:prod:logs
npm run docker:prod:down
```

`down` conserva el volumen de datos de su entorno. Los nuevos despliegues usan
`RESET_DATABASE_ON_START=false` por defecto y en sus ejemplos: reiniciar o
reconstruir no borra las respuestas. Establecerlo en `true` vacía las tablas del
estudio en cada arranque de la aplicación. Cambiar las contraseñas del archivo de
entorno no modifica las de un volumen MySQL que ya haya sido inicializado.

Los comandos npm incluyen siempre el proyecto, el archivo Compose y el archivo de
entorno correspondientes. Para operaciones manuales usa esos mismos argumentos,
como en el ejemplo de renovación de certificados. No asignes el mismo nombre de
proyecto a ambos entornos. Los archivos reales `.env*` están excluidos de Git y
de la imagen Docker; las variables de la terminal tienen prioridad.

La configuración anterior (`compose.yaml`, `.env.docker` y `npm run docker:up`,
`docker:down`, `docker:logs`) se conserva para los despliegues existentes. Los
nuevos entornos no reutilizan ni migran su volumen: comienzan con bases vacías.
Si el despliegue anterior ocupa el 3000 o el 443, detenlo antes de arrancar el
nuevo entorno en ese puerto. Para conservar respuestas existentes hay que
exportarlas e importarlas al nuevo MySQL antes de usar producción.

### Ejecución sin Docker

Copia `.env.local.example` como `.env.local`, configura tu MySQL local y ejecuta
`npm start`. El ejemplo local activa HTTP y debug. `APP_PORT` configura el puerto
(salvo que definas `PORT`); `MYSQL_HOST` y `MYSQL_PORT` apuntan a tu MySQL.
Localmente, si no existe `.env.local`, se admite el antiguo `.env` como respaldo;
si tampoco existe, se carga `.env.local.example` (o `.env.example`). Para elegir
otro archivo, define `APP_ENV_FILE`. Dentro del contenedor, `APP_RUNTIME=docker`
desactiva esta carga local y se usan las variables que inyecta Docker.

La versión de TimeWidget se configura mediante `TIME_WIDGET_SCRIPT_URL` en cada
entorno. Si queda vacía, se usa la URL predeterminada de `src/routes.js`.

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

El vídeo de introducción se aloja en `public/media/introduction-1080p.mp4`
(1920 × 1080, H.264 con audio AAC). El reproductor HTML reproduce directamente
este archivo, sin YouTube ni selección automática de una resolución inferior.
La ruta `/media/introduction-1080p.mp4` sirve el contenido por fragmentos
HTTP para permitir la carga progresiva y los saltos en la reproducción.
Docker incluye el archivo al copiar `public`; reconstruye la imagen para
incorporar este cambio al servidor. `Continue` se habilita al finalizar el vídeo.

En el menú debug, `Additional video` aparece entre `Task 5` y `Task 6`.
La página `/additional-video.html` utiliza el mismo reproductor y estilo que
la introducción. Para incorporar el vídeo, coloca el MP4 en
`public/media/additional-video.mp4`; se sirve con soporte de rangos HTTP.
En debug se puede continuar a `Task 6` aunque el archivo aún no esté disponible.
La página y el vídeo adicional solo están disponibles con `STUDY_DEBUG_MODE=true`.

Ambos reproductores incluyen un menú desplegable de capítulos integrado en el
marco del vídeo. Los títulos y tiempos se leen directamente de las pistas
`<track kind="chapters">`: `public/media/introduction-1080p.chapters.vtt` y
`public/media/additional-video.chapters.vtt`. No son subtítulos.
El menú muestra el capítulo actual y permite saltar a su inicio conservando el
estado de reproducción o pausa. Los tiempos fuera de la duración se deshabilitan.
La introducción contiene ocho capítulos y el vídeo adicional cuatro.
Para cambiar los capítulos, edita el VTT correspondiente; no hace falta modificar
el MP4. En Docker hay que reconstruir la imagen para incorporar los cambios.
Los archivos antiguos `public/*-chapters.vtt` y `public/video-chapters.json` se
conservan por compatibilidad, pero el reproductor utiliza únicamente los VTT de
`media`, sin depender de que el navegador ofrezca un menú nativo de capítulos.

Al enviar el cuestionario final tras completar las nueve tareas, el servidor
calcula el tiempo total desde `study_participants.first_seen_at` (creación de la
sesión al aceptar el consentimiento) hasta el primer `submitted_at` del
cuestionario. Si es inferior a 20 minutos, redirige a Prolific con `CS6GOTW0`;
con 20 minutos o más usa `CIIULKB9`. Reenviar el cuestionario o volver a la
página conserva el resultado original. El modo debug no redirige a Prolific.

Las dos fechas se guardan en MySQL; el total en segundos se obtiene de su
diferencia, sin depender de un cronómetro del navegador. Incluye instrucciones,
vídeo, controles, tareas, cuestionario y pausas. Retomar la misma sesión no
reinicia el inicio. Un participante que aún no haya enviado el cuestionario
no tiene tiempo final. Para consultar los tiempos de los estudios terminados:

```sql
SELECT p.prolific_pid, p.study_id, p.session_id,
       p.first_seen_at AS started_at, q.submitted_at AS completed_at,
       TIMESTAMPDIFF(SECOND, p.first_seen_at, q.submitted_at) AS total_seconds
FROM study_participants p
JOIN study_final_questionnaires q ON q.participant_token = p.participant_token;
```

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

## Estilos compartidos

- `public/study-common.css`: base y componentes reutilizables (contenedores, guía, tablas, formularios, botones y accesibilidad).
- `public/study-page.css`: variantes de las páginas informativas; importa la base común.
- `public/tasks/task-page.css`: variantes de las tareas y del widget; importa la misma base. Las tres páginas de `standalone/` también utilizan esta hoja.
- Las hojas de consentimiento, cuestionario, comprobaciones y grabación contienen sus particularidades. Los cambios de componentes compartidos deben hacerse en la base, sin copiarlos en los HTML ni en hojas de otras páginas.

`npm test` comprueba también que los CSS y sus importaciones se sirven correctamente y que los HTML no incluyen estilos incrustados.
