const form = document.querySelector('#gate'), wrong = document.querySelector('#wrong'), button = form.querySelector('button');
form.onsubmit = async e => {
  e.preventDefault(); wrong.textContent = ''; button.disabled = true;
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: form.password.value }) });
    if (r.ok) return location.replace('/');
    wrong.textContent = (await r.json().catch(() => ({}))).error || 'Could not sign in. Try again.';
  } catch { wrong.textContent = 'Could not reach SnapID. Check that it is running.'; }
  button.disabled = false; form.password.select();
  form.animate([{ translate: '0' }, { translate: '-9px' }, { translate: '8px' }, { translate: '-4px' }, { translate: '0' }], { duration: 320 });
};
