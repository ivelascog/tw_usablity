# TW Usability

Aplicación Fastify con una base de datos MySQL, preparada para ejecutarse con Docker Compose.

## Arranque con Docker

1. Opcionalmente, copia `.env.docker.example` como `.env` y cambia las contraseñas.
2. Construye y arranca los servicios:

   ```sh
   docker compose up --build -d
   ```

3. Abre <http://localhost:3000>.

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

El puerto público se puede cambiar con `APP_PORT`. Las variables disponibles están documentadas en `.env.docker.example`.

## Distribuir solo la imagen

Construye la imagen:

```sh
docker build -t tw-usability:latest .
```
