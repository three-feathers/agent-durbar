/** macOS conventions (spec 052 FR-083..FR-085): the app menu, ⌘ shortcuts and their labels, close-to-hide, Dock bounce. `npm run test:macos`. Runs on any OS; no Electron, no credits. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import type { MenuItemConstructorOptions } from 'electron';
import { ADD_FOLDER_ACCELERATOR, ADD_FOLDER_LABEL, ADD_WORKSPACE_ACCELERATOR, ADD_WORKSPACE_LABEL, HELP_LINK_LABEL, NEW_FOLDER_LABEL, MENU_APP_NAME, SETTINGS_ACCELERATOR, appMenuTemplate, disposeOnQuit, hideOnClose, windowChrome } from '../src/main/appmenu';
import { shouldBounce, shouldFlash } from '../src/main/badge';
import { NATIVE_ZOOM_WINDOW_MS, handleTitleDoubleClick, noteWindowZoom, resetWindowZoom, titleDoubleClickAction } from '../src/main/titledblclick';

const ROOT = path.join(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: { document: Document } } };
type Ev = Partial<{ key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; isComposing: boolean }>;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const K = require(path.join(ROOT, 'src', 'renderer', 'keys.js')) as {
  isMac: (p: unknown) => boolean;
  modDown: (e: Ev, mac: boolean) => boolean;
  chatKeyDown: (e: Ev, mac: boolean) => boolean;
  chatParts: (k: string, mac: boolean) => string[];
  keyLabels: (p: string[], mac: boolean) => string[];
  keyText: (p: string[], mac: boolean) => string;
  ariaKeys: (p: string[], mac: boolean) => string;
  ariaFor: (v: string, mac: boolean) => string;
  textFor: (v: string, mac: boolean) => string;
  shouldSendTitleDoubleClick: (t: unknown) => boolean;
};

// ---- FR-084: platform and modifier ----
assert.ok(K.isMac('MacIntel') && !K.isMac('Win32') && !K.isMac('Linux x86_64') && !K.isMac(undefined), 'isMac reads navigator.platform');
assert.ok(K.modDown({ metaKey: true }, true) && !K.modDown({ ctrlKey: true }, true) && !K.modDown({ ctrlKey: true, metaKey: true }, true), 'Mac: Command only');
assert.ok(K.modDown({ ctrlKey: true }, false) && !K.modDown({ metaKey: true }, false) && !K.modDown({ ctrlKey: true, metaKey: true }, false), 'Windows/Linux: Ctrl only');
// chat answer keys: Alt elsewhere, Option+Command on a Mac; never a dead key, Shift, Ctrl or while composing
assert.ok(K.chatKeyDown({ altKey: true, code: 'KeyA', key: 'a' }, false), 'Alt+A elsewhere');
assert.ok(!K.chatKeyDown({ altKey: true, metaKey: true, key: 'a' }, false), 'Alt+Meta is not the chat key elsewhere');
assert.ok(!K.chatKeyDown({ altKey: true, key: 'å' }, true), 'Mac: Option alone types a letter, not a shortcut');
assert.ok(K.chatKeyDown({ altKey: true, metaKey: true, key: 'å' }, true), 'Mac: Option+Command');
assert.ok(!K.chatKeyDown({ altKey: true, metaKey: true, key: 'Dead' }, true) && !K.chatKeyDown({ altKey: true, key: 'Dead' }, false), 'a dead key never counts');
assert.ok(!K.chatKeyDown({ altKey: true, shiftKey: true, key: 'A' }, false) && !K.chatKeyDown({ altKey: true, ctrlKey: true, key: 'a' }, false) && !K.chatKeyDown({ altKey: true, isComposing: true, key: 'a' }, false), 'no Shift, Ctrl or composition');
assert.deepStrictEqual(K.chatParts('A', true), ['alt', 'mod', 'A']);
assert.deepStrictEqual(K.chatParts('A', false), ['alt', 'A']);

// ---- FR-084: labels ----
assert.deepStrictEqual(K.keyLabels(['mod', 'K'], true), ['⌘', 'K']);
assert.deepStrictEqual(K.keyLabels(['mod', 'K'], false), ['Ctrl', 'K']);
assert.strictEqual(K.keyText(['mod', 'shift', 'A'], true), '⇧⌘A', 'Apple order: Shift before Command, no plus signs');
assert.strictEqual(K.keyText(['mod', 'shift', 'A'], false), 'Ctrl+Shift+A');
assert.strictEqual(K.keyText(['alt', 'mod', 'S'], true), '⌥⌘S');
assert.strictEqual(K.keyText(['alt', 'S'], false), 'Alt+S');
assert.strictEqual(K.ariaKeys(['mod', 'shift', 'A'], true), 'Meta+Shift+A');
assert.strictEqual(K.ariaKeys(['mod', 'shift', 'A'], false), 'Control+Shift+A');
assert.strictEqual(K.ariaKeys(['alt', 'mod', 'D'], true), 'Meta+Alt+D');
assert.strictEqual(K.ariaFor('Control+Shift+A I', true), 'Meta+Shift+A I');
assert.strictEqual(K.ariaFor('Control+Shift+A I', false), 'Control+Shift+A I', 'Windows/Linux: unchanged');
assert.strictEqual(K.textFor('the inbox (I or Ctrl+Shift+A). N or Ctrl+Shift+N', true), 'the inbox (I or ⇧⌘A). N or ⇧⌘N');
assert.strictEqual(K.textFor('Ctrl+K palette, I inbox, N next (?)', true), '⌘K palette, I inbox, N next (?)');
assert.strictEqual(K.textFor('Ctrl+K palette', false), 'Ctrl+K palette');

// ---- FR-083: the menu ----
let settings = 0, repo = 0;
const added: string[] = [];
const actions = { openSettings: () => { settings++; }, openRepo: () => { repo++; }, add: (k: 'folder' | 'workspace' | 'new') => { added.push(k); } };
for (const p of ['win32', 'linux'] as NodeJS.Platform[]) assert.strictEqual(appMenuTemplate(p, actions), null, `${p}: no menu (no Reload, no DevTools)`);
const mac = appMenuTemplate('darwin', actions) as MenuItemConstructorOptions[];
assert.ok(Array.isArray(mac));
assert.deepStrictEqual(mac.map((m) => m.role ?? m.label), ['appMenu', 'File', 'editMenu', 'View', 'windowMenu', 'help']);
assert.strictEqual(mac[0].role, 'appMenu');
assert.strictEqual(mac[0].label, MENU_APP_NAME, 'the app menu title is explicit (spec 008 FR-044)');
const flat = (items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => items.flatMap((m) => [m, ...(Array.isArray(m.submenu) ? flat(m.submenu) : [])]);
const all = flat(mac);
const roles = all.map((m) => m.role).filter(Boolean) as string[];
for (const bad of ['reload', 'forceReload', 'toggleDevTools']) assert.ok(!roles.includes(bad), `no ${bad} in the Mac menu`);
const view = mac[3].submenu as MenuItemConstructorOptions[];
assert.deepStrictEqual(view.filter((m) => m.role).map((m) => m.role), ['resetZoom', 'zoomIn', 'zoomOut', 'togglefullscreen'], 'View: zoom and full screen only');
const set = all.find((m) => m.label === 'Settings…') as MenuItemConstructorOptions;
assert.ok(set && set.accelerator === SETTINGS_ACCELERATOR && SETTINGS_ACCELERATOR === 'CommandOrControl+,', 'Settings… ⌘,');
assert.ok((mac[0].submenu as MenuItemConstructorOptions[]).includes(set), 'Settings… is in the app menu');
(set.click as () => void)();
const help = all.find((m) => m.label === HELP_LINK_LABEL) as MenuItemConstructorOptions;
(help.click as () => void)();
assert.deepStrictEqual([settings, repo], [1, 1], 'the menu items call their actions');
assert.ok(roles.includes('quit') && roles.includes('about'), 'About and Quit in the app menu');
// ---- FR-164: File > Add Folder… ⌘O, Add VS Code Workspace… ⇧⌘O, Close Window ⌘W; Quit stays in the app menu ----
{
  const file = mac[1].submenu as MenuItemConstructorOptions[];
  assert.deepStrictEqual(file.map((m) => m.role ?? m.label ?? m.type), [ADD_FOLDER_LABEL, ADD_WORKSPACE_LABEL, NEW_FOLDER_LABEL, 'separator', 'close'], 'File: the two add items, New Folder… (spec 093 FR-001a), then Close Window');
  assert.strictEqual(NEW_FOLDER_LABEL, 'New Folder…');
  assert.strictEqual(file[2].accelerator, undefined, 'New Folder… takes no key');
  assert.strictEqual(file[0].accelerator, 'CommandOrControl+O');
  assert.strictEqual(file[1].accelerator, 'CommandOrControl+Shift+O');
  assert.ok(!file.some((m) => m.role === 'quit'), 'Quit is not duplicated in File on a Mac');
  (file[0].click as () => void)();
  (file[1].click as () => void)();
  (file[2].click as () => void)();
  assert.deepStrictEqual(added, ['folder', 'workspace', 'new'], 'the File items call the add action with their kind');
  // no other accelerator in the menu, and no app key, takes ⌘O or ⇧⌘O
  const accels = all.map((m) => m.accelerator).filter(Boolean);
  assert.strictEqual(new Set(accels).size, accels.length, 'no two menu items share an accelerator');
  assert.ok(![ADD_FOLDER_ACCELERATOR, ADD_WORKSPACE_ACCELERATOR].includes(SETTINGS_ACCELERATOR));
}
{
  const appItems = ((mac[0].submenu ?? []) as MenuItemConstructorOptions[]);
  const labelOf = (role: string) => appItems.find((m) => m.role === role)?.label;
  assert.strictEqual(labelOf('about'), 'About Agent Durbar');
  assert.strictEqual(labelOf('hide'), 'Hide Agent Durbar');
  assert.strictEqual(labelOf('quit'), 'Quit Agent Durbar');
}

// ---- FR-085: window ----
assert.ok(hideOnClose('darwin', false) && !hideOnClose('darwin', true), 'Mac: close hides unless quitting');
assert.ok(!hideOnClose('win32', false) && !hideOnClose('linux', false), 'Windows/Linux: close closes');
assert.ok(disposeOnQuit('darwin') && !disposeOnQuit('win32') && !disposeOnQuit('linux'), 'Mac ends the agents in before-quit; the others in window-all-closed');
assert.deepStrictEqual(windowChrome('darwin'), { titleBarStyle: 'hiddenInset' });
assert.deepStrictEqual(windowChrome('linux'), {});
assert.deepStrictEqual(windowChrome('win32'), {});
assert.ok(shouldBounce(0, 1, false, 'darwin') && !shouldBounce(0, 1, true, 'darwin') && !shouldBounce(2, 1, false, 'darwin'), 'Mac: bounce when the count grows in the background');
assert.ok(!shouldBounce(0, 1, false, 'win32') && !shouldBounce(0, 1, false, 'linux'), 'no bounce elsewhere');
assert.ok(!shouldFlash(0, 1, false, 'darwin'), 'no taskbar flash on a Mac (flashFrame bounces until focused there)');

// ---- wiring (static) ----
const main = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.ts'), 'utf8');
const appIpc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'ipc', 'app.ts'), 'utf8'); // spec 045 FR-060: the badge handler moved out of main.ts
assert.ok(appIpc.includes("app.dock?.bounce('informational')"), 'ipc/app.ts wires: app.dock?.bounce');
for (const f of ['Menu.setApplicationMenu(menu ? Menu.buildFromTemplate(menu) : null)', "toRenderer('menu:settings', null)", 'hideOnClose(process.platform, quitting)', 'quitting = true;', '...windowChrome(process.platform)', "toRenderer('window:fullScreen', true)", 'remoteReleased = true;'])
  assert.ok(main.includes(f), `main.ts wires: ${f}`);
assert.ok(/window-all-closed[\s\S]*process\.platform !== 'darwin'\) app\.quit\(\)/.test(main), 'Windows/Linux still quit when the window closes');
// spec 052 FR-503 (issue #2140 part 2, owner decision 2026-12-01): the smallest supported layout is the window minimum 640x480 at 100 % zoom
const winOpts = /function createWindow\(\)[\s\S]*?new BrowserWindow\(\{([\s\S]*?)\r?\n {2}\}\);/.exec(main)?.[1] ?? '';
assert.ok(/\r?\n\s*minWidth: 640,/.test(winOpts) && /\r?\n\s*minHeight: 480,/.test(winOpts), 'FR-503: the window minimum is 640x480 (minWidth, minHeight)');
// FR-503: zoom is not capped (low-vision users zoom in): no file under src/ (main, preload, renderer, shared, adapters) sets or limits the page zoom.
// The renderer is sandboxed and has no Electron module, but it is scanned too (webFrame, the preload's way in, is named).
const srcFiles = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? srcFiles(path.join(d, e.name)) : /\.(ts|js|mjs|cjs)$/.test(e.name) ? [path.join(d, e.name)] : []));
const zoomSetters = srcFiles(path.join(ROOT, 'src')).filter((f) => /webFrame|setZoomFactor|setZoomLevel|setVisualZoomLevelLimits|setLayoutZoomLevelLimits|zoomFactor\s*:/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f).split(path.sep).join('/'));
assert.ok(srcFiles(path.join(ROOT, 'src', 'main')).length > 50 && srcFiles(path.join(ROOT, 'src', 'preload')).length > 0, 'FR-503: the zoom scan walks src/main and src/preload');
assert.deepStrictEqual(zoomSetters, [], 'FR-503: zoom is not capped or set anywhere in src/');
const preload = fs.readFileSync(path.join(ROOT, 'src', 'preload', 'preload.ts'), 'utf8');
assert.ok(preload.includes("sub<null>('menu:settings'") && preload.includes('platform: process.platform') && preload.includes("'window:fullScreen'"), 'preload exposes onMenuSettings, onFullScreen and platform');
const sim = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sim.ts'), 'utf8');
assert.ok(sim.includes('onMenuSettings:') && sim.includes('onFullScreen:'), 'the simulator bridge has the no-ops');
const app = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
assert.ok(!/\(e\.ctrlKey\|\|e\.metaKey\)/.test(app), 'app.js no longer takes Ctrl or Command on every platform');
assert.ok(!app.includes('On a Mac, Cmd works where Ctrl is shown'), 'the Mac footnote is gone');
assert.ok(app.includes("real.onMenuSettings(()=>window.DurbarScreens.openSettings())"), 'the menu opens Settings');
// FR-164: the menu and Ctrl+O press the same top-bar buttons (one code path); main forwards only the kind
assert.ok(app.includes("real.onMenuAdd(k=>{const b=$(k==='workspace'?'addWs':'addFolder');"), 'File > Add… presses the top-bar button');
assert.ok(/if\(!IS_MAC&&mod&&!e\.altKey&&\(e\.key==='o'/.test(app), 'Ctrl+O / Ctrl+Shift+O in the page on Windows and Linux only (the Mac File menu owns ⌘O)');
assert.ok(main.includes("toRenderer('menu:add', kind)"), 'main forwards File > Add… to the page');
assert.ok(preload.includes("sub<unknown>('menu:add'") && preload.includes("k === 'folder' || k === 'workspace' || k === 'new'"), 'preload passes only the three known kinds');
assert.ok(sim.includes('onMenuAdd:'), 'the simulator bridge has the no-op');
const html = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
assert.ok(html.indexOf('src="keys.js"') > 0 && html.indexOf('src="keys.js"') < html.indexOf('src="app.js"'), 'index.html loads keys.js before app.js');
assert.ok(/'keys\.js'/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'copy-assets.js'), 'utf8')), 'copy-assets.js copies keys.js');
// the Mac title bar rules apply only under html[data-platform="darwin"], so the office geometry on Linux and Windows is unchanged
const css = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
for (const line of css.split('\n').filter((l) => /app-region|padding-left:(max\()?78px/.test(l))) assert.ok(line.startsWith('html[data-platform="darwin"]'), `darwin-only: ${line.slice(0, 80)}`);
// screens.css carries Mac rules too (the Settings title room, issue #1538): each line that names the room (--tl-room or a 78px) starts under the darwin prefix, and the rule itself exists with it
const scss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'screens.css'), 'utf8').replace(/\r\n/g, '\n');
for (const line of scss.split('\n').filter((l) => /tl-room|78px|app-region/.test(l))) assert.ok(line.startsWith('html[data-platform="darwin"]'), `darwin-only (screens.css): ${line.slice(0, 80)}`);
assert.ok(scss.includes('html[data-platform="darwin"]:not([data-fullscreen]) body.panel-open.screen-open #screen:has(.scr-nav) .scr-head{--tl-room:78px;padding-left:max(var(--tl-room),var(--sn-pad))}'), 'the Settings title keeps the traffic-light room on a Mac only, outside full screen');
// an open chat hides the top bar (body.panel-open), so the agent rail's top row and the chat header are the drag areas then (spec 052 FR-215),
// with the same room and no-drag controls (in the header also anything with a tooltip);
// a screen opened over a chat (body.screen-open) also hides the rail, so then the screen's header is; a notice strip shown with a chat open is the first row (FR-138)
const D = 'html[data-platform="darwin"]';
const rules = [
  `${D} :is(.topbar,.rail-top,body.panel-open .ph,body.panel-open .notice-strip,body.panel-open.screen-open .scr-head){-webkit-app-region:drag}`,
  `${D}:not([data-fullscreen]) .rail-top{padding-left:78px}`,
  `${D}:not([data-fullscreen]) .topbar::before{content:"";flex:none;order:-1;width:58px;margin-right:-14px}`, // room on the first row only
  `@media (max-width:1320px){${D}:not([data-fullscreen]) .topbar::before{width:64px;margin-right:-8px}}`,
  `${D} body.panel-open :is(#restoreStrip:not([hidden]),#restoreStrip[hidden]+#awayStrip:not([hidden]),#restoreStrip[hidden]+#awayStrip[hidden]+#crashStrip:not([hidden])){min-height:40px}`, // the first strip clears the 78x40 box
  `${D}:not([data-fullscreen]) body.panel-open .notice-strip{padding-left:78px}`,
  `${D}:not([data-fullscreen]) body.panel-open.screen-open .scr-head{padding-left:max(78px,calc((100% - var(--scr-col))/2 + 24px))}`, // FR-097 alignment kept
  `${D} :is(.topbar,body.panel-open .notice-strip) :is(button,a,input,select,textarea,label,summary,[role="button"],[role="menu"],[role="group"],[tabindex],.more-menu){-webkit-app-region:no-drag}`,
  `${D} :is(body.panel-open.screen-open .scr-head) :is(button,a,input,select,textarea,label,summary,[role="button"],[role="menu"],[role="group"],[tabindex]:not([tabindex="-1"]),.more-menu){-webkit-app-region:no-drag}`,
  `${D} :is(.rail-top,body.panel-open .ph) :is(button,a,input,select,textarea,label,summary,[role="button"],[role="menu"],[role="group"],[tabindex],[title],.more-menu,.grants){-webkit-app-region:no-drag}`,
  `${D} body.panel-open .notice-strip:not([hidden]) ~ .notice-strip{padding-left:20px}`,
  `${D} .notice-strip:not([hidden]) ~ .workspace .rail-top{padding-left:8px}`,
  `${D} .notice-strip:not([hidden]) ~ #screen .scr-head{padding-left:max(24px,calc((100% - var(--scr-col))/2 + 24px))}`,
  `${D} :is(.dlg-ov,#foldersPop,#floorsPop,#defaultsPop,.mode-menu,.more-menu){-webkit-app-region:no-drag}`,
];
for (const rule of rules) assert.ok(css.includes(rule), `Mac title bar rule (FR-085, FR-138): ${rule.slice(0, 90)}`);
assert.ok(!css.includes('scr-head){padding-left:78px}') && !/\.topbar[^{]*\{padding-left:78px/.test(css), 'no flat 78px on the screen header or the whole top bar');
// the selectors the rules name exist in the page
const screensCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'screens.css'), 'utf8');
for (const sel of ['.mode-menu{', '.more-menu{', '#floorsPop{', '#foldersPop{', '#defaultsPop{', '.notice-strip{', '.rail-top{', '.ph{', '.dlg-ov{']) assert.ok(css.includes(sel), `selector exists in styles.css: ${sel}`);
assert.ok(screensCss.includes('.scr-head{'), 'selector exists in screens.css: .scr-head');
for (const id of ['restoreStrip', 'awayStrip', 'crashStrip', 'foldersPop', 'floorsPop', 'defaultsPop']) assert.ok(html.includes(`id="${id}"`), `index.html has #${id}`);
assert.ok(html.indexOf('id="restoreStrip"') < html.indexOf('class="workspace"') && html.indexOf('id="awayStrip"') < html.indexOf('id="screen"') && html.indexOf('class="workspace"') < html.indexOf('id="screen"'), 'notice strips come before .workspace and #screen (the ~ rules need it)');
assert.ok(!/(^|[^-\w])\.strip(-list)?\b/m.test(css), 'the strip is gone (spec 005 FR-190): no rule names it');
assert.ok(css.includes(':root{color-scheme:light}') && css.includes(':root[data-dark]{color-scheme:dark}'), 'color-scheme follows the theme');

// ---- FR-085 (issue #591): double-click on the top bar follows AppleActionOnDoubleClick ----
for (const v of ['Maximize', 'Fill', 'maximize', 'FILL', ' Maximize ', '', undefined, null, 42, 'Zoom', 'something else']) assert.strictEqual(titleDoubleClickAction(v), 'zoom', `double-click "${String(v)}" zooms`);
for (const v of ['Minimize', 'minimize', 'MINIMIZE', ' Minimize\n']) assert.strictEqual(titleDoubleClickAction(v), 'minimize', `double-click "${v}" minimizes`);
for (const v of ['None', 'none', 'NONE']) assert.strictEqual(titleDoubleClickAction(v), 'none', `double-click "${v}" does nothing`);
// the same filter on a real DOM: a screen header's title (h2, tabindex -1) is a bare drag area; other tab stops still block
{
  const { window } = new JSDOM('<div class="scr-head"><h2 id="t" tabindex="-1">Tools</h2><span id="g">gap</span><button id="b">Close</button><span id="z" tabindex="0">x</span></div>');
  const d = window.document, at = (id: string) => d.getElementById(id) as unknown as Element;
  assert.ok(K.shouldSendTitleDoubleClick(at('t')), 'a double-click on a screen title zooms');
  assert.ok(K.shouldSendTitleDoubleClick(at('g')), 'a double-click on a gap in a screen header zooms');
  assert.ok(!K.shouldSendTitleDoubleClick(at('b')), 'a button in a screen header does not zoom');
  assert.ok(!K.shouldSendTitleDoubleClick(at('z')), 'a tabindex=0 element in a screen header does not zoom');
}
assert.ok(preload.includes("ipcRenderer.send('window:titleDoubleClick')"), 'preload sends the title double-click');
// the main handler, with a fake window and a fake system setting
{
  const WC = {};
  const mk = (maximized = false, destroyed = false) => {
    const calls: string[] = [];
    return { calls, win: { webContents: WC, isDestroyed: () => destroyed, isMaximized: () => maximized, maximize: () => calls.push('maximize'), unmaximize: () => calls.push('unmaximize'), minimize: () => calls.push('minimize') } };
  };
  const run = (setting: unknown, o: { platform?: string; maximized?: boolean; destroyed?: boolean; sender?: unknown; now?: number; noWin?: boolean; throws?: boolean } = {}): string[] => {
    const m = mk(o.maximized, o.destroyed);
    handleTitleDoubleClick({ platform: o.platform ?? 'darwin', win: o.noWin ? undefined : m.win, sender: 'sender' in o ? o.sender : WC, getSetting: () => { if (o.throws) throw new Error('no'); return setting; }, now: () => o.now ?? 1e9 });
    return m.calls;
  };
  resetWindowZoom();
  for (const v of ['Maximize', 'Fill', '', undefined, 'weird']) {
    assert.deepStrictEqual(run(v), ['maximize'], `"${String(v)}": a window that is not maximized is maximized`);
    assert.deepStrictEqual(run(v, { maximized: true }), ['unmaximize'], `"${String(v)}": a maximized window is restored`);
  }
  assert.deepStrictEqual(run('Minimize'), ['minimize']);
  assert.deepStrictEqual(run('Minimize', { maximized: true }), ['minimize']);
  assert.deepStrictEqual(run('None'), []);
  assert.deepStrictEqual(run('None', { maximized: true }), []);
  assert.deepStrictEqual(run('Minimize', { throws: false, platform: 'win32' }), [], 'Windows: nothing');
  assert.deepStrictEqual(run('Maximize', { platform: 'linux' }), [], 'Linux: nothing');
  assert.deepStrictEqual(run('Maximize', { destroyed: true }), [], 'a destroyed window: nothing');
  assert.deepStrictEqual(run('Maximize', { noWin: true }), [], 'no window: nothing');
  assert.deepStrictEqual(run('Maximize', { sender: {} }), [], 'another sender: nothing');
  assert.deepStrictEqual(run('Minimize', { sender: undefined }), [], 'no sender: nothing');
  assert.deepStrictEqual(run('x', { throws: true }), ['maximize'], 'an unreadable setting zooms');
  // the system zoomed on the same double-click: our message must not undo it
  noteWindowZoom(5000);
  assert.deepStrictEqual(run('Maximize', { now: 5000 + NATIVE_ZOOM_WINDOW_MS - 1 }), [], 'a zoom just happened: ignored');
  assert.deepStrictEqual(run('Maximize', { now: 5000 + NATIVE_ZOOM_WINDOW_MS }), ['maximize'], 'later: acts');
  noteWindowZoom(5000);
  assert.deepStrictEqual(run('Minimize', { now: 5001 }), ['minimize'], 'minimize is not a zoom: not held back');
  resetWindowZoom();
}
// the page's filter, on a fake element tree: closest(selector) matches when a node on the way up carries one of the selector's parts
{
  type N = { tags: string[]; parent?: N; closest(sel: string): N | null };
  const node = (tags: string[], parent?: N): N => {
    const n: N = { tags, parent, closest(sel: string) { const parts = sel.split(','); for (let c: N | undefined = n; c; c = c.parent) if (c.tags.some((t) => parts.includes(t))) return c; return null; } };
    return n;
  };
  const should = (n: N | null): boolean => K.shouldSendTitleDoubleClick(n);
  const topbar = node(['.topbar']), rail = node(['.rail-top']), ph = node(['.ph']), notice = node(['.notice-strip']), head = node(['.scr-head']);
  assert.ok(should(topbar) && should(rail) && should(ph) && should(notice) && should(head), 'a bare drag area sends (FR-215: the rail\'s top row and the chat header too)');
  assert.ok(!should(node(['.ph [title]'], ph)) && !should(node(['span'], node(['.ph [title]'], ph))), 'a tooltip in the chat header is no-drag: nothing');
  assert.ok(!should(node(['.grants'], ph)), 'the session grants: nothing');
  assert.ok(should(node(['span'], topbar)) && should(node(['div'], node(['div'], head))), 'plain text inside a drag area sends');
  for (const c of ['button', 'a', 'input', 'select', 'textarea', 'label', 'summary', '[role="button"]', '[role="menu"]', '[role="group"]', '[tabindex]:not([tabindex="-1"])', '.more-menu', '[data-id]']) {
    assert.ok(!should(node([c], topbar)), `a double-click on ${c} sends nothing`);
    assert.ok(!should(node(['svg'], node([c], topbar))), `a double-click inside ${c} sends nothing`);
  }
  // spec 052 FR-085 (issue 1659): only a tabindex in the Tab order is a control; a screen title's tabindex -1 (a focus target) is not one
  const keysSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'keys.js'), 'utf8').replace(/\r\n/g, '\n');
  const controls = (keysSrc.match(/var TITLE_CONTROLS='([^']*)'/) || [])[1] || '';
  assert.ok(controls.split(',').includes('[tabindex]:not([tabindex="-1"])') && !controls.split(',').includes('[tabindex]'), 'the filter counts a tabindex as a control only in the Tab order (a screen title with tabindex -1 sends)');
  assert.ok(!should(node(['.rail-list'])) && !should(node(['button'], node(['.rail-list']))), 'the agent list (not a drag area) sends nothing');
  assert.ok(!should(node(['div'])), 'outside every drag area: nothing');
  assert.ok(!should(null) && !K.shouldSendTitleDoubleClick({}), 'no element: nothing');
}
assert.ok(preload.includes("ipcRenderer.send('window:titleDoubleClick')"), 'preload sends the title double-click');
assert.ok(/platform==='darwin'&&window\.agentDurbar\.titleDoubleClick\)document\.addEventListener\('dblclick',e=>\{\s*if\(KEYS\.shouldSendTitleDoubleClick\(e\.target\)\)/.test(app), 'the page sends it only on a Mac, through the filter');
assert.ok(/handleTitleDoubleClick\(\{[\s\S]*?process\.platform[\s\S]*?liveWin\(\)[\s\S]*?e\.sender[\s\S]*?AppleActionOnDoubleClick/.test(appIpc), 'main hands the handler the platform, the live window, the sender and the system setting');
assert.ok(/w\.on\('maximize', \(\) => noteWindowZoom/.test(main) && /w\.on\('unmaximize', \(\) => noteWindowZoom/.test(main), 'main notes the system\'s own zoom');

// spec 070, the owner's pick 2026-11-01: text is not thinned on macOS; one rule, on body
{
  const css = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  assert.deepStrictEqual(css.match(/-webkit-font-smoothing:\s*[\w-]+/g), ['-webkit-font-smoothing:auto'], 'font smoothing is auto, once');
}

console.log('macos tests passed');
