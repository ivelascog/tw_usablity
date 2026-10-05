# TW Usability

Aplicación Fastify con una base de datos MySQL, preparada para ejecutarse con Docker Compose.

## Arranque con Docker

1. Copia `.env.example` como `.env` si todavía no existe y configura las contraseñas.
2. Construye y arranca los servicios:

   ```sh
   docker compose up --build -d
   ```

3. Con `HTTPS_ENABLED=false`, abre <http://localhost:3000> (o el puerto `APP_PORT`).
   Con `HTTPS_ENABLED=true`, usa HTTPS y el dominio de tu certificado.

Toda la configuración está en `.env`, tanto para Docker como para `npm start`.
El ejemplo activa HTTP. Si se omite `HTTPS_ENABLED`, el servidor usa HTTPS.
HTTPS requiere TLS 1.2 como mínimo. En este modo las
respuestas incluyen HSTS y la cookie de sesión usa `Secure`.
Esta configuración usa el soporte HTTPS de [Fastify](https://fastify.dev/docs/latest/Reference/Server/#https).

`CERT_DIRECTORY` indica una carpeta existente del host. Compose la monta en
`/cert` en modo de solo lectura. `TLS_CERT_FILE` y `TLS_KEY_FILE` indican archivos
relativos a esa carpeta, por lo que el mismo `.env` funciona dentro y fuera de Docker.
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
Tras renovar los certificados, ejecuta `docker compose restart app` para recargarlos.

### Arranque sin certificado SSL

Establece `HTTPS_ENABLED=false` en `.env` y ejecuta:

```sh
docker compose up --build -d
```

Abre <http://localhost:3000> (o el host y el puerto `APP_PORT`). Este modo establece
`HTTPS_ENABLED=false`, no lee certificados, omite HSTS y permite usar la cookie
de sesión por HTTP.

Fuera de Docker, configura `HTTPS_ENABLED=false` en `.env` y ejecuta `npm start`.
También puedes establecer la variable en PowerShell:

```powershell
$env:HTTPS_ENABLED = 'false'
npm start
```

MySQL sigue siendo necesario. Para volver a HTTPS, establece `HTTPS_ENABLED=true`
y proporciona los certificados. Docker usa siempre el mismo `compose.yaml`.
`APP_PORT` también configura el puerto al ejecutar `npm start` (salvo que definas
`PORT`). `MYSQL_HOST` y `MYSQL_PORT` se usan localmente; Compose conecta a
`database:3306` y comparte las credenciales del mismo `.env`.

Para consultar el estado y los logs:

```sh
docker compose ps
docker compose logs -f app
```

Cada arranque de la aplicación vacía y recrea las tablas del estudio. Los datos
se reinician aunque el volumen de MySQL se conserve. Para desactivar expresamente
este comportamiento, establece `RESET_DATABASE_ON_START=false`.

Para detener los servicios conservando los datos:

```sh
docker compose down
```

Para eliminar también la base de datos persistida (acción irreversible):

```sh
docker compose down --volumes
```

El puerto público se puede cambiar con `APP_PORT`. Las variables disponibles están documentadas en `.env.example`.

La versión de TimeWidget se configura una sola vez mediante `TIME_WIDGET_SCRIPT_URL`.
Si la variable queda vacía, la aplicación usa la URL predeterminada definida en
`src/routes.js`.

## Respuestas del estudio

En `study_task_attempts`, `response` es JSON: una respuesta única se guarda como
un número (`12`) y las respuestas múltiples como una lista (`[12, 8]` o
`["Coastal Stations", "Interior Stations"]`). `comments` conserva los comentarios
opcionales. `final_status` contiene exclusivamente el estado final del widget:
selección, grupos de TimeBoxes y TimeBoxes seleccionados.

Después de la tarea 9 se abre `final-questionnaire.html`, con ocho escalas de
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
