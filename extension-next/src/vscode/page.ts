// The page of Balto's view in VS Code: the same root the Chrome pages have, the shared stylesheet,
// then VS Code's look over it. Scripts run only with the nonce; nothing is loaded from elsewhere.
import { isRoute } from './protocol';

export type PageOptions = {
  view: 'panel' | 'full';
  route: string;
  /** Where the view's files are served from (webview.cspSource). */
  source: string;
  script: string;
  styles: string[];
  nonce: string;
};

const attr = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function pageHtml(o: PageOptions): string {
  const route = isRoute(o.route) ? o.route : 'home';
  // Inline style attributes are how the shared screens space a few elements; no inline script is allowed.
  const policy = `default-src 'none'; style-src ${o.source} 'unsafe-inline'; script-src 'nonce-${o.nonce}'; img-src ${o.source} data:; font-src ${o.source}`;
  return `<!doctype html>
<html lang="en" data-host="vscode" data-view="${o.view}" data-route="${route}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${attr(policy)}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Balto</title>
${o.styles.map((href) => `  <link rel="stylesheet" href="${attr(href)}">`).join('\n')}
</head>
<body>
  <div id="root" aria-live="polite"></div>
  <script nonce="${attr(o.nonce)}" src="${attr(o.script)}"></script>
</body>
</html>
`;
}
