// Copies text to the clipboard, by the old command when the browser refuses the clipboard API.

/**
 * `document.execCommand('copy')`, deprecated but allowed in some places where `writeText` is
 * refused, such as a page whose permissions policy blocks the clipboard. The copy event's handler
 * gives the text, so nothing need be selected where the browser allows that; Safari copies only
 * from a selection, which `field` gives.
 */
function copyByCommand(text: string, field?: HTMLTextAreaElement | null): boolean {
  let filled = false;
  const fill = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    event.stopImmediatePropagation();
    filled = true;
  };
  const before = document.activeElement;
  field?.focus();
  field?.select();
  document.addEventListener('copy', fill, { capture: true });
  let copied = false;
  try {
    copied = document.execCommand('copy') && filled;
  } catch {
    copied = false;
  } finally {
    document.removeEventListener('copy', fill, { capture: true });
  }
  // Refused, the field keeps the focus and the selection, ready for the keyboard.
  if (copied && field && before instanceof HTMLElement) before.focus();
  return copied;
}

/** Whether `text` reached the clipboard. Call it straight from a click or a key, which browsers ask for. */
export async function copyText(text: string, field?: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyByCommand(text, field);
  }
}
