# The card sheet

The open card is a two-column sheet: what the card says on the left, what it is set to in a rail
on the right, and the card's actions in its header. It replaces a single 448 px column of twelve
stacked sections, 3,400 px tall at desktop width for a busy card.

## Layout

- **Width.** Full width below `sm`, 576 px from `sm`, 896 px from `lg`, where the rail appears.
  The board stays visible beside it at 1280 px.
- **Header.** The title, then Hand to agent (an icon button below `lg`; not on an archived card), Archive (Restore on an archived card) and Delete (only for its
  author or a workspace owner, still behind its confirmation dialog) as buttons, then Close.
  Below `sm` Archive and Delete go in a "Card actions" ⋯ menu, Delete in the destructive style, and
  the title wraps to as many lines as it needs. An archived card says so in a line under the
  header.
- **Content, left.** Description, acceptance criteria, checklist, links, then Comments and
  Activity as two tabs with their counts. Comments is the tab that opens.
- **Rail, right, on a muted background.** Label-left rows: Column (with Move up and Move down),
  Claim, Priority, Assignee, Milestone, Due date, Labels. Then Dependencies: the Blocked toggle
  with its reason, Blocked by and Blocks.
- **Order.** The DOM puts the rail first: below `lg` the sheet is one column in that order (the
  rail's rows right after the header, then the content, then the tabs), and from `lg`, where the
  rail sits on the right, focus and a screen reader still reach it right after the header. It
  holds at 320 px.

## Parts

- `src/components/ui/tabs.tsx` (shadcn's Tabs on Base UI) for Comments and Activity: arrow keys
  between tabs, each tab names its panel.
- The Blocked toggle and its reason leave `CardDetails` for a `CardBlock` part that
  `CardDependencies` shows first; one save queue per sheet (`useCardSaver`) still lands the reason before an unblock.

## The destructive colour

`--destructive` is #9f0712 in light and #ffa2a2 in dark, and the destructive button is the stock
variant: the red on a tint of itself, its text at 4.5:1 or more ("Stock shadcn parts, at AA" in
`docs/decisions.md`); `tests/contrast.test.ts` measures every pair.

## Done

WCAG 2.2 AA (keyboard, screen reader names, focus order, contrast measured), no layout shift, works
at 320 px, the check passes in both locales, reviewed before the commit.
