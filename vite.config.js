import { readFileSync } from 'node:fs';

// Replace `pattern` in `text`, or fail the build: a silent miss could ship an
// app that needs the network.
const swap = (text, pattern, replacement) => {
  if (!pattern.test(text)) throw new Error(`ios build: ${pattern} not found`);
  return text.replace(pattern, replacement);
};

// The iOS app must start offline, so bundle what the web build loads from CDNs
// and drop Google Sign-In, which the app doesn't use. Also use the app's name.
const iosApp = {
  name: 'ios-app',
  apply: (_, { mode }) => mode === 'ios',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/assets/style.css')) return;
    code = swap(code, /url\('https:[^']*bootstrap\.min\.css'\)/, "'bootstrap/dist/css/bootstrap.min.css'");
    return swap(code, /url\('https:[^']*bootstrap-icons\.css'\)/, "'bootstrap-icons/font/bootstrap-icons.css'");
  },
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'assets/bootstrap.bundle.min.js',
      source: readFileSync('node_modules/bootstrap/dist/js/bootstrap.bundle.min.js', 'utf8')
        .replace(/\n\/\/# sourceMappingURL=.*/, ''),
    });
  },
  transformIndexHtml(html) {
    html = swap(html, /Practice Recorder/g, 'Practice to Perfection');
    html = swap(html, /\s*<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
    return swap(html, /<script src="https:[^"]*bootstrap\.bundle\.min\.js"[^>]*>/, '<script src="/assets/bootstrap.bundle.min.js">');
  },
};

export default ({ mode }) => ({
  base: mode === 'ios' ? '/' : '/practice/',
  plugins: [iosApp, {
    // Strip <!-- dev-only --> ... <!-- /dev-only --> blocks from built pages.
    // Dev-only pages (e.g. intonation.html) are left out of build inputs, so
    // they are only served by the dev server.
    name: 'dev-only',
    apply: 'build',
    transformIndexHtml: html => html.replace(/\s*<!-- dev-only -->[\s\S]*?<!-- \/dev-only -->/g, ''),
  }],
});
