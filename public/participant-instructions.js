(() => {
  const form = document.getElementById('demographics-form');
  const button = document.getElementById('continue-task');
  const error = document.getElementById('demographics-error');
  button.disabled = true;

  async function restoreDemographics() {
    const response = await fetch('/demographics', { cache: 'no-store' });
    if (!response.ok) throw new Error('Unable to load your demographic responses.');
    const { demographics } = await response.json();
    if (demographics) {
      for (const [name, value] of Object.entries(demographics)) {
        const input = form.elements.namedItem(name);
        if (input) input.value = value;
      }
    }
  }

  restoreDemographics().catch(loadError => {
    error.textContent = `${loadError.message} You can enter them again and continue.`;
    error.hidden = false;
  }).finally(() => { button.disabled = false; });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled || !form.reportValidity()) return;
    const demographics = Object.fromEntries(new FormData(form));
    demographics.age = Number(demographics.age);
    button.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(demographics)
      });
      if (!response.ok) throw new Error();
      window.location.assign(`/attention-test/group-1-question.html${window.location.search}`);
    } catch {
      error.textContent = 'Unable to save your demographic responses. Please try again.';
      error.hidden = false;
      button.disabled = false;
    }
  });
})();
