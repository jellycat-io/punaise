// A section of the card sheet: its heading, then its content, with one gap between them and
// between the content's parts. The heading names a field (a label) or the section (an h3).
import { useId, type ReactNode } from 'react';

const HEADING = 'block text-xs font-semibold text-muted-foreground uppercase';

export function SheetSection(props: {
  heading: ReactNode;
  /** The field the heading labels; without it the heading is an h3 that names the section. */
  htmlFor?: string;
  /** The h3's id, when something else refers to it. */
  headingId?: string;
  children: ReactNode;
}) {
  const ownId = useId();
  const headingId = props.headingId ?? ownId;
  if (props.htmlFor)
    return (
      <section className="space-y-3">
        <label htmlFor={props.htmlFor} className={HEADING}>
          {props.heading}
        </label>
        {props.children}
      </section>
    );
  return (
    <section className="space-y-3" aria-labelledby={headingId}>
      <h3 id={headingId} className={HEADING}>
        {props.heading}
      </h3>
      {props.children}
    </section>
  );
}
