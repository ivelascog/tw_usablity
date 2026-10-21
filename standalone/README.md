# Página para grabar el vídeo

Abre `video-task.html` directamente en Chrome con doble clic. Es un único
archivo autónomo: incluye los estilos, D3, TimeWidget y datos reales del estudio (Weather.csv), con el mismo filtro temporal y de
series completas que las tareas: enero de 2023 a junio de 2025 (último mes
disponible en los datos actuales), con 660 estaciones y 19.800 registros.
Se puede copiar a cualquier carpeta y utilizar sin conexión, sin arrancar
la aplicación ni la base de datos.

- **Start task** muestra el gráfico interactivo y abre la guía lateral.
- Los títulos, enunciados y respuestas usan textos de práctica redactados
  para el vídeo, sin copiar una tarea real del estudio. Puedes editarlos en el HTML.
- **Submit answer** bloquea el gráfico y muestra la valoración, como en
  las tareas del estudio.
- Tras seleccionar una valoración, **Continue** vuelve al inicio para
  repetir la toma. También puedes recargar la página en cualquier momento.

La página no guarda respuestas, no crea sesiones y no envía datos al estudio.
El diseño y las bibliotecas están integrados como una copia independiente;
los cambios posteriores en la aplicación no modifican este archivo.

## Escenas 10 y 11

Abre `video-scenes-10-11.html` con doble clic. Esta segunda página también
es un único archivo sin dependencias externas y usa textos de práctica
redactados para el vídeo.

- Incluye los datos reales de `WeatherWithStationGroups.csv`, con el mismo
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
