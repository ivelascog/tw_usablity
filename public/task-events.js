(() => {
  const prolificCompletionUrl = 'https://app.prolific.com/submissions/complete?cc=CZPGXD6J';

  function copyCoordinates(coordinates) {
    return coordinates === null || coordinates === undefined
      ? null
      : JSON.parse(JSON.stringify(coordinates));
  }

  window.trackTimeWidgetInteractions = function trackTimeWidgetInteractions(widgetContainer, { getWidget, recordInteraction }) {
    function coordinateVariableName(input) {
      const inputs = [...input.closest('#brushesCoordinates').querySelectorAll('input')];
      return ['x0', 'x1', 'y0', 'y1'][inputs.indexOf(input)] ?? null;
    }

    function timeBoxDetails(timeBox) {
      const [timeBoxId, brush] = timeBox?.__data__ ?? [];
      const groupId = brush?.group ?? null;
      return {
        timeBoxId: timeBoxId ?? null,
        groupId,
        groupName: groupId === null ? null : getWidget()?.brushGroups?.get(groupId)?.name ?? null,
        coordinates: brush?.selectionDomain ?? null,
        mode: brush?.mode ?? null,
        aggregation: brush?.aggregation ?? null,
        negate: Boolean(brush?.negate),
        isSelected: Boolean(brush?.isSelected)
      };
    }

    function timeBoxReference(timeBox) {
      return {
        timeBoxId: timeBox?.timeBoxId ?? null,
        groupId: timeBox?.groupId ?? null
      };
    }

    function timeBoxCoordinatesSnapshot() {
      // La estructura renderizada conserva el datum [id, brush] incluso cuando
      // TimeWidget redibuja sus grupos; es la fuente fiable durante un keydown.
      return [...widgetContainer.querySelectorAll('.brush')].flatMap(timeBox => {
        const details = timeBoxDetails(timeBox);
        if (!details.coordinates) return [];
        return [{ ...details, coordinates: copyCoordinates(details.coordinates) }];
      });
    }

    function changedTimeBoxes(before) {
      const previous = new Map(before.map(timeBox => [
        `${timeBox.groupId}:${timeBox.timeBoxId}`,
        timeBox.coordinates
      ]));
      return timeBoxCoordinatesSnapshot().flatMap(timeBox => {
        const beforeCoordinates = previous.get(`${timeBox.groupId}:${timeBox.timeBoxId}`);
        if (!beforeCoordinates || JSON.stringify(beforeCoordinates) === JSON.stringify(timeBox.coordinates)) return [];
        return [{ ...timeBox, beforeCoordinates, afterCoordinates: timeBox.coordinates }];
      });
    }

    function removedTimeBoxes(before) {
      const remaining = new Set(timeBoxCoordinatesSnapshot().map(timeBox =>
        `${timeBox.groupId}:${timeBox.timeBoxId}`
      ));
      return before.filter(timeBox => !remaining.has(`${timeBox.groupId}:${timeBox.timeBoxId}`));
    }

    function brushGroupDetails(control) {
      const [groupId, group] = control?.__data__ ?? [];
      return {
        groupId: groupId ?? null,
        name: group?.name ?? control?.querySelector('#groupName')?.value ?? null
      };
    }

    let resizeInProgress = null;
    let moveInProgress = null;
    let creationInProgress = null;
    let selectedTimeBoxElement = null;

    widgetContainer.addEventListener('mousedown', event => {
      if (event.button !== 0) return;
      const timeBox = event.target.closest?.('.brush');
      if (!timeBox) return;
      const handle = [...(event.target.closest?.('.handle')?.classList ?? [])]
        .find(className => className.startsWith('handle--'));
      if (handle) {
        resizeInProgress = { timeBox, handle, beforeCoordinates: copyCoordinates(timeBoxDetails(timeBox).coordinates) };
        return;
      }

      const selectedDetails = timeBoxDetails(timeBox);
      // The box prepared by TimeWidget has no selection until the user
      // finishes dragging: that gesture creates a new TimeBox.
      if (selectedDetails.coordinates === null) {
        creationInProgress = { timeBox };
        return;
      }
      moveInProgress = { timeBox, beforeCoordinates: copyCoordinates(selectedDetails.coordinates) };
      selectedTimeBoxElement = timeBox;
      if (event.shiftKey) {
        setTimeout(() => {
          const changedTimeBox = timeBoxDetails(timeBox);
          recordInteraction('timebox_multi_selected', {
            timeBox: timeBoxReference(changedTimeBox)
          });
        }, 0);
      } else {
        setTimeout(() => recordInteraction('timebox_selected', {
          timeBox: timeBoxReference(selectedDetails)
        }), 0);
      }
    }, true);

    widgetContainer.addEventListener('contextmenu', event => {
      const timeBox = event.target.closest?.('.brush');
      if (!timeBox) return;
      selectedTimeBoxElement = timeBox;
    }, true);

    // D3 escucha mouseup en window y detiene su propagación. Este listener se
    // registra antes y se ejecuta en captura, por lo que siempre ve el cierre.
    window.addEventListener('mouseup', () => {
      const resize = resizeInProgress;
      const move = moveInProgress;
      const creation = creationInProgress;
      resizeInProgress = null;
      moveInProgress = null;
      creationInProgress = null;
      if (resize) {
        const { timeBox, handle, beforeCoordinates } = resize;
        setTimeout(() => {
          const afterDetails = timeBoxDetails(timeBox);
          const afterCoordinates = copyCoordinates(afterDetails.coordinates);
          if (JSON.stringify(beforeCoordinates) === JSON.stringify(afterCoordinates)) return;
          recordInteraction('timebox_resized', {
            timeBox: {
              timeBoxId: afterDetails.timeBoxId,
              groupId: afterDetails.groupId
            },
            handle,
            coordinates: {
              before: beforeCoordinates,
              after: afterCoordinates
            }
          });
        }, 0);
        return;
      }
      if (creation) {
        setTimeout(() => {
          const createdTimeBox = timeBoxDetails(creation.timeBox);
          if (createdTimeBox.coordinates) recordInteraction('timebox_created', {
            timeBox: timeBoxReference(createdTimeBox),
            coordinates: copyCoordinates(createdTimeBox.coordinates)
          });
        }, 0);
        return;
      }
      if (!move) return;
      setTimeout(() => {
        const afterDetails = timeBoxDetails(move.timeBox);
        const afterCoordinates = copyCoordinates(afterDetails.coordinates);
        if (JSON.stringify(move.beforeCoordinates) === JSON.stringify(afterCoordinates)) return;
        recordInteraction('timebox_moved', {
          timeBox: timeBoxReference(afterDetails),
          coordinates: {
            before: move.beforeCoordinates,
            after: afterCoordinates
          }
        });
      }, 0);
    }, true);

    document.addEventListener('keydown', event => {
      if (!widgetContainer.contains(event.target)) return;
      if (event.key === 'i') {
        const timeBoxes = timeBoxCoordinatesSnapshot()
          .filter(timeBox => timeBox.isSelected)
          .map(timeBox => ({
            timeBox: timeBoxReference(timeBox),
            coordinates: timeBox.coordinates
          }));
        setTimeout(() => recordInteraction('timebox_inverted', { timeBoxes }), 0);
        return;
      }
      if (['r', 'Backspace', 'Delete'].includes(event.key)) {
        const before = timeBoxCoordinatesSnapshot();
        setTimeout(() => removedTimeBoxes(before).forEach(timeBox => {
          recordInteraction('timebox_removed', { timeBox: timeBoxReference(timeBox) });
        }), 0);
        return;
      }
      if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const before = timeBoxCoordinatesSnapshot();
      const key = event.key;
      setTimeout(() => {
        const timeBoxes = changedTimeBoxes(before);
        recordInteraction('timebox_arrows_changed', {
          key,
          timeBoxes: timeBoxes.map(timeBox => ({
            timeBox: timeBoxReference(timeBox),
            coordinates: {
              before: timeBox.beforeCoordinates,
              after: timeBox.afterCoordinates
            }
          }))
        });
      }, 0);
    }, true);

    widgetContainer.addEventListener('click', event => {
      const target = event.target;
      const control = target.closest?.('.brushControl');
      if (target.closest?.('#btnAddBrushGroup')) {
        setTimeout(() => recordInteraction('brush_group_added'), 0);
      } else if (target.closest?.('#btnDuplicateBrushGroup')) {
        setTimeout(() => recordInteraction('brush_group_added', { duplicated: true }), 0);
      } else if (target.closest?.('#btnRemoveBrushGroup')) {
        const brushGroup = brushGroupDetails(control);
        setTimeout(() => recordInteraction('brush_group_removed', {
          groupId: brushGroup.groupId,
          name: brushGroup.name
        }), 0);
      } else if (target.closest?.('#groupColor')) {
        const brushGroup = brushGroupDetails(control);
        setTimeout(() => recordInteraction('active_brush_group_changed', { group: brushGroup }), 0);
      }
    }, true);

    widgetContainer.addEventListener('focusin', event => {
      if (event.target.matches?.('#groupName')) event.target.dataset.previousName = event.target.value;
    }, true);

    widgetContainer.addEventListener('change', event => {
      const target = event.target;
      if (target.matches?.('#groupName')) {
        const previousName = target.dataset.previousName ?? null;
        const { groupId } = brushGroupDetails(target.closest('.brushControl'));
        setTimeout(() => recordInteraction('brush_group_renamed', {
          groupId,
          previousName,
          name: target.value
        }), 0);
      }
      if (target.matches?.('.__ts_contextMenu input[name="mode"], .__ts_contextMenu input[name="aggregation"], .__ts_contextMenu #__ts_c_not')) {
        const option = target.id === '__ts_c_not' ? 'negate' : target.name;
        setTimeout(() => {
          const timeBox = timeBoxDetails(selectedTimeBoxElement);
          recordInteraction('timebox_option_changed', { timeBox: timeBoxReference(timeBox), option });
        }, 0);
      }
      if (target.closest?.('#brushesCoordinates')) {
        setTimeout(() => {
          const timeBox = timeBoxDetails(selectedTimeBoxElement);
          recordInteraction('timebox_coordinates_changed', {
            timeBox: timeBoxReference(timeBox),
            variableName: coordinateVariableName(target),
            value: target.value
          });
        }, 0);
      }
    }, true);
  };

  window.bindTaskCompletion = function bindTaskCompletion({
    responseForm,
    finishButton,
    getWidget,
    getTaskResponse,
    selectionSummary,
    recordInteraction,
    interactionHistory,
    taskNumber,
    isLastTask,
    isDebugMode,
    elapsedMs,
    post,
    setDescription
  }) {
    let finished = false;

    responseForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (finished || !getWidget()) return;
      if (!responseForm.reportValidity()) return;
      const taskResponse = getTaskResponse();
      if (!taskResponse) return;
      finishButton.disabled = true;
      try {
        const finalResult = selectionSummary();
        recordInteraction('task_completed', { taskNumber });
        await post(`/study-tasks/${taskNumber}/interactions/batch`, { interactions: interactionHistory });
        const saved = await post(`/study-tasks/${taskNumber}/complete`, {
          completionSeconds: Math.round(elapsedMs() / 1000),
          finalResult,
          taskResponse
        });
        if (!saved) throw new Error('Unable to save the task.');
        finished = true;
        if (isDebugMode() && isLastTask) {
          setDescription('Task completed and saved in debug mode. Use the task navigation to continue.');
          finishButton.textContent = 'Task saved';
          return;
        }
        setDescription(isLastTask
          ? 'Task completed. Your final result and completion time have been saved.'
          : 'Task completed. Your final result and completion time have been saved. Moving to the next task…');
        finishButton.textContent = 'Task saved';
        const nextUrl = isLastTask
          ? prolificCompletionUrl
          : `/task-${taskNumber + 1}.html${window.location.search}`;
        setTimeout(() => window.location.replace(nextUrl), 800);
      } catch (error) {
        console.error(error);
        setDescription(error.message);
        finishButton.disabled = false;
      }
    });
  };
})();
