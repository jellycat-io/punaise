// Who publishes Punaise, for the legal notice and the privacy notice. The owner fills every
// field before the first public deploy; a null shows on the pages as a visible blank, so a
// missing fact is never guessed.
type Fact = string | null;

export const PUBLISHER: {
  /** Legal name: the company, or the person for a sole trader. */
  name: Fact;
  /** Legal form, and share capital for a company (e.g. "SAS, capital 1 000 €"). */
  legalForm: Fact;
  siret: Fact;
  /** RCS or RNE registration, with its city. */
  registration: Fact;
  vatNumber: Fact;
  address: Fact;
  email: Fact;
  phone: Fact;
  /** The directeur de la publication. */
  publicationDirector: Fact;
} = {
  name: null,
  legalForm: null,
  siret: null,
  registration: null,
  vatNumber: null,
  address: null,
  email: null,
  phone: null,
  publicationDirector: null,
};

/** The host of the site, which the legal notice must name with its address and phone. */
export const HOST: { name: Fact; address: Fact; phone: Fact } = {
  name: 'Vercel Inc.',
  address: null,
  phone: null,
};
