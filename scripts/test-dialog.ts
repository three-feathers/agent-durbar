/** Confirmation dialog keyboard contract (jsdom, no credits): `npm run test:dialog`. See specs/003 FR-033 (issue #25).
 *  The real-browser version (real key events in the simulator) is `npm run check:ui -- --only check-dialog-focus`. */
import * as assert from 'assert';
import * as path from 'path';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: any } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const root = path.join(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const create = require(path.join(root, 'src', 'renderer', 'dialog.js')) as (doc: Document) => (o: unknown) => Promise<{ value: string; checked: boolean } | null>;

const setup = () => {
  const { window } = new JSDOM('<!doctype html><body><button id="before">before</button><button id="modeChip">chip</button><button id="after">after</button></body>');
  const doc = window.document as Document;
  const ask = create(doc);
  const chip = doc.getElementById('modeChip') as HTMLElement;
  const key = (k: string, shift = false): boolean => {
    const e = new window.KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true });
    (doc.activeElement || doc.body).dispatchEvent(e);
    return e.defaultPrevented;
  };
  const dlg = () => doc.getElementById('modeDlg');
  const btn = (label: string) => Array.from(doc.querySelectorAll('#modeDlg .btn')).find((b) => b.textContent === label) as HTMLElement;
  const inDlg = () => !!dlg() && dlg()!.contains(doc.activeElement);
  const opts = (extra: object = {}) => ({
    title: 'Allow all for Ada?', body: 'Everything runs without asking.', returnFocus: chip, ...extra,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Allow all', value: 'ok', cls: 'primary warn' }],
  });
  return { window, doc, ask, chip, key, dlg, btn, inDlg, opts };
};

