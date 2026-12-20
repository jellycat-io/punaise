// Applies the saved theme before first paint, so a dark board never flashes white. A file of
// its own rather than an inline script, so the Content-Security-Policy allows only 'self'.
try {
  const theme = localStorage.getItem('punaise.theme');
  if (theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.classList.add('dark');
} catch {}
