(() => {
  const form = document.querySelector('form[data-study-check]');
  if (!form) return;
  const button = form.querySelector('button[type="submit"]');
  const error = form.querySelector('.check-error');
  const isComprehension = form.dataset.studyCheck.startsWith('comprehension-');
  let attempt = 1;

  function localUrl(url) {
    const next = new URL(url, window.location.href);
    if (next.origin === window.location.origin) next.search = window.location.search;
    return next.href;
  }

  function showComprehensionResult(result, submitted = false) {
    if (result.correct) {
      window.location.assign(localUrl(result.nextUrl));
      return;
    }
    attempt = 3 - result.attemptsRemaining;
    if (result.failed) {
      form.querySelector('fieldset').disabled = true;
      button.hidden = true;
      error.textContent = 'You have used both attempts. Please close the study window and click “Return submission” or “Cancel participation” on Prolific.';
      error.className = 'check-error check-failure';
      error.hidden = false;
      error.tabIndex = -1;
      error.focus();
      const exit = form.querySelector('.check-exit');
      exit.href = localUrl(result.nextUrl);
      exit.textContent = result.debugMode ? 'Continue' : 'Return to Prolific';
      exit.hidden = false;
      return;
    }
    if (submitted || result.attemptsRemaining === 1) {
      error.textContent = 'Your answer was incorrect. You have one attempt remaining. Re-read the key information above before answering again.';
      error.hidden = false;
      form.reset();
    }
    button.disabled = document.body.dataset.ready !== 'true';
  }

  if (isComprehension) {
    button.disabled = true;
    fetch(`/study-checks/${form.dataset.studyCheck}`, { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error('Unable to load your remaining attempts. Please reload this page.');
        return response.json();
      })
      .then(result => showComprehensionResult(result))
      .catch(failure => {
        error.textContent = failure.message;
        error.hidden = false;
      });
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled || !form.reportValidity()) return;
    const values = new FormData(form);
    const rawAnswer = values.get('station-count') ?? values.get('selection-mode') ?? values.get('comprehension-answer');
    const answer = values.has('station-count') || form.dataset.studyCheck === 'comprehension-2' ? Number(rawAnswer) : rawAnswer;
    button.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch(`/study-checks/${form.dataset.studyCheck}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isComprehension ? { answer, attempt } : { answer })
      });
      if (!response.ok) throw new Error('Unable to save this step. Please try again.');
      const result = await response.json();
      if (isComprehension) showComprehensionResult(result, true);
      else window.location.assign(localUrl(result.nextUrl));
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      button.disabled = false;
    }
  });
})();
