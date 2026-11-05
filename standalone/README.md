# Página para grabar el vídeo

Desde la raíz del repositorio, inicia un servidor estático:

```sh
python -m http.server 8000
```

Abre `http://localhost:8000/standalone/video-task.html` en Chrome.
La página lee `../public/data/Weather.csv` al pulsar **Start task**, con el mismo filtro temporal y de
series completas que las tareas: enero de 2023 a junio de 2025 (último mes
disponible en los datos actuales), con 660 estaciones y 19.800 registros.
No hace falta arrancar la aplicación ni la base de datos. Hay que servir tanto
`standalone/` como `public/data/`, conservando su estructura: abrir el HTML con
doble clic no permite cargar el CSV en el navegador.
Necesita conexión a Internet para cargar D3 y TimeWidget desde
jsDelivr, con las mismas URL predeterminadas que utiliza la aplicación:

- D3: `https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js`.
- TimeWidget: `https://cdn.jsdelivr.net/npm/time-widget@latest/dist/TimeWidget.min.js`.

- **Start task** muestra el gráfico interactivo y abre la guía lateral.
- Los títulos, enunciados y respuestas usan textos de práctica redactados
  para el vídeo, sin copiar una tarea real del estudio. Puedes editarlos en el HTML.
- **Submit answer** bloquea el gráfico y muestra la valoración, como en
  las tareas del estudio.
- Tras responder las escalas de facilidad y confianza, **Continue** vuelve al inicio para
  repetir la toma. También puedes recargar la página en cualquier momento.

La página no guarda respuestas, no crea sesiones y no envía datos al estudio.
El diseño reutiliza `../public/tasks/task-page.css` y su base `../public/study-common.css`;
`video-task.css` contiene solo el espaciado propio de la grabación. Los datos se leen del CSV, sin incrustarlos en el HTML;
D3 y TimeWidget se cargan desde el CDN al abrir la página.

## Escenas 10 y 11

Abre `http://localhost:8000/standalone/video-scenes-10-11.html` con el mismo servidor.
Esta segunda página también carga D3 y TimeWidget desde el mismo CDN y usa textos de práctica
redactados para el vídeo.

- Lee los datos reales de `../public/data/WeatherWithStationGroups.csv`, con el mismo
  filtro que la página anterior y las categorías originales de las estaciones.
- Interior Stations aparece en naranja y Coastal Stations en azul. Sus
  recuentos totales aparecen debajo de Groups. Al dibujar una selección,
  las líneas seleccionadas mantienen el color de su categoría.
- La guía empieza cerrada para dejar visibles el gráfico y sus controles.
- Hay dos respuestas: un campo numérico y una lista de comparación con la
  opción de empate. Después de Submit answer aparece el cuestionario de facilidad y confianza.
- Continue reinicia la demostración local para repetir la toma.

Para seguir el guion, utiliza selecciones de práctica entre enero y junio
de 2025. No hay ninguna pregunta real del estudio ni envío de respuestas.

## Escena 6 con datos simplificados

Abre `http://localhost:8000/standalone/video-scene-6.html` con el mismo servidor.
Mantiene la estructura, los estilos, los controles, el formulario y las URL de
D3 y TimeWidget de `video-task.html`. No utiliza la base de datos del estudio.

- Carga `standalone/data/scene-6-weather.csv`: cinco estaciones ficticias,
  con 30 valores mensuales por estación, de enero de 2023 a junio de 2025.
- **Start task** muestra cinco TimeBoxes ya preparados en Group 1, de izquierda
  a derecha: marzo de 2023 (Contains + And), septiembre de 2023
  (Intersect + And), marzo de 2024 (Intersect + And), septiembre de
  2024 (Intersect + Or) y marzo de 2025 (Intersect + Or). Quedan cinco
  meses libres entre cada cuadro y el siguiente.
- Los tres primeros cubren 5–15 °C y los dos últimos, 20–25 °C. La regla es
  `(1 And 2 And 3) Or 4 Or 5`. La selección inicial es **Group 1 (3)** y
  **Non selected (2)**.
- A cumple 1, 2 y 3; B solo 4; D solo 5. C cumple 1 y 2 pero queda fuera
  por no cumplir 3, 4 ni 5. E no cumple ninguna condición. La guía incluye
  las trayectorias de cada estación y una tabla con los cinco TimeBoxes.
- La guía empieza cerrada para grabar. Todos los TimeBoxes siguen siendo
  editables: clic derecho para cambiar los modos, arrastrar para moverlos
  o redimensionarlos y Coordinates para ajustar los límites.
- Los números 1–5 se añaden como rótulos al editar el vídeo, como indica el
  guion; no se incorporan al widget. Los cinco cuadros se identifican por
  su orden de izquierda a derecha.
- **Submit answer**, cuestionario y **Continue** reinician la demostración
  local. También se puede recargar para restaurar los datos y cinco cuadros.

## Cuestionario después de la actividad

Las tres páginas standalone incluyen el mismo cuestionario que las páginas
normales de tareas, tomado de `public/tasks/shared/task-layout.html`:

- Facilidad de la tarea: escala obligatoria de 1 (Very difficult) a 5 (Very easy).
- Confianza en la respuesta: escala obligatoria de 1 (Very unconfident) a
  5 (Very confident).
- Comentarios opcionales, con un máximo de 5.000 caracteres.

El cuestionario aparece al pulsar **Submit answer**: se bloquean el gráfico y
la respuesta, y el foco pasa a la primera escala. **Continue** exige responder
ambas escalas y reinicia la práctica, limpiando también las valoraciones y el
comentario. No se envían ni guardan respuestas en el estudio.
