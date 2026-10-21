(() => {
  // TimeWidget's filters option restores geometry, modes and aggregation.
  // Its UI actions restore the remaining flags without changing the query.
  window.taskWidgetFilters = state => (state?.brushGroups ?? []).map((group, index) => ({
    name: group.name,
    isActive: index === 0,
    isEnable: true,
    brushes: group.brushes.filter(brush => brush.coordinates).map(brush => ({
      selectionDomain: brush.coordinates.map(([x, y]) => [new Date(x), y]),
      mode: brush.mode,
      aggregation: brush.aggregation
    }))
  }));

  window.restoreTaskWidgetState = (widget, state) => {
    if (!state) return;
    const savedGroups = state.brushGroups;
    const restoredGroups = [...widget.brushGroups.values()];
    const control = index => widget.querySelectorAll('.brushControl')[index];
    const activeIndex = savedGroups.findIndex(group => group.isActive);
    if (activeIndex >= 0) control(activeIndex).querySelector('#groupColor').click();

    savedGroups.forEach((group, groupIndex) => {
      const brushes = [...restoredGroups[groupIndex].brushes.values()].filter(brush => brush.selectionDomain);
      group.brushes.filter(brush => brush.coordinates).forEach((saved, index) => {
        const brush = brushes[index];
        const element = [...widget.querySelectorAll('.brush')].find(node => node.__data__?.[1] === brush);
        const selection = element.querySelector('.selection');
        if (saved.negate) {
          selection.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          const negate = widget.querySelector('#__ts_c_not');
          negate.checked = true;
          negate.dispatchEvent(new Event('change', { bubbles: true }));
          widget.querySelector('.__ts_contextMenu').__hide();
        }
        if (saved.isSelected) {
          selection.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, shiftKey: true }));
        }
        if (saved.timeBoxId === state.focusedTimeBoxId) {
          // The rect's handler updates focus and coordinates. Keeping this
          // event local avoids starting d3's drag handler on the parent group.
          selection.dispatchEvent(new MouseEvent('mousedown', { bubbles: false, button: 0 }));
        }
      });
      const enabled = control(groupIndex).querySelector('#checkBoxShowBrushGroup');
      if (enabled.checked !== group.isEnabled) {
        enabled.checked = group.isEnabled;
        enabled.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const nonSelected = widget.querySelector('.nonSelectedControl input');
    if (nonSelected && state.nonSelectedVisible === false) {
      nonSelected.checked = false;
      nonSelected.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (const category of state.dataCategories ?? []) {
      const element = [...widget.querySelectorAll('.categoryData')].find(node => node.__data__ === category.name);
      const button = element?.querySelector('button');
      if (button && (button.style.borderColor !== 'transparent') !== category.isVisible) button.click();
    }
  };
})();
