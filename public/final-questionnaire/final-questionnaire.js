(() => {
  const form = document.getElementById('final-questionnaire-form');
  const fields = document.getElementById('questionnaire-fields');
  const saving = document.getElementById('questionnaire-saving');
  const saved = document.getElementById('questionnaire-saved');
  const error = document.getElementById('questionnaire-error');

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (fields.disabled || !form.reportValidity()) return;

    const questionnaire = Object.fromEntries(new FormData(form));
    for (const input of form.querySelectorAll('input[type="radio"]:checked')) {
      questionnaire[input.name] = Number(input.value);
    }
    fields.disabled = true;
    error.hidden = true;
    saving.hidden = false;

    try {
      const response = await fetch(form.action, {
        method: form.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(questionnaire)
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      saved.hidden = false;
      if (result.completionUrl) window.location.replace(result.completionUrl);
    } catch {
      fields.disabled = false;
      error.hidden = false;
    } finally {
      saving.hidden = true;
    }
  });
})();
