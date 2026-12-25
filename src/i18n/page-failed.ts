// The failed page's words in both languages, in the entry chunk: the root's failure page shows
// them when the `common` catalogue is a chunk that did not load either.
export const pageFailed = {
  en: {
    title: 'Page not loaded',
    heading: 'This page did not load',
    text: 'Check your connection, then try again.',
    retry: 'Try again',
    retrying: 'Trying again…',
  },
  fr: {
    title: 'Page non chargée',
    heading: 'Cette page ne s’est pas chargée',
    text: 'Vérifiez votre connexion, puis réessayez.',
    retry: 'Réessayer',
    retrying: 'Nouvel essai…',
  },
} as const;
