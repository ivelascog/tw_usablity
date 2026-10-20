(() => {
  const referenceGuide = document.querySelector('[data-reference-guide]');
  if (!referenceGuide) return;

  let loaded = false;
  let loading = false;
  async function updateReferenceGuide() {
    document.body.classList.toggle('reference-guide-open', referenceGuide.open);
    if (!referenceGuide.open || loaded || loading) return;

    loading = true;
    const content = referenceGuide.querySelector('.reference-guide-content');
    content.textContent = 'Loading reference guide…';
    try {
      const response = await fetch('/cheat-sheet.html');
      if (!response.ok) throw new Error('Unable to load the reference guide.');
      const parsedDocument = new DOMParser().parseFromString(await response.text(), 'text/html');
      const guide = parsedDocument.querySelector('.cheat-sheet');
      if (!guide) throw new Error('Unable to load the reference guide.');
      guide.querySelector('h1')?.remove();
      content.replaceChildren(...guide.childNodes);
      loaded = true;
    } catch (error) {
      content.textContent = error.message;
    } finally {
      loading = false;
    }
  }
  referenceGuide.addEventListener('toggle', updateReferenceGuide);
  if (!referenceGuide.closest('[hidden]')) referenceGuide.open = true;
  updateReferenceGuide();
})();
