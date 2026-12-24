declare module 'js-beautify' {
  type Fmt = (src: string, opts?: Record<string, unknown>) => string;
  const b: { js: Fmt; css: Fmt; html: Fmt };
  export default b;
  export const js: Fmt, css: Fmt, html: Fmt;
}
