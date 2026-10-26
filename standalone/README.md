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
- Tras seleccionar una valoración, **Continue** vuelve al inicio para
  repetir la toma. También puedes recargar la página en cualquier momento.

La página no guarda respuestas, no crea sesiones y no envía datos al estudio.
El diseño está integrado y los datos se leen del CSV, sin incrustarlos en el HTML;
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
  opción de empate. Después de Submit answer aparece la valoración.
- Finish task reinicia la demostración local para repetir la toma.

Para seguir el guion, utiliza selecciones de práctica entre enero y junio
de 2025. No hay ninguna pregunta real del estudio ni envío de respuestas.
