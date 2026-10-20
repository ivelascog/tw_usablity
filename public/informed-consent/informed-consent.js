(() => {
  const form = document.getElementById('consent-form');
  const confirmations = document.getElementById('consent-confirmations');
  const decision = form.querySelector('.consent-decision');
  const button = document.getElementById('consent-submit');
  const error = document.getElementById('consent-error');
  const params = new URLSearchParams(window.location.search);
  const participant = {
    prolificPid: params.get('PROLIFIC_PID'),
    studyId: params.get('STUDY_ID'),
    sessionId: params.get('SESSION_ID')
  };
  decision.addEventListener('change', () => {
    // Declining must always be possible without agreeing to the statements.
    confirmations.disabled = form.elements.decision.value === 'declined';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled || !form.reportValidity()) return;
    const values = new FormData(form);
    const payload = {
      decision: values.get('decision'),
      confirmations: values.getAll('confirmation').map(Number),
      version: form.dataset.version,
      ...participant
    };
    button.disabled = true;
    confirmations.disabled = true;
    decision.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch('/informed-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Unable to save your decision. Please try again.');
      const result = await response.json();
      if (result.accepted) {
        window.location.assign(`${result.nextUrl}${window.location.search}`);
      } else {
        form.hidden = true;
        const declined = document.getElementById('consent-declined');
        declined.hidden = false;
        declined.focus();
        if (result.completionUrl) window.location.replace(result.completionUrl);
        if (window.studyDebugMode === true) declined.querySelector('a').hidden = true;
      }
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      button.disabled = false;
      confirmations.disabled = payload.decision === 'declined';
      decision.disabled = false;
    }
  });
})();
