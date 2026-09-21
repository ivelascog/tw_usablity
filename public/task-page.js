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
      prompt: 'During the summer months, many meteorological stations experience high temperatures. Determine how many weather stations recorded temperatures between 30°C and 40°C at some point between June and September 2021.'
    },
    {
      title: 'Contains semantics',
      prompt: 'Some locations exhibit relatively stable temperatures throughout the year. Determine how many weather stations remained between 10°C and 20°C during the entire period from January 2020 to December 2020.'
    },
    {
      title: 'Intersects semantics',
      prompt: 'Seasonal transitions often cause temperatures to temporarily pass through specific ranges. Identify all weather stations whose temperature entered the range between 10°C and 20°C at least once between January 2020 and December 2020.'
    },
    {
      title: 'Combining Multiple TimeBoxes',
      prompt: 'Some locations exhibit strong seasonal contrasts. Identify the weather stations that simultaneously satisfy both conditions: their temperature remained below 5°C during at least part of the period between January and February 2021, and their temperature reached values between 30°C and 40°C between July and August 2021. How many stations satisfy both conditions?'
    },
    {
      title: 'Alternative Query Conditions',
      prompt: 'Some stations may satisfy one of several different temperature patterns. Identify the weather stations that satisfy at least one condition: they reached temperatures between 30°C and 40°C between June and September 2021, or they recorded temperatures below 0°C between January and February 2021. How many weather stations satisfy at least one of these conditions?'
    },
    {
      title: 'Creating and Comparing TimeGroups',
      prompt: 'Create two groups of weather stations. Group A: stations that recorded temperatures below 0°C during January and February 2021 and reached temperatures above 30°C during July and August 2021. Group B: stations that reached temperatures between 15°C and 25°C during April and May 2021. After creating both groups, determine which group contains more weather stations.'
    },
    {
      title: 'Predefined Groups',
      prompt: 'The dataset contains two predefined groups: Coastal Stations and Interior Stations. Part A: display both predefined groups and determine which group contains more weather stations. Part B: apply the query defined for Group A in Task 6 and determine which predefined group contains more selected weather stations.'
    },
    {
      title: 'Leader-and-Laggards',
      prompt: 'Create a pattern describing weather stations that experience mild temperatures during spring and high temperatures during summer. Reuse this pattern using the Leader-and-Laggards functionality. Based on the results, indicate which stations exhibit the pattern earlier than others and which stations exhibit it later than others.'
    }
  ];
  const description = document.getElementById('description');
  const finishButton = document.getElementById('finish-task');
  let widget;
  let debugMode = false;
  const interactionHistory = [];

  function createTaskResponseForm() {
    const form = document.createElement('form');
    form.id = 'task-response-form';
    form.innerHTML = `
      <h2>Your task response</h2>
      <p class="response-intro">Please complete every field before finishing the task.</p>
      <label class="answer-field" for="task-answer">
        <span>Your answer</span>
        <textarea id="task-answer" name="answer" rows="3" maxlength="5000" required></textarea>
      </label>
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
      </fieldset>`;
    finishButton.type = 'submit';
    form.append(finishButton);
    document.getElementById('time-widget').after(form);
    return form;
  }

  const responseForm = createTaskResponseForm();
  const answerInput = responseForm.elements.answer;
  answerInput.addEventListener('input', () => answerInput.setCustomValidity(''));

  const selectedStationsPanel = document.createElement('section');
  selectedStationsPanel.id = 'selected-stations';
  selectedStationsPanel.setAttribute('aria-labelledby', 'selected-stations-title');
  selectedStationsPanel.innerHTML = `
    <div class="selected-stations-heading">
      <h2 id="selected-stations-title">Selected stations by TimeGroup</h2>
      <span class="selected-stations-total">0 stations</span>
    </div>
    <p class="selected-stations-empty">Create a TimeBox to see the selected stations.</p>
    <div class="selected-stations-groups"></div>`;
  document.getElementById('time-widget').after(selectedStationsPanel);

  function stationLabel(stationId, records) {
    const stationName = records?.find(record => String(record.StationName ?? '').trim())?.StationName?.trim();
    return stationName ? `${stationName} (${stationId})` : String(stationId);
  }

  function updateSelectedStations() {
    const value = widget?.value;
    const groups = value?.legacyValue instanceof Map ? [...value.legacyValue.entries()] : [];
    const groupsContainer = selectedStationsPanel.querySelector('.selected-stations-groups');
    const emptyMessage = selectedStationsPanel.querySelector('.selected-stations-empty');
    const totalElement = selectedStationsPanel.querySelector('.selected-stations-total');
    const uniqueStationIds = new Set(groups.flatMap(([, stations]) => [...stations.keys()].map(String)));
    const total = uniqueStationIds.size;

    totalElement.textContent = `${total.toLocaleString('en-US')} unique ${total === 1 ? 'station' : 'stations'}`;
    emptyMessage.hidden = groups.length > 0;
    groupsContainer.replaceChildren(...groups.map(([groupName, stations]) => {
      const group = document.createElement('article');
      group.className = 'selected-stations-group';
      const groupColor = typeof value.getColor === 'function' ? value.getColor(groupName) : '#6b7280';
      group.style.setProperty('--time-group-color', groupColor);

      const heading = document.createElement('h3');
      const colorMarker = document.createElement('span');
      colorMarker.className = 'time-group-color';
      colorMarker.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.textContent = groupName;
      const count = document.createElement('span');
      count.className = 'selected-stations-count';
      count.textContent = `${stations.size}`;
      heading.append(colorMarker, name, count);

      const stationList = document.createElement('ul');
      stationList.className = 'selected-stations-list';
      if (stations.size === 0) {
        const item = document.createElement('li');
        item.className = 'selected-stations-none';
        item.textContent = 'No selected stations';
        stationList.append(item);
      } else {
        const sortedStations = [...stations.entries()]
          .map(([stationId, records]) => ({ stationId, label: stationLabel(stationId, records) }))
          .sort((left, right) => left.label.localeCompare(right.label, 'en', { numeric: true }));
        stationList.append(...sortedStations.map(({ label }) => {
          const item = document.createElement('li');
          item.textContent = label;
          return item;
        }));
      }

      group.append(heading, stationList);
      return group;
    }));
  }

  function taskResponse() {
    const values = new FormData(responseForm);
    const answer = String(values.get('answer') ?? '').trim();
    if (!answer) {
      answerInput.setCustomValidity('Please enter your answer.');
      answerInput.reportValidity();
      return null;
    }
    return {
      answer,
      difficulty: Number(values.get('difficulty')),
      believesCorrect: values.get('believesCorrect') === 'true',
      confidence: Number(values.get('confidence'))
    };
  }

  const task = tasks[taskNumber - 1];
  document.title = `Task ${taskNumber} · ${task.title} · TimeWidget`;
  document.getElementById('task-title').textContent = `Task ${taskNumber} of ${tasks.length} · ${task.title}`;
  document.getElementById('task-prompt').textContent = task.prompt;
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

    navigation.append(label, links);
    document.getElementById('task-title').after(navigation);
  }

  async function ensureTaskIsUnlocked() {
    const progress = await getProgress();
    if (progress.nextTaskNumber === taskNumber) return true;
    const target = progress.nextTaskNumber ? `/task-${progress.nextTaskNumber}.html${window.location.search}` : `/${window.location.search}`;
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
    interactionHistory.push({ interactionType, elapsedMs: elapsedMs(), payload: payload ?? null, widgetState: widgetState() });
  }

  async function showWeather() {
    const visibleStart = new Date(Date.UTC(2023, 0, 1));
    const visibleEnd = new Date(Date.UTC(2026, 0, 1));
    const datasetUrl = taskNumber === 7
      ? '/data/weather-with-station-groups.csv'
      : '/data/weather.csv';
    const data = (await d3.csv(datasetUrl, d3.autoType))
      .filter(row => row.DATE instanceof Date && Number.isFinite(row.TG) &&
        row.DATE >= visibleStart && row.DATE < visibleEnd);
    if (data.length === 0) {
      throw new Error('No weather data is available for the selected date range.');
    }
    if (taskNumber === 7) {
      if (data.some(row => !row.StationGroup)) {
        throw new Error('Some weather stations do not have a predefined group.');
      }
    }
    const lastVisibleDate = d3.max(data, row => row.DATE);
    const tickEnd = d3.utcMonth.offset(d3.utcMonth.floor(lastVisibleDate), 1);
    const xTicks = d3.utcMonth.range(visibleStart, tickEnd)
      .map(date => [date, d3.utcFormat('%b %y')(date)]);
    description.textContent = `${data.length.toLocaleString('en-US')} observations loaded. Your interactions are being recorded.`;

    const stationGroupColorScale = () => d3.scaleOrdinal()
      .domain(['Coastal Stations', 'Interior Stations'])
      .range(['#1877b9', '#c77919']);
    const predefinedGroupOptions = taskNumber === 7
      ? { color: 'StationGroup', showDataGroups: true, colorScale: stationGroupColorScale() }
      : {};
    const measurementGroupOptions = taskNumber === 7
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
      width: 620, height,
      margin: { left: 50, top: 30, bottom: 90, right: 50 },
      showGrid: true, showGroupMedian: false, hasDetails: false,
      ...groupOptions
    });
    const measurementWidget = createWidget(470, measurementGroupOptions);
    const controlsHeight = Math.ceil(measurementWidget.querySelector('#control')?.getBoundingClientRect().height || 470);
    widgetTarget.replaceChildren();
    widget = createWidget(controlsHeight, predefinedGroupOptions);
    widget.addEventListener('input', updateSelectedStations);
    updateSelectedStations();
    trackTimeWidgetInteractions(widgetTarget, {
      getWidget: () => widget,
      recordInteraction,
      getWidgetState: widgetState
    });
    recordInteraction('task_started', { taskNumber });
  }

  bindTaskCompletion({
    responseForm,
    finishButton,
    getWidget: () => widget,
    getTaskResponse: taskResponse,
    selectionSummary,
    recordInteraction,
    interactionHistory,
    taskNumber,
    isLastTask: taskNumber === tasks.length,
    isDebugMode: () => debugMode,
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
