# Attention test

Las páginas `group-1-question.html` e `intersects-question.html` son los controles
de atención 1 y 2 del estudio. El primero se muestra antes del vídeo; el segundo,
después de la tarea 3. Sus formularios guardan la respuesta antes de continuar.
Ambos ejemplos usan TimeWidget real: dibuja las series, aplica las selecciones
y calcula los recuentos de los grupos. Los datos y filtros están en `examples.js`.
El estilo compartido procede de `../tasks/task-page.css`.

`../vendor/` contiene copias de la compilación local de TimeWidget y de D3 7.9.0,
con sus licencias. Los widgets no necesitan una CDN; los formularios requieren
la aplicación y una sesión con consentimiento. Los PNG son capturas de referencia.

Si modificas TimeWidget, vuelve a compilarlo y actualiza
`../vendor/TimeWidget.min.js` desde `TimeWidget/dist/TimeWidget.min.js`.

En la aplicación se sirven en `/attention-test/group-1-question.html` y
`/attention-test/intersects-question.html`. Cada tipo de pregunta tiene su
propia carpeta dentro de `public`; las bibliotecas se comparten en `../vendor/`.
