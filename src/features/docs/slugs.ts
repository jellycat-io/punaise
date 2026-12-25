// The public docs pages, each at `/docs/<slug>` and `/fr/docs/<slug>`, from `<slug>.<locale>.md`.
export const DOC_SLUGS = ['setup', 'permissions'] as const;
export type DocSlug = (typeof DOC_SLUGS)[number];

export const docPath = (slug: DocSlug) => `/docs/${slug}`;
