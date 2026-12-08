(async () => {
  const date = month => new Date(Date.UTC(2023, month, 1));
  const months = Array.from({ length: 12 }, (_, month) => date(month));
  const isIntersects = document.body.dataset.example === 'intersects';

  function station(id, temperatures) {
    return temperatures.map((temperature, month) => ({
      STAID: id,
      DATE: months[month],
      TG: temperature
    }));
  }

  function timeBox(startMonth, endMonth, minimum, maximum, mode = 'intersect') {
    return {
      mode,
      aggregation: 'and',
      selectionDomain: [[date(startMonth), maximum], [date(endMonth), minimum]]
    };
  }

  const base = [-4, -3, 2, 8, 15, 24, 31, 29, 22, 14, 6, 0];
  try {
    const data = isIntersects
      ? Array.from({ length: 15 }, (_, index) => station(`Station ${index + 1}`,
          base.map((temperature, month) =>
            temperature + (index - 7) * 0.6 + Math.sin(month * 1.7 + index * 0.8) * 1.1)
        )).flat()
      : (await loadStudyWeather()).data.filter(row => row.DATE <= date(11));
    const filters = [
      {
        name: 'Group 1', isEnable: true, isActive: !isIntersects,
        brushes: isIntersects ? [] : [
          timeBox(0, 3, -10, 0),
          timeBox(6, 8, 20, 40, 'contains')
        ]
      },
      {
        name: 'Group 2', isEnable: true, isActive: isIntersects,
        brushes: isIntersects ? [timeBox(2, 7, 0, 30)] : [
          timeBox(0, 2, 10, 15),
          timeBox(6, 8, 10, 15),
          timeBox(9, 11, 10, 15)
        ]
      }
    ];
    const target = document.getElementById('time-widget');
    window.exampleWidget = TimeWidget(data, {
      target,
      x: 'DATE', y: 'TG', id: 'STAID',
      xScale: d3.scaleUtc(),
      xDomain: [date(0), date(11)],
      yDomain: [-10, 40],
      xTicks: months.map(value => [value, d3.utcFormat('%b %y')(value)]),
      xLabel: 'Month', yLabel: 'Temperature (°C)',
      width: 660, height: 470,
      margin: { left: 50, top: 50, bottom: 90, right: 20 },
      showGrid: true, showGroupMedian: false, hasDetails: false,
      showBrushesCoordinates: false, showBrushTooltip: false,
      defaultAlpha: 1, selectedAlpha: isIntersects ? 1 : 0.6,
      ...(!isIntersects && { noSelectedAlpha: 0.03, noSelectedColor: '#64748b' }),
      brushesColorScale: d3.scaleOrdinal()
        .domain([0, 1])
        .range(['#1877b9', '#d78020']),
      filters
    });

    // Activate the same group that the explanation refers to, using the
    // widget's native group control rather than replacing its rendered UI.
    if (isIntersects) {
      const group = [...target.querySelectorAll('.brushControl')]
        .find(control => control.__data__[1].name === 'Group 2');
      group.querySelector('#groupColor').click();
    }
    if (document.querySelector('[data-study-check]')) target.inert = true;
    document.body.dataset.ready = 'true';
    document.dispatchEvent(new Event('study-figure-ready'));
  } catch (error) {
    const message = document.getElementById('example-error');
    message.hidden = false;
    message.textContent = `Unable to load TimeWidget: ${error.message}`;
    console.error(error);
  }
})();
