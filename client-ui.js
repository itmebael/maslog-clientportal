(function () {
  document.querySelectorAll('input[type="password"]').forEach((input) => {
    const field = input.closest('.field') || input.parentElement;
    if (field.querySelector('.toggle-password, .password-toggle, [data-password-target]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toggle-password';
    button.setAttribute('aria-label', 'Show password');
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="eye-slash" d="M3 3 21 21" visibility="visible"/></svg>';
    button.addEventListener('click', () => {
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
      button.setAttribute('aria-pressed', String(visible));
      button.querySelector('.eye-slash').setAttribute('visibility', visible ? 'hidden' : 'visible');
    });
    field.append(button);
  });
})();
