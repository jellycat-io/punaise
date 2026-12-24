// The shortcuts sheet (`?`, or "Keyboard shortcuts" in the palette and the account menu): every
// keyboard shortcut, and the per-device switch for single-key ones (WCAG 2.1.4). Also the window's
// key listener for Cmd+K and `?`.
import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { closeOverlay, openOverlay, overlay, overlayReturn, setSingleKeys, singleKeys } from '@/app/shortcuts.ts';
import { isPaletteKey, isShortcutsKey, isTypingTarget, shortcutSections } from '@/domain/shortcuts.ts';
import { MAC } from '@/lib/platform.ts';

/** How a screen reader should say a key whose glyph it may skip or misread: its catalogue key. */
const SPOKEN = {
  '⌘': 'shortcutsSheet.spoken.command',
  '⌥ Option': 'shortcutsSheet.spoken.option',
  '↑': 'shortcutsSheet.spoken.up',
  '↓': 'shortcutsSheet.spoken.down',
  '←': 'shortcutsSheet.spoken.left',
  '→': 'shortcutsSheet.spoken.right',
  '?': 'shortcutsSheet.spoken.question',
  Esc: 'shortcutsSheet.spoken.escape',
} as const;
const spoken = (key: string) => (key in SPOKEN ? SPOKEN[key as keyof typeof SPOKEN] : null);

/** An open modal of another kind (a dialog, a menu, an open select or popover), which keeps the keys. */
const OTHER_POPUP =
  '[role=menu], [role=listbox]:not([cmdk-list]), [data-slot=alert-dialog-content], [data-slot=popover-content], [data-slot=dialog-content]:not(:has([cmdk-root]))';
/** Any modal at all, the card's sheet included: `?` waits until none is open. */
const ANY_MODAL = `${OTHER_POPUP}, [data-slot=sheet-content]`;

/** Cmd+K (Ctrl+K) opens or closes the palette anywhere; `?` opens this sheet, when on. */
export function GlobalKeys() {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (isPaletteKey(event, MAC)) {
        if (overlay.get() === 'palette') {
          event.preventDefault();
          return closeOverlay('palette', event);
        }
        if (document.querySelector(OTHER_POPUP)) return;
        // Also keeps the browser's own Ctrl+K (its search bar) from taking the key.
        event.preventDefault();
        openOverlay('palette');
        return;
      }
      if (!isShortcutsKey(event) || !singleKeys.get() || overlay.get()) return;
      if (isTypingTarget(event.target as Element | null) || document.querySelector(ANY_MODAL)) return;
      event.preventDefault();
      openOverlay('shortcuts');
    }
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, []);
  return null;
}

export function ShortcutsSheet() {
  const { t } = useTranslation('settings');
  const open = overlay.use() === 'shortcuts';
  const on = singleKeys.use();
  const ids = { setting: useId(), hint: useId() };
  return (
    <Sheet
      open={open}
      onOpenChange={(next, details) => (next ? openOverlay('shortcuts') : closeOverlay('shortcuts', details.event))}
    >
      <SheetContent
        side="right"
        finalFocus={() => overlayReturn()}
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle>{t('shortcutsSheet.title')}</SheetTitle>
          <SheetDescription>{t('shortcutsSheet.description')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id={ids.setting}
                checked={on}
                onCheckedChange={(checked) => setSingleKeys(checked)}
                aria-labelledby={`${ids.setting}-label`}
                aria-describedby={ids.hint}
              />
              <label id={`${ids.setting}-label`} htmlFor={ids.setting} className="text-sm font-medium">
                {t('shortcutsSheet.single')}
              </label>
            </div>
            <p id={ids.hint} className="pl-6 text-sm text-muted-foreground">
              {t('shortcutsSheet.singleHint')}
            </p>
          </div>
          {shortcutSections(MAC, t).map((section, at) => (
            <section key={section.title} className="space-y-2" aria-labelledby={`${ids.setting}-section-${at}`}>
              <h3 id={`${ids.setting}-section-${at}`} className="text-xs font-semibold text-muted-foreground uppercase">
                {section.title}
              </h3>
              <ul className="space-y-2 text-sm">
                {section.shortcuts.map((shortcut) => (
                  <li key={shortcut.what} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span>
                      {shortcut.what}
                      {shortcut.single && !on && (
                        <span className="text-muted-foreground"> {t('shortcutsSheet.off')}</span>
                      )}
                    </span>
                    <KbdGroup>
                      {shortcut.keys.map((key) => {
                        const said = spoken(key);
                        return (
                          <Kbd key={key}>
                            {said ? (
                              <>
                                <span aria-hidden="true">{key}</span>
                                <span className="sr-only">{t(said)}</span>
                              </>
                            ) : (
                              key
                            )}
                          </Kbd>
                        );
                      })}
                    </KbdGroup>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
