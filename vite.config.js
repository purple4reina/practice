export default ({ mode }) => ({
  base: mode === 'ios' ? '/' : '/practice/',
  plugins: [{
    // Strip <!-- dev-only --> ... <!-- /dev-only --> blocks from built pages.
    // Dev-only pages (e.g. intonation.html) are left out of build inputs, so
    // they are only served by the dev server.
    name: 'dev-only',
    apply: 'build',
    transformIndexHtml: html => html.replace(/\s*<!-- dev-only -->[\s\S]*?<!-- \/dev-only -->/g, ''),
  }],
});
