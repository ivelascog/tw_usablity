(() => {
  const example = Number(document.body.dataset.comprehensionFigure);
  const date = month => new Date(Date.UTC(2023, month, 1));
  const months = Array.from({ length: 12 }, (_, month) => date(month));
  const station = (id, temperatures) => temperatures.map((temperature, month) => ({
    station: id, date: months[month], temperature
  }));
  const box = (start, end, minimum, maximum) => ({
    mode: 'intersect', aggregation: 'and',
    selectionDomain: [[date(start), maximum], [date(end), minimum]]
  });
  // In May: one line crosses the box, one stays inside throughout, one misses it.
  const data = example === 1 ? [
    station('Crosses the box', [3, 4, 5, 7, 8, 25, 28, 27, 22, 17, 12, 8]),
    station('Stays inside the box', [7, 8, 10, 12, 16, 18, 26, 25, 20, 15, 10, 7]),
    station('Does not touch the box', [24, 25, 26, 27, 28, 30, 32, 31, 29, 27, 25, 24])
  ].flat() : Array.from({ length: 30 }, (_, index) => {
    // Seven stations meet both boxes; the other 23 meet neither.
    const base = index < 7 ? 12 + index * 0.4 : 2 + (index - 7) * 0.25;
    return station(`Station ${index + 1}`, months.map((_, month) =>
      base + Math.sin(month * 0.8) * 0.6 + (index < 7 && month >= 6 && month <= 8 ? 15 : 0)));
  }).flat();
  try {
    const target = document.getElementById('time-widget');
    window.comprehensionWidget = TimeWidget(data, {
      target, x: 'date', y: 'temperature', id: 'station',
      xScale: d3.scaleUtc(), xDomain: [date(0), date(11)], yDomain: [0, 35],
      xTicks: months.map(value => [value, d3.utcFormat('%b %y')(value)]),
      xLabel: 'Month', yLabel: 'Temperature (°C)',
      width: 660, height: 470,
      margin: { left: 50, top: 50, bottom: 90, right: 20 },
      showGrid: true, showGroupMedian: false, hasDetails: false,
      showBrushesCoordinates: false, showBrushTooltip: false,
      defaultAlpha: 1, selectedAlpha: 1,
      noSelectedAlpha: 0.8, noSelectedColor: '#64748b',
      brushesColorScale: d3.scaleOrdinal().domain([0]).range(['#1877b9']),
      filters: [{
        name: 'Group 1', isEnable: true, isActive: true,
        brushes: example === 1 ? [box(4, 5, 13, 20)] : [box(4, 5, 10, 16), box(6, 7, 25, 31)]
      }]
    });
    target.inert = true;
    document.body.dataset.ready = 'true';
  } catch (error) {
    const message = document.getElementById('example-error');
    message.hidden = false;
    message.textContent = 'Unable to load the figure. Please reload this page before answering.';
    console.error(error);
  }
})();
