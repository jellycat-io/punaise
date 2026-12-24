// The shape every language's catalogue must have: the English one's keys, any string as a value.
// A French namespace is written `satisfies Messages<typeof en>`, so a missing or extra key fails tsc.
export type Messages<T> = { [K in keyof T]: T[K] extends string ? string : Messages<T[K]> };
