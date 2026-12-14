// set theme before paint to avoid flash; external file so csp can forbid inline script
/* global localStorage, matchMedia, document */
try {
  var t = localStorage.getItem('vb-theme');
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', t === 'dark');
} catch {
  // storage blocked: keep default light theme
}
