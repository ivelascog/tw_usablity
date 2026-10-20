(() => {
  const incompatibleDeviceUYrl = 'https://app.prolific.com/submissions/complete?cc=C1LT1PIY';
  const userAgent = navigator.userAgent;
  const isDesktop = !/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) && /Windows|Macintosh|Linux|CrOS/i.test(userAgent);
  const isGoogleChrome = navigator.userAgentData?.brands
    ? navigator.userAgentData.brands.some(({ brand }) => brand === 'Google Chrome')
    : /Chrome\/\d+/i.test(userAgent) && !/Edg\/|OPR\/|Opera|SamsungBrowser/i.test(userAgent);
  if (window.studyDebugMode !== true && (!isDesktop || !isGoogleChrome)) {
    window.location.replace(incompatibleDeviceUYrl);
    return;
  }

  const script = document.currentScript;
  const taskNumber = Number(script.dataset.taskNumber);
  let startedAt = null;
  let stoppedElapsedMs = null;
  let submittedAnswers = null;
  let submittedState = null;
  let answerSaved = false;
  let renderWeather;
  const params = new URLSearchParams(window.location.search);
  const participant = {
    prolificPid: params.get('PROLIFIC_PID'),
    studyId: params.get('STUDY_ID'),
    sessionId: params.get('SESSION_ID')
  };
  const totalTasks = 9;
  const description = document.getElementById('description');
  const finishButton = document.getElementById('finish-task');
  const startButton = document.getElementById('start-task');
  const workspace = document.getElementById('task-workspace');
  let widget;
  let debugMode = false;
  const interactionHistory = [];
  const responseForm = document.getElementById('task-response-form');
  const answerInputs = [...responseForm.querySelectorAll('[name="answer"]')];
  const submitAnswerButton = document.getElementById('submit-answer');
  const feedback = document.getElementById('task-feedback');
  answerInputs.forEach(input => input.addEventListener('input', () => input.setCustomValidity('')));

  function taskResponse() {
    const values = new FormData(responseForm);
    const answers = [];
    for (const input of answerInputs) {
      const rawAnswer = input.value.trim();
      const isChoice = input.tagName === 'SELECT';
      const answer = isChoice ? rawAnswer : Number(rawAnswer);
      if (!rawAnswer || (!isChoice && (!Number.isInteger(answer) || answer < 0 || answer > 4294967295))) {
        input.setCustomValidity('Please enter a whole number between 0 and 4,294,967,295.');
        input.reportValidity();
        return null;
      }
      answers.push(answer);
    }
    return {
      answer: taskNumber === 9 ? null : answers[0],
      answers: submittedAnswers ?? answers,
      comments: String(values.get('comments') ?? '').trim(),
      difficulty: Number(values.get('difficulty')),
      confidence: Number(values.get('confidence'))
    };
  }

  const referenceGuide = document.querySelector('[data-reference-guide]');

  function elapsedMs() {
    return stoppedElapsedMs ?? (startedAt === null ? 0 : Math.round(performance.now() - startedAt));
  }

  async function getProgress() {
    const response = await fetch('/study-tasks/progress');
    if (!response.ok) throw new Error('Unable to check task progress');
    return response.json();
  }

  async function getStudyConfig() {
    const response = await fetch('/study-config', { cache: 'no-store' });
    if (!response.ok) throw new Error('Unable to load the study configuration');
    return response.json();
  }

  async function ensureTaskIsUnlocked() {
    const progress = await getProgress();
    if (progress.nextTaskNumber === taskNumber && progress.nextPage === `/tasks/task-${taskNumber}.html`) return true;
    const target = `${progress.nextPage}${window.location.search}`;
    window.location.replace(target);
    return false;
  }

  async function startParticipantSession() {
    const response = await fetch('/participants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(participant)
    });
    if (!response.ok) throw new Error('Unable to start the participant session');
  }

  async function ensureDebugParticipantSession() {
    const progressResponse = await fetch('/study-tasks/progress');
    if (progressResponse.ok) return;
    if (progressResponse.status !== 401) throw new Error('Unable to check the debug session');
    await startParticipantSession();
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
    if ((startedAt === null && !answerSaved) || (stoppedElapsedMs !== null && interactionType !== 'task_answer_submitted' && interactionType !== 'task_completed')) return;
    interactionHistory.push({
      interactionType,
      elapsedMs: elapsedMs(),
      payload: payload ?? null,
      widgetState: widgetState()
    });
  }

  async function showWeather() {
    const visibleStart = new Date(Date.UTC(2023, 0, 1));
    const visibleEnd = new Date(Date.UTC(2026, 0, 1));
    const datasetUrl = taskNumber === 9
      ? '/data/weather-with-station-groups.csv'
      : '/data/weather.csv';
    const availableData = (await d3.csv(datasetUrl, d3.autoType))
      .filter(row => row.DATE instanceof Date && Number.isFinite(row.TG) &&
        row.DATE >= visibleStart && row.DATE < visibleEnd);
    if (availableData.length === 0) {
      throw new Error('No weather data is available for the selected date range.');
    }
    const lastVisibleDate = d3.max(availableData, row => row.DATE);
    const expectedMonths = d3.utcMonth.count(visibleStart, lastVisibleDate) + 1;
    // Only draw complete monthly series: joining points across missing months
    // otherwise creates long, misleading straight lines.
    const completeStations = new Set(
      d3.groups(availableData, row => row.STAID)
        .filter(([, rows]) => new Set(rows.map(row =>
          d3.utcMonth.count(visibleStart, row.DATE))).size === expectedMonths)
        .map(([stationId]) => stationId)
    );
    const data = availableData.filter(row => completeStations.has(row.STAID));
    if (data.length === 0) {
      throw new Error('No weather stations have complete data for the selected date range.');
    }
    if (taskNumber === 9) {
      if (data.some(row => !row.StationGroup)) {
        throw new Error('Some weather stations do not have a predefined group.');
      }
    }
    const tickEnd = d3.utcMonth.offset(d3.utcMonth.floor(lastVisibleDate), 1);
    const xTicks = d3.utcMonth.range(visibleStart, tickEnd)
      .map(date => [date, d3.utcFormat('%b %y')(date)]);
    description.textContent = '';

    renderWeather = () => {
      const stationGroupColorScale = () => d3.scaleOrdinal()
        .domain(['Coastal Stations', 'Interior Stations'])
        .range(['#1877b9', '#c77919']);
      const predefinedGroupOptions = taskNumber === 9
        ? { color: 'StationGroup', showDataCategories: true, colorScale: stationGroupColorScale() }
        : {};
      const measurementGroupOptions = taskNumber === 9
        ? predefinedGroupOptions
        : {
            color: row => Number(row.STAID) % 2 === 0 ? 'Coastal Stations' : 'Interior Stations',
            showDataCategories: true,
            colorScale: stationGroupColorScale()
          };
      const widgetTarget = document.getElementById('time-widget');
      const createWidget = (height, groupOptions) => TimeWidget(data, {
        target: widgetTarget,
        x: 'DATE', y: 'TG', id: 'STAID',
        xLabel: 'Date', yLabel: 'Mean temperature (°C)',
        xDomain: [visibleStart, lastVisibleDate],
        xTicks,
        snapX: { months: 1 }, snapY: 5,
        width: 620, height,
        margin: { left: 50, top: 50, bottom: 90, right: 50 },
        showGrid: true, showGroupMedian: false, hasDetails: false,
        autoUpdate: true,
        ...groupOptions
      });
      const measurementWidget = createWidget(470, measurementGroupOptions);
      const controlsHeight = Math.max(470, Math.ceil(measurementWidget.querySelector('#control')?.getBoundingClientRect().height || 470));
      widgetTarget.replaceChildren();
      widget = createWidget(controlsHeight, predefinedGroupOptions);
      trackTimeWidgetInteractions(widgetTarget, {
        getWidget: () => widget,
        recordInteraction
      });
    };
  }

  function showFeedback() {
    answerSaved = true;
    submitAnswerButton.hidden = true;
    feedback.hidden = false;
    feedback.querySelectorAll('input, textarea').forEach(input => { input.disabled = false; });
    const responseIntro = responseForm.querySelector('.response-intro');
    responseIntro.textContent = 'Your answer and completion time have been saved. Please complete the questions below.';
    responseIntro.hidden = false;
    description.textContent = '';
    feedback.querySelector('input').focus();
  }

  function freezeTask() {
    const widgetTarget = document.getElementById('time-widget');
    widgetTarget.inert = true;
    widgetTarget.setAttribute('aria-disabled', 'true');
    answerInputs.forEach(input => {
      // The submitted answer is frozen separately for the final questionnaire.
      if (input.tagName === 'SELECT') input.disabled = true;
      else input.readOnly = true;
    });
  }

  responseForm.addEventListener('submit', async event => {
    if (answerSaved) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (startedAt === null || submitAnswerButton.disabled || !responseForm.reportValidity()) return;
    const response = taskResponse();
    if (!response) return;
    if (stoppedElapsedMs === null) {
      stoppedElapsedMs = elapsedMs();
      submittedAnswers = response.answers;
      submittedState = widgetState();
      freezeTask();
      recordInteraction('task_answer_submitted', { taskNumber, answers: submittedAnswers });
    }
    submitAnswerButton.disabled = true;
    try {
      await post(`/study-tasks/${taskNumber}/answer`, {
        completionSeconds: Math.round(stoppedElapsedMs / 1000),
        answers: submittedAnswers,
        finalResult: submittedState
      });
      showFeedback();
    } catch (error) {
      console.error(error);
      description.textContent = 'Unable to save your answer. Please retry; your task time has already stopped.';
      submitAnswerButton.textContent = 'Retry saving answer';
      submitAnswerButton.disabled = false;
    }
  });

  startButton.addEventListener('click', () => {
    if (startedAt !== null || !renderWeather) return;
    startButton.hidden = true;
    workspace.hidden = false;
    referenceGuide.open = true;
    startedAt = performance.now();
    try {
      renderWeather();
      recordInteraction('task_started', { taskNumber });
    } catch (error) {
      console.error(error);
      startedAt = null;
      workspace.hidden = true;
      startButton.hidden = false;
      description.textContent = error.message;
    }
  });

  bindTaskCompletion({
    responseForm,
    finishButton,
    getWidget: () => widget,
    getTaskResponse: taskResponse,
    getFinalState: () => submittedState,
    recordInteraction,
    interactionHistory,
    taskNumber,
    isLastTask: taskNumber === totalTasks,
    elapsedMs,
    post,
    setDescription: text => { description.textContent = text; }
  });

  async function initializeTask() {
    const config = await getStudyConfig();
    debugMode = config.debugMode === true;
    if (debugMode) {
      await ensureDebugParticipantSession();
    } else {
      if (taskNumber === 1) await startParticipantSession();
      if (!await ensureTaskIsUnlocked()) return;
    }
    await showWeather();
    const savedResponse = await fetch(`/study-tasks/${taskNumber}/answer`);
    if (!savedResponse.ok) throw new Error('Unable to check the saved task response.');
    const { answer: saved } = await savedResponse.json();
    if (saved) {
      startButton.hidden = true;
      workspace.hidden = false;
      referenceGuide.open = true;
      stoppedElapsedMs = saved.completionSeconds * 1000;
      submittedAnswers = saved.answers;
      submittedState = saved.finalResult;
      answerInputs.forEach((input, index) => { input.value = submittedAnswers[index]; });
      renderWeather();
      freezeTask();
      showFeedback();
    } else {
      description.textContent = '';
      startButton.disabled = false;
    }
  }

  initializeTask().catch(error => {
    console.error(error);
    description.textContent = error.message;
    finishButton.disabled = true;
  });
})();
