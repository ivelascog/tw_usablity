(() => {
  const date = month => new Date(Date.UTC(2023, month, 1));
  const months = Array.from({ length: 12 }, (_, month) => date(month));
  const isIntersects = document.body.dataset.example === 'intersects';

  function station(id, temperatures) {
    return temperatures.map((temperature, month) => ({
      station: id,
      date: months[month],
      temperature
    }));
  }

  function timeBox(startMonth, endMonth, minimum, maximum) {
    return {
      mode: 'intersect',
      aggregation: 'and',
      selectionDomain: [[date(startMonth), maximum], [date(endMonth), minimum]]
    };
  }

  const base = [-4, -3, 2, 8, 15, 24, 31, 29, 22, 14, 6, 0];
  const data = isIntersects
    ? Array.from({ length: 15 }, (_, index) => station(`Station ${index + 1}`,
        base.map((temperature, month) =>
          temperature + (index - 7) * 0.6 + Math.sin(month * 1.7 + index * 0.8) * 1.1)
      )).flat()
    : [
        station('Station 1', [8, 7, 11, 15, 19, 24, 28, 27, 22, 17, 12, 9]),
        station('Station 2', [3, 4, 7, 10, 14, 18, 22, 21, 16, 11, 6, 3]),
        station('Station 3', [13, 12, 15, 18, 22, 28, 32, 31, 26, 21, 17, 14])
      ].flat();

  // These are real TimeGroups and TimeBoxes. TimeWidget computes memberships,
  // draws the station lines and boxes, and renders its own group counts.
  const filters = [
    {
      name: 'Group 1', isEnable: true, isActive: !isIntersects,
      brushes: isIntersects ? [] : [timeBox(4, 5, 13, 20)]
    },
    {
      name: 'Group 2', isEnable: true, isActive: isIntersects,
      brushes: [isIntersects ? timeBox(2, 7, 0, 30) : timeBox(4, 5, 26, 30)]
    }
  ];

  try {
    const target = document.getElementById('time-widget');
    window.exampleWidget = TimeWidget(data, {
      target,
      x: 'date', y: 'temperature', id: 'station',
      xScale: d3.scaleUtc(),
      xDomain: [date(0), date(11)],
      yDomain: isIntersects ? [-10, 40] : [-5, 35],
      xTicks: months.map(value => [value, d3.utcFormat('%b %y')(value)]),
      xLabel: 'Month', yLabel: 'Temperature (°C)',
      width: 660, height: 470,
      margin: { left: 50, top: 50, bottom: 90, right: 20 },
      showGrid: true, showGroupMedian: false, hasDetails: false,
      showBrushesCoordinates: false, showBrushTooltip: false,
      defaultAlpha: 1, selectedAlpha: 1,
      brushesColorScale: d3.scaleOrdinal()
        .domain([0, 1])
        .range(['#1877b9', isIntersects ? '#d78020' : '#cf4545']),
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
  } catch (error) {
    const message = document.getElementById('example-error');
    message.hidden = false;
    message.textContent = `Unable to load TimeWidget: ${error.message}`;
    console.error(error);
  }
})();
