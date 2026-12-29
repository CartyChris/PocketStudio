/** Whether an address holds a shared project. Apart from link.ts, which is fetched only when it does. */
export const isShareHash = (hash: string): boolean => /^#?s=\d+\./.test(hash);
