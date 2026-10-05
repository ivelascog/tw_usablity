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
  const tasks = [
    {
      title: 'Basic TimeBox Interaction',
      prompt: 'During the winter months in the Northern Hemisphere, many meteorological stations experience low temperatures. Determine how many weather stations recorded temperatures between -5°C and 0°C at some point between January and March 2023 (March included).'
    },
    {
      title: 'Contains semantics',
      prompt: 'Some locations exhibit relatively stable temperatures throughout the year. Determine how many weather stations remained between 10°C and 25°C at all times during the entire period from January 2023 to December 2023 (December included).'
    },
    {
      title: 'Intersects semantics',
      prompt: 'Seasonal transitions often cause temperatures to temporarily pass through specific ranges. Identify all weather stations whose temperature entered the range between 10°C and 20°C at least once anytime between January 2023 and December 2023 (December included).'
    },
    {
      title: 'Combining Multiple TimeBoxes',
      prompt: 'Some locations exhibit strong seasonal contrasts. Identify the weather stations that simultaneously satisfy the following two conditions: their temperature remained below 5°C at all times during the period between January and March 2023 (March included), and their temperature reached values between 20°C and 40°C anytime between July and August 2023 (August included). How many stations satisfy both conditions at the same time?'
    },
    {
      title: 'Alternative Query Conditions',
      prompt: 'Some stations may satisfy one of several different temperature patterns. Identify the weather stations that satisfy at least one of the following conditions: they recorded temperatures below 0°C anytime between January and March 2023 (March included), or they reached temperatures between 30°C and 40°C anytime between June and September 2023 (September included). How many weather stations satisfy at least one of these conditions?'
    },
    {
      title: 'Creating and Comparing TimeGroups',
      prompt: 'Create two groups of weather stations. Group A: stations that satisfy at least one of the following conditions: recorded temperatures below 0°C anytime during January, February, and March 2023 (March included), or reached temperatures above 30°C anytime during June, July, and August 2023 (August included). Group B: stations that reached temperatures between 15°C and 25°C anytime during April and May 2023 (May included). After creating both groups, determine which group contains more weather stations. How many weather stations does Group A contain? How many weather stations does Group B contain?'
    },
    {
      title: 'Pattern Reuse Across Years',
      prompt: 'A climate pattern has been identified for the year 2023. Create a pattern describing weather stations that reached mild spring temperatures, between 10°C and 20°C anytime during March, April, and May, and hot summer temperatures, between 30°C and 40°C anytime during June, July, and August. Once the pattern has been created for 2023, do not modify or recreate the existing selection boxes. Select both TimeBoxes (see reference guide) and reuse the same pattern to examine the data for 2024. How many weather stations matched the pattern in 2023? How many weather stations matched the same pattern in 2024?'
    },
    {
      title: 'Invert',
      prompt: 'How many weather stations reached temperatures under 20°C anytime during January, February, and March 2023 (March included) and reached temperatures over 20°C anytime during June, July, and August 2023 (August included)? Now, using the Invert functionality (I key on the keyboard), quickly determine how many weather stations reached temperatures over 20°C anytime during January, February, and March 2023 (March included) and reached temperatures under 20°C anytime during June, July, and August 2023 (August included).'
    },
    {
      title: 'Predefined Groups',
      prompt: 'The dataset contains two predefined groups: Coastal Stations and Interior Stations. Part A: display both predefined groups and visually determine which group contains more weather stations. Answer Coastal Stations or Interior Stations. Part B: apply the query for stations that reached temperatures between 10°C and 15°C anytime during July and August 2023 (August included). Visually determine whether there are more coastal stations or interior stations among the selected stations.'
    }
  ];
  const description = document.getElementById('description');
  const finishButton = document.getElementById('finish-task');
  let widget;
  let debugMode = false;
  const interactionHistory = [];
  const answerLabels = {
    6: ['Number of weather stations in Group A', 'Number of weather stations in Group B'],
    7: ['Number of weather stations matching the pattern in 2023', 'Number of weather stations matching the pattern in 2024'],
    8: ['Number of weather stations before using Invert', 'Number of weather stations after using Invert'],
    9: ['Part A: group with more weather stations', 'Part B: group with more selected weather stations']
  }[taskNumber] ?? ['Your answer'];

  function createTaskResponseForm() {
    const form = document.createElement('form');
    form.id = 'task-response-form';
    form.innerHTML = `
      <h2>Your task response</h2>
      <p class="response-intro">Please complete every field before finishing the task.</p>
      ${answerLabels.map((label, index) => `
        <label class="answer-field" for="task-answer-${index}">
          <span>${label}</span>
          ${taskNumber === 9
            ? `<select id="task-answer-${index}" name="answer" required>
                <option value="">Select a group</option>
                <option>Coastal Stations</option><option>Interior Stations</option>
                <option>Both groups have the same number of stations</option>
              </select>`
            : `<input id="task-answer-${index}" name="answer" type="number" min="0" max="4294967295" step="1" inputmode="numeric" required>`}
        </label>`).join('')}
      <fieldset>
        <legend>Task difficulty</legend>
        <p class="scale-help">1 = very easy, 5 = very difficult</p>
        <div class="rating-options">
          ${[1, 2, 3, 4, 5].map(value => `
            <label><input type="radio" name="difficulty" value="${value}" required> <span>${value}</span></label>
          `).join('')}
        </div>
      </fieldset>
      <fieldset>
        <legend>Do you think your answer is correct?</legend>
        <div class="choice-options">
          <label><input type="radio" name="believesCorrect" value="true" required> <span>Yes</span></label>
          <label><input type="radio" name="believesCorrect" value="false" required> <span>No</span></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>How confident are you in your answer?</legend>
        <div class="confidence-options">
          <label><input type="radio" name="confidence" value="1" required> <span><strong>1</strong> Not confident at all</span></label>
          <label><input type="radio" name="confidence" value="2" required> <span><strong>2</strong> Slightly confident</span></label>
          <label><input type="radio" name="confidence" value="3" required> <span><strong>3</strong> Moderately confident</span></label>
          <label><input type="radio" name="confidence" value="4" required> <span><strong>4</strong> Confident</span></label>
          <label><input type="radio" name="confidence" value="5" required> <span><strong>5</strong> Completely confident</span></label>
        </div>
      </fieldset>
      <label class="answer-field" for="task-comments">
        <span>Comments (optional)</span>
        <textarea id="task-comments" name="comments" maxlength="5000"></textarea>
      </label>`;
    finishButton.type = 'submit';
    form.append(finishButton);
    document.getElementById('time-widget').after(form);
    return form;
  }

  const responseForm = createTaskResponseForm();
  const answerInputs = [...responseForm.querySelectorAll('[name="answer"]')];
  answerInputs.forEach(input => input.addEventListener('input', () => input.setCustomValidity('')));

  function taskResponse() {
    const values = new FormData(responseForm);
    const answers = [];
    for (const input of answerInputs) {
      const rawAnswer = input.value.trim();
      const answer = taskNumber === 9 ? rawAnswer : Number(rawAnswer);
      if (!rawAnswer || (taskNumber !== 9 && (!Number.isInteger(answer) || answer < 0 || answer > 4294967295))) {
        input.setCustomValidity('Please enter a whole number between 0 and 4,294,967,295.');
        input.reportValidity();
        return null;
      }
      answers.push(answer);
    }
    return {
      answer: taskNumber === 9 ? null : answers[0],
      answers,
      comments: String(values.get('comments') ?? '').trim(),
      difficulty: Number(values.get('difficulty')),
      believesCorrect: values.get('believesCorrect') === 'true',
      confidence: Number(values.get('confidence'))
    };
  }

  const task = tasks[taskNumber - 1];
  document.title = `Task ${taskNumber} · ${task.title} · TimeWidget`;
  document.getElementById('task-title').textContent = `Task ${taskNumber} of ${tasks.length} · ${task.title}`;
  const taskPrompt = document.getElementById('task-prompt');
  const keyValues = /-?\d+(?:\.\d+)?°C|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)(?: \d{4})?\b|\b\d{4}\b/g;
  let promptOffset = 0;
  for (const match of task.prompt.matchAll(keyValues)) {
    taskPrompt.append(document.createTextNode(task.prompt.slice(promptOffset, match.index)));
    const value = document.createElement('strong');
    value.textContent = match[0];
    taskPrompt.append(value);
    promptOffset = match.index + match[0].length;
  }
  taskPrompt.append(document.createTextNode(task.prompt.slice(promptOffset)));
  const referenceGuide = document.createElement('details');
  referenceGuide.className = 'reference-guide';
  referenceGuide.innerHTML = `
    <summary>Reference guide</summary>
    <div class="reference-guide-content" aria-live="polite">Open the guide to load its contents.</div>`;
  document.getElementById('task-prompt').after(referenceGuide);

  let referenceGuideLoaded = false;
  referenceGuide.addEventListener('toggle', async () => {
    document.body.classList.toggle('reference-guide-open', referenceGuide.open);
    if (!referenceGuide.open || referenceGuideLoaded) return;
    const content = referenceGuide.querySelector('.reference-guide-content');
    content.textContent = 'Loading reference guide…';
    try {
      const response = await fetch('/cheat-sheet.html');
      if (!response.ok) throw new Error('Unable to load the reference guide.');
      const documentFragment = new DOMParser().parseFromString(await response.text(), 'text/html');
      const guide = documentFragment.querySelector('.cheat-sheet');
      if (!guide) throw new Error('Unable to load the reference guide.');
      guide.querySelector('h1')?.remove();
      content.replaceChildren(...guide.childNodes);
      referenceGuideLoaded = true;
    } catch (error) {
      content.textContent = error.message;
    }
  });

  function elapsedMs() {
    return Math.round(performance.now() - startedAt);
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

  function showDebugNavigation() {
    const navigation = document.createElement('nav');
    navigation.className = 'debug-task-navigation';
    navigation.setAttribute('aria-label', 'Debug task navigation');

    const label = document.createElement('strong');
    label.textContent = 'Debug mode';
    const links = document.createElement('div');
    links.className = 'debug-task-links';
    links.append(...tasks.map((_task, index) => {
      const number = index + 1;
      const link = document.createElement('a');
      link.href = `/task-${number}.html${window.location.search}`;
      link.textContent = `Task ${number}`;
      if (number === taskNumber) link.setAttribute('aria-current', 'page');
      return link;
    }));
    const questionnaireLink = document.createElement('a');
    questionnaireLink.href = `/final-questionnaire.html${window.location.search}`;
    questionnaireLink.textContent = 'Final questionnaire';
    links.append(questionnaireLink);

    navigation.append(label, links);
    document.getElementById('task-title').after(navigation);
  }

  async function ensureTaskIsUnlocked() {
    const progress = await getProgress();
    if (progress.nextTaskNumber === taskNumber) return true;
    const target = progress.nextTaskNumber ? `/task-${progress.nextTaskNumber}.html${window.location.search}` : `/final-questionnaire.html${window.location.search}`;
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
    const data = (await d3.csv(datasetUrl, d3.autoType))
      .filter(row => row.DATE instanceof Date && Number.isFinite(row.TG) &&
        row.DATE >= visibleStart && row.DATE < visibleEnd);
    if (data.length === 0) {
      throw new Error('No weather data is available for the selected date range.');
    }
    if (taskNumber === 9) {
      if (data.some(row => !row.StationGroup)) {
        throw new Error('Some weather stations do not have a predefined group.');
      }
    }
    const lastVisibleDate = d3.max(data, row => row.DATE);
    const tickEnd = d3.utcMonth.offset(d3.utcMonth.floor(lastVisibleDate), 1);
    const xTicks = d3.utcMonth.range(visibleStart, tickEnd)
      .map(date => [date, d3.utcFormat('%b %y')(date)]);
    description.textContent = '';

    const stationGroupColorScale = () => d3.scaleOrdinal()
      .domain(['Coastal Stations', 'Interior Stations'])
      .range(['#1877b9', '#c77919']);
    const predefinedGroupOptions = taskNumber === 9
      ? { color: 'StationGroup', showDataGroups: true, colorScale: stationGroupColorScale() }
      : {};
    const measurementGroupOptions = taskNumber === 9
      ? predefinedGroupOptions
      : {
          color: row => Number(row.STAID) % 2 === 0 ? 'Coastal Stations' : 'Interior Stations',
          showDataGroups: true,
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
      margin: { left: 50, top: 30, bottom: 90, right: 50 },
      showGrid: true, showGroupMedian: false, hasDetails: false,
      autoUpdate: true,
      ...groupOptions
    });
    const measurementWidget = createWidget(470, measurementGroupOptions);
    const controlsHeight = Math.ceil(measurementWidget.querySelector('#control')?.getBoundingClientRect().height || 470);
    widgetTarget.replaceChildren();
    widget = createWidget(controlsHeight, predefinedGroupOptions);
    trackTimeWidgetInteractions(widgetTarget, {
      getWidget: () => widget,
      recordInteraction
    });
    recordInteraction('task_started', { taskNumber });
  }

  bindTaskCompletion({
    responseForm,
    finishButton,
    getWidget: () => widget,
    getTaskResponse: taskResponse,
    getFinalState: widgetState,
    recordInteraction,
    interactionHistory,
    taskNumber,
    isLastTask: taskNumber === tasks.length,
    elapsedMs,
    post,
    setDescription: text => { description.textContent = text; }
  });

  async function initializeTask() {
    const config = await getStudyConfig();
    debugMode = config.debugMode === true;
    if (debugMode) {
      showDebugNavigation();
      await ensureDebugParticipantSession();
      return showWeather();
    }
    if (taskNumber === 1) await startParticipantSession();
    if (await ensureTaskIsUnlocked()) return showWeather();
    return undefined;
  }

  initializeTask().catch(error => {
    console.error(error);
    description.textContent = error.message;
    finishButton.disabled = true;
  });
})();
