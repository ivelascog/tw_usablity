(() => {
  const incompatibleDeviceUYrl = 'https://app.prolific.com/submissions/complete?cc=CNCGVYOL';
  const userAgent = navigator.userAgent;
  const isDesktop = !/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) && /Windows|Macintosh|Linux|CrOS/i.test(userAgent);
  const isGoogleChrome = navigator.userAgentData?.brands
    ? navigator.userAgentData.brands.some(({ brand }) => brand === 'Google Chrome')
    : /Chrome\/\d+/i.test(userAgent) && !/Edg\/|OPR\/|Opera|SamsungBrowser/i.test(userAgent);
  if (!isDesktop || !isGoogleChrome) {
    window.location.replace(incompatibleDeviceUYrl);
    return;
  }

  const script = document.currentScript;
  const taskNumber = Number(script.dataset.taskNumber);
  const startedAt = performance.now();
  const params = new URLSearchParams(window.location.search);
  const participant = {
    prolificPid: params.get('PROLIFIC_PID'),
    studyId: params.get('STUDY_ID'),
    sessionId: params.get('SESSION_ID')
  };
  const prompts = [
    'Explore temperature trends across the weather stations.',
    'Select the series with the highest-temperature periods.',
    'Select the series with the lowest-temperature periods.',
    'Explore temperature variation between weather stations.',
    'Find weather stations with pronounced temperature changes.',
    'Compare seasonal patterns across several weather stations.',
    'Select the weather stations you consider most similar.',
    'Carry out a final exploration and confirm your final selection.'
  ];
  const description = document.getElementById('description');
  const finishButton = document.getElementById('finish-task');
  let widget;
  const interactionHistory = [];

  document.title = `Task ${taskNumber} · TimeWidget`;
  document.getElementById('task-title').textContent = `Task ${taskNumber} of ${prompts.length}`;
  document.getElementById('task-prompt').textContent = prompts[taskNumber - 1];
  const referenceGuide = document.createElement('a');
  referenceGuide.className = 'reference-guide-link';
  referenceGuide.href = '/cheat-sheet.html';
  referenceGuide.target = '_blank';
  referenceGuide.rel = 'noopener';
  referenceGuide.textContent = 'Open the reference guide';
  document.getElementById('task-prompt').after(referenceGuide);

  function elapsedMs() {
    return Math.round(performance.now() - startedAt);
  }

  async function getProgress() {
    const response = await fetch('/study-tasks/progress');
    if (!response.ok) throw new Error('Unable to check task progress');
    return response.json();
  }

  async function ensureTaskIsUnlocked() {
    const progress = await getProgress();
    if (progress.nextTaskNumber === taskNumber) return true;
    const target = progress.nextTaskNumber ? `/task-${progress.nextTaskNumber}.html${window.location.search}` : `/${window.location.search}`;
    window.location.replace(target);
    return false;
  }

  async function startInitialTask() {
    if (taskNumber !== 1) return;
    const response = await fetch('/participants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(participant)
    });
    if (!response.ok) throw new Error('Unable to start the participant session');
  }

  function selectionSummary() {
    const value = widget?.value ?? [];
    return {
      selectedIds: Array.isArray(value.selectedIds) ? value.selectedIds : [],
      nonSelectedIds: Array.isArray(value.nonSelectedIds) ? value.nonSelectedIds : [],
      selectedGroup: value.selectedGroup ?? null,
      selectedRecordCount: Array.isArray(value) ? value.length : 0,
      extent: widget?.extent
        ? { x: widget.extent.x.map(value => value instanceof Date ? value.toISOString() : value), y: widget.extent.y }
        : null
    };
  }

  function widgetState() {
    const brushGroups = widget?.brushGroups instanceof Map
      ? [...widget.brushGroups.entries()].map(([groupId, group]) => ({
          groupId,
          name: group.name,
          isActive: group.isActive,
          isEnabled: group.isEnable,
          brushes: [...group.brushes.entries()].map(([timeBoxId, brush]) => ({
            timeBoxId,
            groupId: brush.group,
            coordinates: brush.selectionDomain,
            mode: brush.mode,
            aggregation: brush.aggregation,
            negate: brush.negate,
            isSelected: brush.isSelected
          }))
        }))
      : [];
    const selectedTimeBoxes = brushGroups.flatMap(group =>
      group.brushes
        .filter(timeBox => timeBox.isSelected)
        .map(timeBox => ({
          timeBoxId: timeBox.timeBoxId,
          groupId: timeBox.groupId,
          groupName: group.name,
          coordinates: timeBox.coordinates
        }))
    );
    return { selection: selectionSummary(), brushGroups, selectedTimeBoxes };
  }

  async function post(path, body) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`Unable to save the task (${response.status})`);
    return true;
  }

  function recordInteraction(interactionType, payload) {
    interactionHistory.push({ interactionType, elapsedMs: elapsedMs(), payload: payload ?? null, widgetState: widgetState() });
  }

  async function showWeather() {
    const data = (await d3.csv('/data/weather.csv', d3.autoType))
      .filter(row => row.DATE instanceof Date && Number.isFinite(row.TG));
    description.textContent = `${data.length.toLocaleString('en-US')} observations loaded. Your interactions are being recorded.`;

    widget = TimeWidget(data, {
      target: document.getElementById('time-widget'),
      x: 'DATE', y: 'TG', id: 'STAID',
      xLabel: 'Date', yLabel: 'Mean temperature (°C)',
      width: 620, height: 430, showGrid: true, showGroupMedian: false, hasDetails: false
    });
    trackTimeWidgetInteractions(document.getElementById('time-widget'), {
      getWidget: () => widget,
      recordInteraction,
      getWidgetState: widgetState
    });
    recordInteraction('task_started', { taskNumber });
  }

  bindTaskCompletion({
    finishButton,
    getWidget: () => widget,
    selectionSummary,
    recordInteraction,
    interactionHistory,
    taskNumber,
    isLastTask: taskNumber === prompts.length,
    elapsedMs,
    post,
    setDescription: text => { description.textContent = text; }
  });

  startInitialTask().then(ensureTaskIsUnlocked).then(isUnlocked => {
    if (isUnlocked) return showWeather();
    return undefined;
  }).catch(error => {
    console.error(error);
    description.textContent = error.message;
    finishButton.disabled = true;
  });
})();
