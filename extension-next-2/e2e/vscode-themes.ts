// The colours VS Code gives a webview, for the screenshots of the end-to-end tests: close to its
// default dark and light themes. Only a fixture: Balto's stylesheet reads whatever the theme in use sets.
const shared = {
  'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  'font-size': '13px',
  'editor-font-family': 'Menlo, Monaco, "Courier New", monospace',
};

export const THEMES: Record<'dark' | 'light', { bodyClass: string; colours: Record<string, string> }> = {
  dark: {
    bodyClass: 'vscode-dark',
    colours: {
      ...shared,
      foreground: '#cccccc', descriptionForeground: '#9d9d9d', focusBorder: '#0078d4', 'icon-foreground': '#cccccc',
      'editor-background': '#1f1f1f', 'sideBar-background': '#181818', 'sideBarSectionHeader-foreground': '#cccccc', 'editorWidget-background': '#202020',
      'panel-border': '#2b2b2b', 'widget-border': '#313131', 'widget-shadow': 'rgba(0, 0, 0, 0.36)',
      'button-background': '#0078d4', 'button-foreground': '#ffffff', 'button-hoverBackground': '#026ec1',
      'button-secondaryBackground': '#313131', 'button-secondaryForeground': '#cccccc', 'button-secondaryHoverBackground': '#3c3c3c',
      'input-background': '#313131', 'input-border': '#3c3c3c', 'input-foreground': '#cccccc', 'input-placeholderForeground': '#989898',
      'dropdown-background': '#313131', 'dropdown-border': '#3c3c3c', 'dropdown-foreground': '#cccccc',
      'badge-background': '#616161', 'badge-foreground': '#f8f8f8', 'activityBarBadge-background': '#0078d4', 'activityBarBadge-foreground': '#ffffff',
      'list-hoverBackground': '#2a2d2e', 'list-activeSelectionBackground': '#04395e', 'list-activeSelectionForeground': '#ffffff', 'list-inactiveSelectionBackground': '#37373d',
      'textLink-foreground': '#4daafc', 'textLink-activeForeground': '#4daafc', 'textBlockQuote-background': '#2b2b2b', 'textBlockQuote-border': '#616161', 'textCodeBlock-background': '#2b2b2b',
      errorForeground: '#f85149', 'editorWarning-foreground': '#cca700',
      'charts-red': '#f14c4c', 'charts-yellow': '#cca700', 'charts-green': '#89d185', 'charts-blue': '#3794ff', 'charts-purple': '#b180d7', 'charts-orange': '#d18616',
      'terminal-ansiBlue': '#2472c8', 'terminal-ansiCyan': '#11a8cd', 'terminal-ansiMagenta': '#bc3fbc',
      'menu-background': '#1f1f1f', 'menu-foreground': '#cccccc', 'menu-border': '#454545', 'menu-selectionBackground': '#0078d4', 'menu-selectionForeground': '#ffffff', 'menu-separatorBackground': '#454545',
      'notifications-background': '#1f1f1f', 'notifications-foreground': '#cccccc', 'notifications-border': '#2b2b2b',
      'panelTitle-activeBorder': '#0078d4', 'panelTitle-activeForeground': '#cccccc', 'panelTitle-inactiveForeground': '#9d9d9d',
      'toolbar-hoverBackground': 'rgba(90, 93, 94, 0.31)', 'keybindingLabel-background': 'rgba(128, 128, 128, 0.17)', 'keybindingLabel-foreground': '#cccccc', 'keybindingLabel-border': 'rgba(51, 51, 51, 0.6)', 'keybindingLabel-bottomBorder': 'rgba(68, 68, 68, 0.6)',
      'inputOption-activeBackground': 'rgba(36, 137, 219, 0.51)', 'inputOption-activeForeground': '#ffffff', 'inputOption-activeBorder': '#2488db',
    },
  },
  light: {
    bodyClass: 'vscode-light',
    colours: {
      ...shared,
      foreground: '#3b3b3b', descriptionForeground: '#717171', focusBorder: '#005fb8', 'icon-foreground': '#3b3b3b',
      'editor-background': '#ffffff', 'sideBar-background': '#f8f8f8', 'sideBarSectionHeader-foreground': '#3b3b3b', 'editorWidget-background': '#f8f8f8',
      'panel-border': '#e5e5e5', 'widget-border': '#e5e5e5', 'widget-shadow': 'rgba(0, 0, 0, 0.16)',
      'button-background': '#005fb8', 'button-foreground': '#ffffff', 'button-hoverBackground': '#0258a8',
      'button-secondaryBackground': '#e5e5e5', 'button-secondaryForeground': '#3b3b3b', 'button-secondaryHoverBackground': '#cccccc',
      'input-background': '#ffffff', 'input-border': '#cecece', 'input-foreground': '#3b3b3b', 'input-placeholderForeground': '#767676',
      'dropdown-background': '#ffffff', 'dropdown-border': '#cecece', 'dropdown-foreground': '#3b3b3b',
      'badge-background': '#cccccc', 'badge-foreground': '#3b3b3b', 'activityBarBadge-background': '#005fb8', 'activityBarBadge-foreground': '#ffffff',
      'list-hoverBackground': '#f2f2f2', 'list-activeSelectionBackground': '#e8e8e8', 'list-activeSelectionForeground': '#000000', 'list-inactiveSelectionBackground': '#e4e6f1',
      'textLink-foreground': '#005fb8', 'textLink-activeForeground': '#005fb8', 'textBlockQuote-background': '#f2f2f2', 'textBlockQuote-border': '#cecece', 'textCodeBlock-background': '#f2f2f2',
      errorForeground: '#f85149', 'editorWarning-foreground': '#bf8803',
      'charts-red': '#e51400', 'charts-yellow': '#bf8803', 'charts-green': '#388a34', 'charts-blue': '#1a85ff', 'charts-purple': '#652d90', 'charts-orange': '#d18616',
      'terminal-ansiBlue': '#0451a5', 'terminal-ansiCyan': '#0598bc', 'terminal-ansiMagenta': '#bc05bc',
      'menu-background': '#ffffff', 'menu-foreground': '#3b3b3b', 'menu-border': '#cecece', 'menu-selectionBackground': '#005fb8', 'menu-selectionForeground': '#ffffff', 'menu-separatorBackground': '#d4d4d4',
      'notifications-background': '#ffffff', 'notifications-foreground': '#3b3b3b', 'notifications-border': '#e5e5e5',
      'panelTitle-activeBorder': '#005fb8', 'panelTitle-activeForeground': '#3b3b3b', 'panelTitle-inactiveForeground': '#717171',
      'toolbar-hoverBackground': 'rgba(184, 184, 184, 0.31)', 'keybindingLabel-background': 'rgba(221, 221, 221, 0.4)', 'keybindingLabel-foreground': '#3b3b3b', 'keybindingLabel-border': 'rgba(204, 204, 204, 0.4)', 'keybindingLabel-bottomBorder': 'rgba(187, 187, 187, 0.4)',
      'inputOption-activeBackground': 'rgba(0, 95, 184, 0.2)', 'inputOption-activeForeground': '#000000', 'inputOption-activeBorder': '#005fb8',
    },
  },
};