(async () => {
  // opens with focus inside (the old bug: the caller focused the chip behind the dialog right after); spec 052 FR-036: a destructive
  // confirmation (primary warn/danger) starts on Cancel, so Enter never confirms it unread
  {
    const t = setup(); t.chip.focus();
    const p = t.ask(t.opts());
    assert.ok(t.inDlg(), 'focus is inside the dialog when it opens');
    assert.strictEqual(t.doc.activeElement, t.btn('Cancel'), 'a destructive confirmation starts on Cancel');
    // a stray focus() on the control behind the dialog (what changeMode used to do) is undone
    t.chip.focus();
    assert.ok(t.inDlg(), 'focus cannot be moved to the control behind the dialog');
    t.doc.getElementById('after')!.focus();
    assert.ok(t.inDlg(), 'nor to any other control behind it');
    // Escape closes it from the keyboard: cancels (null), never confirms, and focus goes back to the chip
    t.key('Escape');
    assert.strictEqual(await p, null, 'Escape cancels (null), it does not confirm');
    assert.strictEqual(t.dlg(), null, 'dialog removed');
    assert.strictEqual(t.doc.activeElement, t.chip, 'focus returns to the chip');
  }
  // spec 033 (Rename floor): an input can start filled in and focused; the result carries its text
  {
    const t = setup(); t.chip.focus();
    const p = t.ask(t.opts({ input: { label: 'Name', value: 'Client A', max: 40, focus: true } }));
    const inp = t.doc.getElementById('mdIn') as HTMLInputElement;
    assert.strictEqual(inp.value, 'Client A', 'prefilled');
    assert.strictEqual(inp.maxLength, 40);
    assert.strictEqual(t.doc.activeElement, inp, 'focus starts in the field');
    inp.value = 'Client B';
    t.btn('Allow all').click();
    const r = (await p) as unknown as { value: string; text: string };
    assert.strictEqual(r.text, 'Client B');
    // without focus: true the first button is focused: Cancel for a destructive confirmation (FR-036); a plain primary keeps it
    const t2 = setup(); t2.chip.focus();
    const p2 = t2.ask(t2.opts({ input: { label: 'Focus' } }));
    assert.strictEqual(t2.doc.activeElement, t2.btn('Cancel'));
    assert.strictEqual((t2.doc.getElementById('mdIn') as HTMLInputElement).value, '', 'no value: empty');
    t2.key('Escape');
    assert.strictEqual(await p2, null);
    const t3 = setup(); t3.chip.focus();
    const p3 = t3.ask({ ...t3.opts(), buttons: [{ label: 'Cancel', value: null }, { label: 'Allow all', value: 'ok', cls: 'primary' }] });
    assert.strictEqual(t3.doc.activeElement, t3.btn('Allow all'), 'a plain primary keeps the focus');
    t3.key('Escape'); assert.strictEqual(await p3, null);
  }
  // Escape also works when focus slipped to <body> (click on the backdrop's blank area), and when the chip was the opener by default
  {
    const t = setup(); t.chip.focus();
    const p = t.ask(t.opts({ returnFocus: undefined }));
    (t.doc.activeElement as HTMLElement).blur(); // focus -> body
    t.key('Escape');
    assert.strictEqual(await p, null);
    assert.strictEqual(t.doc.activeElement, t.chip, 'default return target is the element focused when it opened');
  }
  // Tab and Shift+Tab are trapped (wrap at the ends); in between the browser moves focus inside the dialog
  {
    const t = setup(); t.chip.focus();
    const p = t.ask(t.opts({ check: { label: 'Also approve 2 requests', checked: true } }));
    const order = Array.from(t.doc.querySelectorAll('#modeDlg input, #modeDlg .btn')) as HTMLElement[]; // checkbox, Cancel, Allow all
    assert.strictEqual(order.length, 3);
    order[2].focus(); assert.ok(t.key('Tab'), 'Tab on the last control is handled'); assert.strictEqual(t.doc.activeElement, order[0], 'wraps to the first');
    order[0].focus(); assert.ok(t.key('Tab', true), 'Shift+Tab on the first control is handled'); assert.strictEqual(t.doc.activeElement, order[2], 'wraps to the last');
    order[1].focus(); assert.ok(!t.key('Tab'), 'Tab in the middle is left to the browser (stays in the dialog)'); assert.ok(t.inDlg());
    t.key('Escape'); await p;
  }
  // confirming is explicit: only activating Allow all resolves a value; Escape, Cancel, backdrop never do
  {
    const t = setup(); t.chip.focus();
    let p = t.ask(t.opts({ check: { label: 'Also approve 2 requests', checked: true } }));
    t.btn('Cancel').click();
    assert.strictEqual(await p, null, 'Cancel -> null'); assert.strictEqual(t.doc.activeElement, t.chip, 'focus back on the chip after Cancel');
    p = t.ask(t.opts());
    t.dlg()!.click(); // backdrop
    assert.strictEqual(await p, null, 'backdrop click -> null'); assert.strictEqual(t.doc.activeElement, t.chip);
    p = t.ask(t.opts({ check: { label: 'Also approve 2 requests', checked: true } }));
    (t.doc.getElementById('mdChk') as HTMLInputElement).checked = false;
    t.btn('Allow all').click();
    assert.deepStrictEqual(await p, { value: 'ok', checked: false }, 'Allow all needs the explicit click and reports the checkbox');
    assert.strictEqual(t.doc.activeElement, t.chip, 'focus back on the chip after confirming');
    for (const k of ['Enter', ' ', 'Tab']) { // no key handler may confirm by itself
      p = t.ask(t.opts()); let settled = false; void p.then(() => { settled = true; });
      t.key(k); await Promise.resolve();
      assert.ok(!settled, `key ${JSON.stringify(k)} does not close/confirm the dialog`);
      t.key('Escape'); await p;
    }
  }
  // listeners are removed on close (a later Escape / focus change does nothing), and a second dialog replaces the first
  {
    const t = setup(); t.chip.focus();
    const p = t.ask(t.opts()); t.key('Escape'); await p;
    t.doc.getElementById('after')!.focus();
    assert.strictEqual(t.doc.activeElement, t.doc.getElementById('after'), 'focus is free again after the dialog closed');
    const p1 = t.ask(t.opts()); const p2 = t.ask(t.opts());
    assert.strictEqual(t.doc.querySelectorAll('#modeDlg').length, 1, 'only one dialog at a time');
    t.key('Escape'); assert.strictEqual(await p2, null); void p1;
  }
  // spec 030: a short list under the body and an optional text input; everything is text, never HTML
  {
    const t = setup(); t.chip.focus();
    const p = t.ask(t.opts({ lines: ['Deep costs 2× more <b>x</b>', 'Second line'], input: { label: 'Focus (optional)', placeholder: 'e.g. keep the API notes', max: 10 } }));
    const items = Array.from(t.doc.querySelectorAll('#modeDlg .dlist li'));
    assert.deepStrictEqual(items.map((li) => li.textContent), ['Deep costs 2× more <b>x</b>', 'Second line']);
    assert.strictEqual(t.doc.querySelectorAll('#modeDlg .dlist b').length, 0, 'lines are text, not HTML');
    const inp = t.doc.getElementById('mdIn') as HTMLInputElement;
    assert.strictEqual(inp.maxLength, 10);
    inp.value = 'keep notes';
    const order = Array.from(t.doc.querySelectorAll('#modeDlg input, #modeDlg .btn')) as HTMLElement[]; // input, Cancel, Allow all
    assert.strictEqual(order.length, 3);
    order[2].focus(); assert.ok(t.key('Tab'), 'Tab wraps over the input too'); assert.strictEqual(t.doc.activeElement, order[0]);
    t.btn('Allow all').click();
    assert.deepStrictEqual(await p, { value: 'ok', checked: false, text: 'keep notes' });
  }
  // spec 059 FR-004: Enter in the field saves (submitOnEnter), a failing check keeps the dialog open with the reason under the field, Escape cancels
  {
    const t = setup(); t.chip.focus();
    const opts = (check?: (v: string) => string) => ({ ...t.opts({ title: 'Rename session', input: { label: 'Name', value: 'Old', max: 60, focus: true, submitOnEnter: true, ...(check ? { check } : {}) } }), buttons: [{ label: 'Cancel', value: null }, { label: 'Rename', value: 'ok', cls: 'primary' }] });
    const p = t.ask(opts((v) => (v.includes('!') ? 'Remove control or hidden characters.' : '')));
    const inp = t.doc.getElementById('mdIn') as HTMLInputElement;
    assert.strictEqual(t.doc.activeElement, inp);
    assert.strictEqual((t.doc.getElementById('mdErr') as HTMLElement).hidden, true, 'no error at first');
    inp.value = 'bad!';
    t.key('Enter');
    assert.ok(t.dlg(), 'a refused name keeps the dialog open');
    const er = t.doc.getElementById('mdErr') as HTMLElement;
    assert.strictEqual(er.hidden, false);
    assert.strictEqual(er.textContent, 'Remove control or hidden characters.');
    assert.strictEqual(er.getAttribute('role'), 'alert');
    assert.strictEqual(inp.getAttribute('aria-describedby'), 'mdErr');
    assert.strictEqual(t.doc.activeElement, inp, 'focus stays in the field');
    inp.value = 'Good';
    t.key('Enter');
    assert.deepStrictEqual(await p, { value: 'ok', checked: false, text: 'Good' }, 'Enter in the field presses the primary button');
    assert.strictEqual(t.doc.activeElement, t.chip, 'focus returns to the opener');
    // without the option, Enter in the field does nothing (as before)
    const q = t.ask(t.opts({ input: { label: 'Name', value: 'x' } }));
    t.key('Enter');
    assert.ok(t.dlg(), 'no submitOnEnter: still open');
    t.key('Escape'); assert.strictEqual(await q, null);
    // Escape cancels without running the check; Cancel never checks
    let ran = 0;
    const r = t.ask(opts(() => (ran++, 'x')));
    t.btn('Cancel').click();
    assert.strictEqual(await r, null); assert.strictEqual(ran, 0);
    // an empty field is allowed through (a reset) when the check says ''
    const u = t.ask(opts(() => ''));
    (t.doc.getElementById('mdIn') as HTMLInputElement).value = '';
    t.key('Enter');
    assert.deepStrictEqual(await u, { value: 'ok', checked: false, text: '' });
  }
  // spec 064 FR-002: a multiline input, a pick list with disabled lines, and `need` (primary disabled until a text and N picks)
  {
    const t = setup();
    const p = t.ask({
      title: 'Send to several sessions', body: 'Choose', returnFocus: t.chip,
      input: { label: 'Message', multiline: true, max: 4000, focus: true },
      picks: [{ label: 'Ada · api', value: 'a1' }, { label: 'Kenji · web', note: 'busy', value: 'a2', disabled: true }, { label: 'Lena · <b>x</b>', value: 'a3' }],
      need: { text: true, picks: 1, label: (n: number) => (n ? `Send to ${n} session${n === 1 ? '' : 's'}` : 'Send') },
      buttons: [{ label: 'Cancel', value: null }, { label: 'Send', value: 'send', cls: 'primary' }],
    });
    const ta = t.doc.getElementById('mdIn') as HTMLTextAreaElement;
    assert.strictEqual(ta.tagName, 'TEXTAREA', 'multiline input is a textarea');
    assert.strictEqual(t.doc.activeElement, ta, 'focus starts in the message');
    const cbs = Array.from(t.doc.querySelectorAll('#mdP input')) as HTMLInputElement[];
    assert.strictEqual(cbs.length, 3);
    assert.ok(cbs[1].disabled && !cbs[1].checked, 'a busy session cannot be picked');
    assert.strictEqual(t.doc.querySelectorAll('#mdP b').length, 0, 'labels are text, not HTML');
    const primary = t.doc.querySelector('#modeDlg .btn.primary') as HTMLButtonElement;
    assert.ok(primary.disabled && primary.textContent === 'Send', 'disabled with no text and no pick');
    ta.value = 'pull main and run the tests'; ta.dispatchEvent(new t.window.Event('input', { bubbles: true }));
    assert.ok(primary.disabled, 'still disabled with no pick');
    cbs[0].checked = true; cbs[0].dispatchEvent(new t.window.Event('change', { bubbles: true }));
    cbs[2].checked = true; cbs[2].dispatchEvent(new t.window.Event('change', { bubbles: true }));
    assert.ok(!primary.disabled && String(primary.textContent as string) === 'Send to 2 sessions', 'enabled, and it names the count');
    ta.value = '   '; ta.dispatchEvent(new t.window.Event('input', { bubbles: true }));
    assert.ok(primary.disabled, 'blank text disables it again');
    primary.click();
    assert.ok(t.dlg(), 'a disabled primary button does nothing');
    ta.value = 'go'; ta.dispatchEvent(new t.window.Event('input', { bubbles: true }));
    primary.click();
    assert.deepStrictEqual(await p, { value: 'send', checked: false, text: 'go', picked: ['a1', 'a3'] });
    // Enter in a multiline textarea never submits (it is a new line)
    const q = t.ask({ title: 'T', body: 'b', returnFocus: t.chip, input: { label: 'Message', multiline: true, focus: true, submitOnEnter: true }, buttons: [{ label: 'Cancel', value: null }, { label: 'Send', value: 'send', cls: 'primary' }] });
    (t.doc.getElementById('mdIn') as HTMLTextAreaElement).value = 'hello';
    t.key('Enter');
    assert.ok(t.dlg(), 'Enter in a textarea does not submit');
    t.key('Escape'); assert.strictEqual(await q, null);
    // submitOnEnter with an unmet `need` does not confirm
    const r = t.ask({ title: 'T', body: 'b', returnFocus: t.chip, input: { label: 'Name', focus: true, submitOnEnter: true }, picks: [{ label: 'Ada', value: 'a1' }], need: { text: true, picks: 1 }, buttons: [{ label: 'Cancel', value: null }, { label: 'Send', value: 'send', cls: 'primary' }] });
    (t.doc.getElementById('mdIn') as HTMLInputElement).value = 'text';
    t.key('Enter');
    assert.ok(t.dlg(), 'Enter does not press a primary button that `need` keeps disabled');
    t.key('Escape'); assert.strictEqual(await r, null);
  }
  // spec 052 FR-237: a popup closes only on a press that starts (and, for a backdrop, ends) outside it
  {
    type Press = { down: unknown; up: unknown } | null;
    const D = create as unknown as {
      trackPress: (d: Document) => void; pressOf: (e: Event) => Press;
      isBackdropClick: (e: Event, ov: Element) => boolean; isOutsideClick: (e: Event, roots: Element[]) => boolean;
    };
    const { window } = new JSDOM('<!doctype html><body><div id="ov"><div class="dlg"><input id="f"></div></div><div id="pop"><input id="pf"></div><button id="out">out</button></body>');
    const doc = window.document as Document;
    D.trackPress(doc);
    const $ = (id: string) => doc.getElementById(id) as HTMLElement;
    const ov = $('ov'), f = $('f'), pop = $('pop'), pf = $('pf'), out = $('out');
    const stamp = (e: Event, t?: number) => { if (t !== undefined) Object.defineProperty(e, 'timeStamp', { value: t }); return e; };
    let now = 1e6; /* every event gets an explicit time, so the 1 s rule is tested without waiting */
    const mouse = (type: string, el: HTMLElement, button = 0, t = (now += 10)) => el.dispatchEvent(stamp(new window.MouseEvent(type, { bubbles: true, button }), t));
    const press = (down: HTMLElement, up: HTMLElement, button = 0) => { mouse('mousedown', down, button); mouse('mouseup', up, button); };
    const click = (el: HTMLElement, t = now + 5) => { const e = stamp(new window.MouseEvent('click', { bubbles: true }), t); el.dispatchEvent(e); return e; };
    // the bug: a drag from the field that ends on the backdrop sends its click to the backdrop; it does not close
    press(f, ov); assert.strictEqual(D.isBackdropClick(click(ov), ov), false, 'a drag from the field ending on the backdrop is not a backdrop click');
    // a press and release on the backdrop closes
    press(ov, ov); assert.strictEqual(D.isBackdropClick(click(ov), ov), true, 'a click on the backdrop is a backdrop click');
    // a press on the backdrop released inside the dialog (its click also goes to the backdrop) does not close
    press(ov, f); assert.strictEqual(D.isBackdropClick(click(ov), ov), false, 'a press on the backdrop released in the dialog is not a backdrop click');
    // a click more than 1 s after the last release has no press: judged by its target (a keyboard or script click on the backdrop)
    press(f, f); assert.strictEqual(D.isBackdropClick(click(ov, now + 1500), ov), true, 'a stale press is ignored: the click on the backdrop closes');
    // a new press whose release never came (it ended outside the window) clears the old release: the click is judged by its target
    press(f, f); mouse('mousedown', ov); assert.strictEqual(D.pressOf(click(ov)), null, 'a press with no release yet has no press record');
    assert.strictEqual(D.isBackdropClick(click(ov), ov), true, 'so a click on the backdrop then is judged by its target');
    // only the primary button counts: a right-button press in the field does not replace the backdrop press
    press(ov, ov); press(f, f, 2); assert.strictEqual(D.isBackdropClick(click(ov), ov), true, 'a secondary-button press is not recorded');
    // isOutsideClick: a drag from the popover's field that ends outside keeps it; a press outside closes it
    press(pf, out); assert.strictEqual(D.isOutsideClick(click(doc.body), [pop]), false, 'a drag from the popover field ending outside is not outside');
    press(out, out); assert.strictEqual(D.isOutsideClick(click(out), [pop]), true, 'a click outside is outside');
    // a keyboard or script click inside the popover (no fresh press) is not outside
    press(out, out); assert.strictEqual(D.isOutsideClick(click(pf, now + 5000), [pop]), false, 'a keyboard click inside the popover is not outside');
    assert.strictEqual(D.isOutsideClick(click(out, now + 5000), [pop]), true, 'a keyboard click outside is outside');
    // askDialog: the drag that ends on the backdrop keeps the dialog; a press and release there closes it
    const t = setup(); t.chip.focus();
    (create as unknown as { trackPress: (d: Document) => void }).trackPress(t.doc);
    const p = t.ask(t.opts({ input: { label: 'Name', value: 'Client A', focus: true, select: true } }));
    const inp = t.doc.getElementById('mdIn') as HTMLInputElement, dov = t.dlg() as HTMLElement;
    const tm = (type: string, el: HTMLElement) => el.dispatchEvent(stamp(new t.window.MouseEvent(type, { bubbles: true, button: 0 }), (now += 10)));
    tm('mousedown', inp); tm('mouseup', dov); dov.dispatchEvent(stamp(new t.window.MouseEvent('click', { bubbles: true }), now + 5));
    assert.ok(t.dlg(), 'askDialog stays open after a drag from its field that ends on the backdrop');
    // the focus trap: a stray focus behind the dialog goes back to the field, with its selection
    inp.focus(); inp.setSelectionRange(2, 6); t.chip.focus();
    assert.strictEqual(t.doc.activeElement, inp, 'a stray focus comes back to the field that had it');
    assert.deepStrictEqual([inp.selectionStart, inp.selectionEnd], [2, 6], 'with its selection');
    // the field that last had the focus was removed: the focus goes to a control that is still in the dialog
    inp.parentNode!.removeChild(inp); t.chip.focus();
    assert.ok(t.inDlg(), 'a removed last-focused control: the focus still goes into the dialog');
    tm('mousedown', dov); tm('mouseup', dov); dov.dispatchEvent(stamp(new t.window.MouseEvent('click', { bubbles: true }), now + 5));
    assert.strictEqual(await p, null, 'a press and release on the backdrop closes it');
  }
  // role 'dialog' with `describe: true` keeps aria-describedby (the read-only Sent first viewer, spec 114 T017); without it the description goes (above)
  {
    const t = setup();
    const p = t.ask({ title: 'Sent first: rules', body: 'This is what the agent read first.', role: 'dialog', describe: true, buttons: [{ label: 'Close', value: null, cls: 'primary' }] });
    const box = t.doc.querySelector('#modeDlg .dlg') as HTMLElement;
    assert.strictEqual(box.getAttribute('role'), 'dialog', 'the viewer is a dialog'); assert.strictEqual(box.getAttribute('aria-describedby'), 'mdB mdL', 'and keeps its description'); assert.strictEqual(box.getAttribute('aria-labelledby'), 'mdT', 'named by its title');
    t.btn('Close').click(); await p;
  }
  // spec 052 FR-239, FR-240 (the Auto-follow notice): overlayClass, role 'dialog' with a label, and auto(close) for a dialog that closes by itself
  {
    const t = setup(); t.chip.focus();
    let stops = 0, closeIt: ((v: string) => void) | null = null, seenEl: unknown = null;
    const p = t.ask({ title: 'Ada is working on this', body: 'Taking you to the office.', returnFocus: t.chip, overlayClass: 'af-notice  x2', role: 'dialog', label: 'Auto-follow',
      buttons: [{ label: 'Stay here', value: null, cls: 'primary' }], auto: (close: (v: string) => void, el: unknown) => { closeIt = close; seenEl = el; return () => { stops++; }; } });
    const box = t.doc.querySelector('#modeDlg .dlg') as HTMLElement;
    assert.ok(t.dlg()!.classList.contains('af-notice') && t.dlg()!.classList.contains('x2') && t.dlg()!.classList.contains('dlg-ov'), 'overlayClass adds its classes to the backdrop, which keeps dlg-ov');
    assert.strictEqual(box.getAttribute('role'), 'dialog', "role 'dialog' replaces alertdialog");
    assert.strictEqual(box.getAttribute('aria-label'), 'Auto-follow', 'the label names it');
    assert.strictEqual(box.getAttribute('aria-labelledby'), null, 'no labelledby with a label');
    assert.strictEqual(box.getAttribute('aria-describedby'), null, 'no describedby: the caller announces the text once');
    assert.strictEqual(box.getAttribute('aria-modal'), 'true', 'still modal');
    assert.strictEqual(seenEl, t.dlg(), 'auto gets the dialog element, once it is in the page');
    assert.strictEqual(t.doc.activeElement, t.btn('Stay here'), 'focus starts on the only (cancel) button');
    closeIt!('go');
    assert.deepStrictEqual(await p, { value: 'go' }, 'close(value) resolves {value}');
    assert.strictEqual(t.dlg(), null, 'and removes the dialog');
    assert.strictEqual(stops, 1, 'the cleanup ran once');
    assert.strictEqual(t.doc.activeElement, t.chip, 'focus goes back as for a button');
    closeIt!('again');
    assert.strictEqual(stops, 1, 'a second close does nothing');
  }
  // the cleanup also runs on Escape and on the button; without the new options nothing changes
  {
    for (const how of ['Escape', 'button']) {
      const t = setup(); t.chip.focus();
      let stops = 0;
      const p = t.ask({ ...t.opts(), auto: () => () => { stops++; } });
      if (how === 'Escape') t.key('Escape'); else t.btn('Cancel').click();
      assert.strictEqual(await p, null, how + ' cancels');
      assert.strictEqual(stops, 1, how + ': the cleanup ran');
    }
    const t = setup();
    const p = t.ask(t.opts());
    const box = t.doc.querySelector('#modeDlg .dlg') as HTMLElement;
    assert.strictEqual(box.getAttribute('role'), 'alertdialog', 'default role unchanged');
    assert.strictEqual(box.getAttribute('aria-describedby'), 'mdB mdL', 'default describedby unchanged');
    assert.strictEqual(t.dlg()!.className, 'dlg-ov', 'default backdrop class unchanged');
    t.key('Escape'); await p;
  }
  // spec 052 FR-239 (review on #1414): a dialog that another one replaced does not pull the focus out of the new one when it closes;
  // FR-238: the title and body are text, never markup (a hostile agent name)
  {
    const t = setup(); t.chip.focus();
    let closeA: ((v: string | null) => void) | null = null;
    const hostile = '<img src=x onerror="window.__pwn=1"> "q" & \u202eevil\u200b';
    const pa = t.ask({ title: hostile, body: hostile, returnFocus: t.chip, buttons: [{ label: 'Stay here', value: null, cls: 'primary' }], auto: (close: (v: string | null) => void) => { closeA = close; } });
    assert.strictEqual(t.doc.querySelector('#modeDlg img'), null, 'a name with markup makes no element');
    assert.strictEqual(t.doc.getElementById('mdT')!.textContent, hostile, 'the title shows it as text');
    assert.strictEqual(t.doc.getElementById('mdB')!.textContent, hostile, 'the body too');
    const pb = t.ask(t.opts()); // replaces the first (same id)
    const inB = t.doc.activeElement;
    let chipFocus = 0; t.chip.addEventListener('focus', () => { chipFocus++; });
    assert.ok(t.inDlg() && inB !== t.chip, 'the new dialog has the focus');
    closeA!(null);
    assert.deepStrictEqual(await pa, { value: null }, 'the replaced dialog resolves');
    assert.strictEqual(t.doc.activeElement, inB, 'and leaves the focus in the new dialog');
    assert.strictEqual(chipFocus, 0, 'the focus never went back to the opener behind the new dialog, not even for a moment');
    t.key('Escape'); await pb;
    assert.strictEqual(t.doc.activeElement, t.chip, 'the new one still returns the focus when it closes');
  }
  console.log('dialog tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
