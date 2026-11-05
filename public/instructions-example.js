(() => {
  const target = document.getElementById('time-widget');
  const date = month => new Date(Date.UTC(2023, month, 1));
  const months = Array.from({ length: 5 }, (_, month) => date(month));
  const station = (id, temperatures) => temperatures.map((temperature, month) => ({
    station: id, date: months[month], temperature
  }));

  try {
    TimeWidget([
      ...station('Station 1', [5, 8, 14, 17, 22]),
      ...station('Station 2', [-4, -3, 3, 9, 11]),
      ...station('Station 3', [24, 26, 28, 25, 29])
    ], {
      target, x: 'date', y: 'temperature', id: 'station',
      xScale: d3.scaleUtc(), xDomain: [date(0), date(4)], yDomain: [-5, 35],
      xTicks: months.map(value => [value, d3.utcFormat('%b %y')(value)]),
      xLabel: 'Month', yLabel: 'Temperature (°C)',
      width: 660, height: 380,
      margin: { left: 55, top: 40, bottom: 60, right: 20 },
      showGrid: true, showGroupMedian: false, hasDetails: false,
      showBrushesCoordinates: false, showBrushTooltip: false,
      defaultAlpha: 1, selectedAlpha: 1, noSelectedAlpha: 0.8,
      noSelectedColor: '#64748b',
      brushesColorScale: d3.scaleOrdinal().domain([0]).range(['#1877b9']),
      filters: [{
        name: 'Group 1', isEnable: true, isActive: true,
        brushes: [{
          mode: 'intersect', aggregation: 'and',
          selectionDomain: [[date(1), 20], [date(3), 0]]
        }]
      }]
    });
    target.inert = true;
  } catch (error) {
    const message = document.getElementById('example-error');
    message.hidden = false;
    message.textContent = 'Unable to load the TimeWidget example. Please reload this page.';
    console.error(error);
  }
})();
