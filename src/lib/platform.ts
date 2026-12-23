/** Whether shortcuts use Cmd (Mac and iPad keyboards) rather than Ctrl. */
export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
