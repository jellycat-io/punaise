// Who publishes Punaise and who hosts it, for the legal notice and the privacy notice. The
// publisher's identity comes from build-time variables (build/publisher.ts), never from the
// repository; an unset one shows on the pages as a visible blank, so a missing fact is never guessed.
type Fact = string | null;

const fact = (value: string | undefined): Fact => value?.trim() || null;

export const PUBLISHER: {
  /** Legal name: the person, or the company once it is registered. */
  name: Fact;
  /** What the publisher is, in French, e.g. a person acting for a company being formed. */
  status: Fact;
  address: Fact;
  email: Fact;
  phone: Fact;
  /** The directeur de la publication. */
  publicationDirector: Fact;
} = {
  name: fact(import.meta.env.VITE_PUBLISHER_NAME),
  status: fact(import.meta.env.VITE_PUBLISHER_STATUS),
  address: fact(import.meta.env.VITE_PUBLISHER_ADDRESS),
  email: fact(import.meta.env.VITE_PUBLISHER_EMAIL),
  phone: fact(import.meta.env.VITE_PUBLISHER_PHONE),
  publicationDirector: fact(import.meta.env.VITE_PUBLICATION_DIRECTOR),
};

type Host = { name: string; role: { en: string; fr: string }; address: string; contact: string };

/**
 * The hosts the legal notice must name, as each company's own legal pages give them
 * (vercel.com/legal/privacy-notice, supabase.com/terms). Neither publishes a phone number, so the
 * notice gives the contact address those pages give instead.
 */
export const HOSTS: readonly Host[] = [
  {
    name: 'Vercel Inc.',
    role: { en: 'the site and the MCP server', fr: 'le site et le serveur MCP' },
    address: '440 N Barranca Avenue #4133, Covina, CA 91723, United States',
    contact: 'privacy@vercel.com',
  },
  {
    name: 'Supabase Pte. Ltd.',
    role: { en: 'the database and sign-in', fr: 'la base de données et la connexion' },
    address: '65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513',
    contact: 'legal@supabase.io',
  },
];
