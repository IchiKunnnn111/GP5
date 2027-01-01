// Controller page: the M-VAVE Chocolate Plus drawn as hardware. Choose what each footswitch does on Frost (a ready-made
// function, two functions on a short and a long press, or lists of commands: effects on/off, scenes, any control of
// any effect, presets, raw MIDI), write it into the controller (it keeps the setup when plugged straight into the GP-5
// by its USB HOST port), watch each press light its switch and, while both are on this computer, pass the presses on
// to the GP-5.
import { CHOC, SWITCH_MIDI_BYTES, SWITCH_NAMES, SINGLE, ALTERNATE, HOLD, REPEAT, SHORT_LONG, KINDS, QUICK, QUICK_DEFAULTS, quickSetup, recognize, toMessage, setupOfRecord, recordOfSetup, parseRecord, buildRecord, describe, switchFor, recordAddress, recordAddress010, checkMidiPrefix010, pedalValue, usesRawValues, choiceValue, ChocolateLink, SimulatedChocolate, GESTURE_KINDS, gestureRecord, gesturesOf, actionOfQuick, describeAction, PairGate } from './chocolate.js?v=1.21.24';
import { hexToLed, ledToHex, rgbaToRgb565BE, renderWallpaperPreview, buildWallpaperBin, BOOTSCREEN } from './wallpaper.js?v=1.21.24';
import { loadCatalog, formatValue } from './live.js?v=1.21.24';
import { Tour } from './tour.js?v=1.21.24';
import { keepName } from './i18n.js?v=1.21.24';

// Pairs offered on this page (p: footswitches p and p+1 together). The Chocolate Plus keeps A+B and C+D for itself (its
// E and F keys, which change its group) and sends nothing for them, so only B+C reaches Frost.
const PAIRS = [1];
const PORT = /FootCtrl|Chocolate/i, GP5 = /GP-5|Open FW|Frost|OpenGP5/i;
// Some Chocolate Plus controllers expose their USB chipset name on macOS.
// Only accept the observed alias pair, then verify its protocol identity
// before reading or enabling any writes.
const sincoPort = p => /^SINCO$/i.test(p.name?.trim()) && /^Jieli Technology$/i.test(p.manufacturer?.trim());
export function findChocolatePorts(access) {
  const connected = ports => [...ports.values()].filter(p => p.state === 'connected');
  const inputs = connected(access.inputs), outputs = connected(access.outputs);
  const namedIn = inputs.filter(p => PORT.test(p.name)), namedOut = outputs.filter(p => PORT.test(p.name));
  const aliasIn = inputs.filter(sincoPort), aliasOut = outputs.filter(sincoPort);
  const ambiguous = () => { throw new Error('Multiple Chocolate Plus MIDI ports found. Disconnect other controllers and try again.'); };
  if (namedIn.length || namedOut.length) {
    if (namedIn.length > 1 || namedOut.length > 1 || aliasIn.length || aliasOut.length) ambiguous();
    if (namedIn.length === 1 && namedOut.length === 1) return { inp: namedIn[0], out: namedOut[0], alias: false };
  } else {
    if (aliasIn.length > 1 || aliasOut.length > 1) ambiguous();
    if (aliasIn.length === 1 && aliasOut.length === 1) return { inp: aliasIn[0], out: aliasOut[0], alias: true };
  }
  return null;
}

const pad2 = i => String(i).padStart(2, '0');
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const STATUS = [0xc0, 0xb0, 0x90, 0x80];                         // PC, CC, note on, note off
const raw = m => m.type === 0 ? [STATUS[0] | (m.channel - 1), m.d1] : [STATUS[m.type] | (m.channel - 1), m.d1, m.d2];
const QUICK_LABELS = { prev: 'Previous preset', next: 'Next preset', tap: 'Tap tempo', tuner: 'Tuner on/off', bypass: 'Bypass all on/off', block: 'Effect on/off', param: 'Change a control of an effect', scene: 'Scene (several effects at once)', preset: 'Load a preset', prevpart: 'Previous song part', nextpart: 'Next song part', prevsong: 'Previous song', nextsong: 'Next song', song: 'Go to a song', shortlong: 'Two functions: short and long press', custom: 'Custom: lists of commands' };
const GESTURE_LABELS = { none: 'Nothing', prev: 'Previous preset', next: 'Next preset', tap: 'Tap tempo', tuner: 'Tuner', bypass: 'Bypass all', block: 'Effect on/off', ctl: 'CTL effects of the preset (on/off)', scene: 'Scene', param: 'Effect control', preset: 'Load a preset', prevpart: 'Previous song part', nextpart: 'Next song part', prevsong: 'Previous song', nextsong: 'Next song', song: 'Go to a song', midi: 'Other MIDI message' };
const KIND_LABELS = { prev: 'Previous preset', next: 'Next preset', tap: 'Tap tempo', tuner: 'Tuner', bypass: 'Bypass all', block: 'Effect on/off', scene: 'Scene', param: 'Effect control', preset: 'Load a preset', prevpart: 'Previous song part', nextpart: 'Next song part', prevsong: 'Previous song', nextsong: 'Next song', song: 'Go to a song', midi: 'Other MIDI message' };
const NEW_COMMAND = { prev: {}, next: {}, tap: { on: true }, tuner: { on: true }, bypass: { on: true }, block: { block: 1, on: true }, scene: { blocks: [1, 2, 3, 4, 5, 6] }, param: { block: 1, knob: 1, value: 127 }, preset: { preset: 1 }, prevpart: { on: true }, nextpart: { on: true }, prevsong: { on: true }, nextsong: { on: true }, song: { song: 1 }, midi: { channel: 1, type: 1, d1: 0, d2: 127 } };
// What each behaviour is called, and the names of its two lists (null: the controller does not use that list).
const MODES = { [ALTERNATE]: ['Alternate: 1st press, 2nd press', '1st press', '2nd press'], [HOLD]: ['Press and release', 'On press', 'On release'],
  [SHORT_LONG]: ['Short press, long press', 'Short press', 'Long press'], [SINGLE]: ['The same at every press', 'Each press', null], [REPEAT]: ['Repeats while held', 'While held (repeats)', null] };
// The GP-5 footswitch light (GLOBAL SETTINGS -> FOOTSWITCH -> LED ON / LED OFF), in the pedal's order, drawn as the pedal shows
// the colours (firmware/controller/slot_editor.h); null: the selected effect's category colour. Sent as CC 40 / 41 on channel 16.
// The names are the pedal's own menu words, so they are not translated.
const LED_ON = [['MINT', '#3cf0b4'], ['GREEN', '#00ff00'], ['BLUE', '#0030ff'], ['ICE', '#30b0ff'], ['PURPLE', '#9000ff'], ['PINK', '#ff1880'], ['RED', '#ff0000'], ['ORANGE', '#ff4800'], ['YELLOW', '#ffd000'], ['WHITE', '#e0ffff'], ['EFFECT', null]];
const LED_OFF = [['DIM RED', '#5c0a0a'], ['DARK', '#05070a'], ['DIM BLUE', '#0a1838'], ['DIM WHITE', '#3a3a3a'], ['DIM EFFECT', null]];
const SWITCH_ART = '<svg class="fsart" viewBox="0 0 100 100" aria-hidden="true"><g class="vr-ctl-original"><circle cx="50" cy="50" r="47" fill="url(#ctl-nut)"/><circle cx="50" cy="50" r="40" fill="none" stroke="var(--ctl-edge)" stroke-width="1.5" stroke-dasharray="3 4"/><circle cx="50" cy="50" r="33" fill="url(#ctl-ring)"/><circle cx="50" cy="50" r="25" fill="url(#ctl-cap)"/><ellipse cx="43" cy="40" rx="11" ry="6" fill="#ffffff30"/></g><g class="vr-ctl-metal"><circle cx="50" cy="50" r="48" fill="#141515"/><circle cx="50" cy="50" r="43" fill="url(#vr-choc-washer)" stroke="#f3f3f0" stroke-width="1.2"/><path d="M25 11H75L94 50 75 89H25L6 50Z" fill="url(#vr-choc-nut)" stroke="#777" stroke-width="1.5"/><path d="M28 15H72L88 50 72 85H28L12 50Z" fill="none" stroke="#f7f7f5" stroke-width="2"/><circle cx="50" cy="50" r="33" fill="url(#vr-choc-washer)" stroke="#777" stroke-width="2"/><circle cx="50" cy="50" r="27" fill="url(#vr-choc-cap)" stroke="#666" stroke-width="1.5"/><circle cx="50" cy="50" r="23" fill="none" stroke="#fff" stroke-opacity=".6"/></g></svg>';
const DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>'
  + '<radialGradient id="ctl-nut" cx="40%" cy="35%"><stop offset="0" stop-color="var(--ctl-metal1)"/><stop offset="1" stop-color="var(--ctl-metal3)"/></radialGradient>'
  + '<radialGradient id="ctl-ring" cx="50%" cy="40%"><stop offset="0" stop-color="var(--ctl-metal3)"/><stop offset="1" stop-color="var(--ctl-metal2)"/></radialGradient>'
  + '<radialGradient id="ctl-cap" cx="38%" cy="32%"><stop offset="0" stop-color="var(--ctl-metal1)"/><stop offset=".7" stop-color="var(--ctl-metal2)"/><stop offset="1" stop-color="var(--ctl-metal3)"/></radialGradient>'
  + '<linearGradient id="vr-choc-washer" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f6f6f5"/><stop offset=".28" stop-color="#999"/><stop offset=".52" stop-color="#fff"/><stop offset=".75" stop-color="#686968"/><stop offset="1" stop-color="#ddd"/></linearGradient>'
  + '<linearGradient id="vr-choc-nut" x1="0" y1="0" x2="1" y2=".8"><stop stop-color="#fff"/><stop offset=".2" stop-color="#d2d2cf"/><stop offset=".45" stop-color="#777976"/><stop offset=".65" stop-color="#f4f4f2"/><stop offset="1" stop-color="#939490"/></linearGradient>'
  + '<radialGradient id="vr-choc-cap" cx=".34" cy=".27" r=".9"><stop stop-color="#fff"/><stop offset=".6" stop-color="#f5f5f2"/><stop offset=".89" stop-color="#c8c8c7"/><stop offset="1" stop-color="#aaa"/></radialGradient>'
  + '</defs></svg>';

function select(options, value, onchange) {
  const s = el('select');
  for (const [v, t] of options) s.add(new Option(t, v));
  s.value = String(value); s.onchange = () => onchange(s.value); return s;
}
function labeled(text, control, cls = '') { const l = el('label', cls); l.append(el('span', 'ctllabel', text), control); return l; }
function button(text, onclick, cls = 'btn ghost small') { const b = el('button', cls, text); b.type = 'button'; b.onclick = onclick; return b; }

// Controller reads/writes and unsaved setups are independent of the GP-5 connection.
export const controllerHasWork = controller => !!(controller?.busy || controller?.dirty);

export class ControllerView {
  /** hooks: presets() -> {index: {name}}, chain() -> the live chain {order, types} or null, gp5Out() -> MIDIOutput|null, toast(text, kind). */
  constructor(root, hooks) {
    this.root = root; this.hooks = hooks; this.ichiMount = hooks.ichiMount || null;
    this.link = null; this.access = null; this.input = null; this.demo = false; this.busy = false; this.catalog = null;
    this.layout010 = false; this.records = null; this.saved = []; this.setups = []; this.custom = [false, false, false, false]; this.sel = 0;
    this.group = 0; this.groupSetups = null;                    // the controller's 8 groups; the page shows this.group
    this.lit = [false, false, false, false]; this.toggled = [false, false, false, false];
    // Effects mode: the footswitches go on to the GP-5, except B+C while the looper runs (they switch it to Loop mode).
    this.gate = new PairGate({ send: m => this.bridgeOut()?.send(m), toggle: () => this.hooks.loop?.toggle() });
    this.picks = 0; this.writes = 0;                             // footswitches chosen and setups written: the tutorial watches them
    this.led = null; this.ledReading = false; this.glowNote = '';   // the GP-5 footswitch light, as read from the pedal
    this.customUi = null; this.extras = null; this.stats = null; this.wpPixels = null; this.wpImage = null; this.wpLabel = 'custom'; this.wpBusy = false; this.wpCrop = { zoom: 1, x: 0, y: 0 };
    this.build(); this.render(); this.glowStatus();
    loadCatalog().then(c => { this.catalog = c; this.render(); }).catch(() => {});
  }
  q(role) { return this.root.querySelector(`[data-role="${role}"]`) || this.ichiMount?.querySelector(`[data-role="${role}"]`) || null; }
  build() {
    this.root.innerHTML = DEFS + `
      <div class="ctlbar">
        <span class="ctlstate" data-role="state" role="status" aria-live="polite"></span>
        <label class="ctlbridge"><input type="checkbox" data-role="bridge" checked> Send presses to the GP-5</label>
        <span class="ctlgap"></span>
        <button class="btn ghost small" type="button" data-role="tour">Tutorial</button>
        <button class="btn ghost small" type="button" data-role="find">Find controller</button>
        <button class="btn ghost small" type="button" data-role="demo">Demo</button>
        <button class="btn ghost small" type="button" data-role="reread">Read again</button>
        <button class="btn primary small" type="button" data-role="write">Write to controller</button>
      </div>
      <div class="ctlstage">
        <div class="ctlbody">
          <div class="ctlback" aria-hidden="true"><span>USB</span><span>USB HOST</span><span class="ctlswitch"><b>H</b> · <b>U</b></span></div>
          <div class="ctlrow" role="group" aria-label="Footswitches" data-role="row">
            <div class="vr-ctl-print" aria-hidden="true"><span class="vr-ctl-power">U O H</span><span class="vr-ctl-usb">USB</span><span class="vr-ctl-host">HOST</span><span class="vr-ctl-battery"></span><span class="vr-ctl-wireless"></span><span class="vr-ctl-brand">Chocolate Plus</span><span class="vr-ctl-pedal">PEDAL</span><span class="vr-ctl-maker">M-VAVE</span></div>
            <div class="vr-ctl-screen" aria-hidden="true"><span data-role="vr-display">···</span><svg viewBox="0 0 52 29" focusable="false" aria-hidden="true">${[0,1,2].map(i => `<g transform="translate(${2+16*i} 1) skewX(-6)" data-digit="${i}">${['M4 2H13','M14 4V12','M14 16V24','M4 26H13','M3 16V24','M3 4V12','M4 14H13'].map((d,k) => `<path data-segment="${k}" d="${d}"/>`).join('')}</g>`).join('')}</svg></div>
            <span class="vr-ctl-combo vr-ctl-e" aria-hidden="true">E</span>
            <span class="vr-ctl-combo vr-ctl-f" aria-hidden="true">F</span>
          </div>
          <p class="vr-ctl-caption">Display preview · selected editing group, not live hardware readout</p>
          <div class="ctlpairs" role="group" aria-label="Two footswitches together" data-role="pairs"></div>
          <div class="ctlname" data-role="name">Chocolate Plus</div>
        </div>
        <div class="ctllast" data-role="last" aria-live="polite"></div>
        <p class="ctlnote">Something not working with the controller? Make a <button type="button" class="linkbtn" id="diag-open-controller">diagnostic report</button> and paste it into an issue.</p>
        <div class="ctlglow" data-role="glow">
          <span class="ctlglowtitle">GP-5 footswitch light</span>
          <span class="ctlglowrow"><span class="ctlglowlabel">Effect on</span><span class="ctlswatches" role="radiogroup" aria-label="GP-5 footswitch light with the effect on" data-role="ledon"></span><input type="color" class="ctlrgb" data-role="onrgb" value="#1480ff" title="Custom RGB color (Effect ON)"><span class="ctlhex" data-role="onhex"></span></span>
          <span class="ctlglowrow"><span class="ctlglowlabel">Effect off</span><span class="ctlswatches" role="radiogroup" aria-label="GP-5 footswitch light with the effect off" data-role="ledoff"></span><input type="color" class="ctlrgb" data-role="offrgb" value="#000000" title="Custom RGB color (Effect OFF)"><span class="ctlhex" data-role="offhex"></span></span>
          <span class="ctlglowrow"><label class="ctlcheck"><input type="checkbox" data-role="pmode"> Per-preset ON color</label><input type="color" class="ctlrgb" data-role="prgb" value="#1480ff" title="Current preset LED ON color"><label class="ctlcheck"><input type="checkbox" data-role="pen"> Enable for this preset</label></span>
          <span class="ctlglownote" data-role="glownote" aria-live="polite"></span>
        </div>
        <div class="ctlwp" data-role="wallpaper">
          <span class="ctlglowtitle">GP-5 wallpaper (160×80 RGB565)</span>
          <div class="ctlwp-row">
            <canvas class="ctlwp-canvas" data-role="wpcanvas" width="160" height="80"></canvas>
            <div class="ctlwp-controls">
              <div class="ctlwp-line">
                <label class="btn ghost small ctlwp-pick">Choose image<input type="file" accept="image/*" data-role="wpfile" hidden></label>
                <select data-role="wpfit" title="Image fit"><option value="cover">Fill (crop)</option><option value="contain">Fit (letterbox)</option></select>
                <label class="ctlcheck"><input type="checkbox" data-role="wpon" checked> Show on GP-5</label>
              </div>
              <div class="ctlwp-line">
                <label class="ctlglowlabel">Brightness <span data-role="wpbval">50%</span> <input type="range" min="10" max="100" step="10" value="50" data-role="wpbright"></label>
                <label class="ctlglowlabel">Zoom <span data-role="wpzval">1.0×</span> <input type="range" min="1" max="3" step="0.05" value="1" data-role="wpzoom"></label>
                <button class="btn ghost small" type="button" data-role="wpreset">Reset crop</button>
              </div>
              <div class="ctlwp-line">
                <button class="btn primary small" type="button" data-role="wpupload" disabled>Upload to GP-5</button>
                <button class="btn primary small" type="button" data-role="bsupload" disabled>Upload boot screen</button>
                <button class="btn ghost small" type="button" data-role="wpdownload" disabled>Save .wp56</button>
                <button class="btn ghost small" type="button" data-role="wpclear" disabled>Clear</button>
                <button class="btn ghost small" type="button" data-role="bsclear" disabled>Clear boot screen</button>
              </div>
              <progress class="ctlwp-prog" data-role="wpprog" value="0" max="1" hidden></progress>
              <span class="ctlglownote" data-role="wpnote" aria-live="polite"></span>
            </div>
          </div>
          <div class="ichi-wp-gen">
            <div class="ctlwp-line">
              <input type="text" maxlength="20" value="THAI THANH" placeholder="Wallpaper text" data-role="wpgenmsg" class="ctlext-msg">
              <button class="btn ghost small" type="button" data-role="wpgenbtn">Generate wallpaper</button>
            </div>
            <div class="ichi-themes" data-role="themes" role="group" aria-label="1-click themes"></div>
          </div>
        </div>
        <div class="ctlwp ctlext" data-role="extras">
          <span class="ctlglowtitle">GP-5 Extras</span>
          <div class="ctlwp-line">
            <label class="ctlglowlabel">LED FX <select data-role="exfx"><option value="0">Static</option><option value="1">Breathe</option><option value="2">Rainbow</option><option value="3">Strobe</option><option value="4">Party</option></select></label>
            <label class="ctlglowlabel">Speed <span data-role="exspdval">5</span> <input type="range" min="1" max="10" step="1" value="5" data-role="exspd"></label>
            <label class="ctlglowlabel">Tuner LED <select data-role="extuner"><option value="0">Off</option><option value="1">Tuning</option><option value="2">Note color</option></select></label>
          </div>
          <div class="ctlwp-line">
            <label class="ctlglowlabel">Auto-dim <select data-role="exdim"><option value="0">Off</option><option value="1">30s</option><option value="2">1m</option><option value="3">2m</option><option value="4">5m</option></select></label>
            <label class="ctlglowlabel">Screensaver <select data-role="exsaver"><option value="0">Dim</option><option value="1">Wallpaper</option><option value="2">Clock</option></select></label>
          </div>
          <div class="ctlwp-line">
            <label class="ctlcheck"><input type="checkbox" data-role="extint"> Wallpaper tint</label>
            <label class="ctlcheck"><input type="checkbox" data-role="exstealth"> Stealth stage</label>
            <label class="ctlcheck"><input type="checkbox" data-role="exmood" checked> Daily quote</label>
            <label class="ctlcheck"><input type="checkbox" data-role="exlock"> Stage lock</label>
          </div>
          <div class="ichi-boot-row">
            <canvas class="ctlwp-canvas ichi-boot-prev" data-role="bootprev" width="160" height="80" title="Live GP-5 boot screen preview"></canvas>
            <div class="ctlwp-controls">
              <div class="ctlwp-line">
                <input type="text" maxlength="24" value="XIN CHAO THAI THANH" placeholder="Boot message (max 24 chars)" data-role="exmsg" class="ctlext-msg">
                <button class="btn ghost small" type="button" data-role="exmsgsave" disabled>Save message</button>
              </div>
              <div class="ctlwp-line">
                <button class="btn ghost small" type="button" data-role="exreset" disabled>Reset timer</button>
                <button class="btn ghost small" type="button" data-role="exrefresh" disabled>Refresh</button>
                <button class="btn ghost small" type="button" data-role="exexport">Export JSON</button>
                <label class="btn ghost small ctlwp-pick">Import JSON<input type="file" accept="application/json,.json" data-role="eximport" hidden></label>
              </div>
              <span class="ctlglownote" data-role="exnote" aria-live="polite"></span>
            </div>
          </div>
        </div>
        <p class="ctlhelp"><span>To set it up: plug the Chocolate Plus into this computer by USB with its switch on U, choose Find controller, set each footswitch and choose Write to controller.</span> <span>On stage: the setup stays in the controller. Plug its USB HOST port into the GP-5 and put its switch on H.</span> <span>Close the maker's editor (CubeSuite) while this page talks to the controller.</span></p>
      </div>
      <fieldset class="ctlpanel" data-role="panel"><legend data-role="legend"></legend>
        <div class="ctlgroups">
          <label class="ctlgroup" title="A+B and C+D on the controller change its group (1 to 8). Each group keeps its own setup: choose here the one to set."><span>Group</span><select data-role="group"></select></label>
          <button class="btn ghost small" type="button" data-role="copyall" title="Put the setup of the group shown in all 8 groups. Nothing is written until Write to controller.">Copy to every group</button>
        </div>
        <p class="ctlnote" data-role="layoutnote" hidden>Firmware 010: Group 1 only. Groups 2–8 and other controller modes are not supported for writing.</p>
        <div data-role="body"></div></fieldset>`;
    const row = this.q('row');
    SWITCH_NAMES.forEach((name, i) => {
      const b = el('button', 'ctlfs'); b.type = 'button'; b.dataset.sw = i;
      b.append(el('span', 'ctlled'), el('span', 'ctlletter', name));
      b.insertAdjacentHTML('beforeend', SWITCH_ART);
      b.append(el('span', 'ctlplate'), el('span', 'ctlsub'));
      b.onclick = () => { this.sel = i; this.picks++; this.render(); };
      row.append(b);
    });
    // Two neighbours pressed together (this.sel 4 + p).
    PAIRS.forEach(p => {
      const b = el('button', 'ctlpair'); b.type = 'button'; b.dataset.pair = p;
      b.append(el('span', 'ctlpairname', `${SWITCH_NAMES[p]}+${SWITCH_NAMES[p + 1]}`), el('span', 'ctlpairdo'));
      b.onclick = () => { this.sel = 4 + p; this.picks++; this.render(); };
      this.q('pairs').append(b);
    });
    for (const [key, list] of [['on', LED_ON], ['off', LED_OFF]]) list.forEach(([name, colour], v) => {
      const b = el('button', 'ctlswatch' + (colour ? '' : ' effect') + (key === 'off' && !colour ? ' dim' : '')); b.type = 'button';
      b.setAttribute('role', 'radio'); b.setAttribute('aria-label', name); b.title = name;
      if (colour) b.style.setProperty('--c', colour);
      b.onclick = () => this.setGlow(key, v);
      this.q(key === 'on' ? 'ledon' : 'ledoff').append(b);
    });
    addEventListener('frost:status', () => this.glowStatus());
    this.q('onrgb').oninput = e => this.setCustomRgb('on', e.target.value);
    this.q('offrgb').oninput = e => this.setCustomRgb('off', e.target.value);
    this.q('pmode').onchange = e => this.setPresetLedMode(e.target.checked);
    this.q('prgb').oninput = e => this.setPresetLedColor(this.q('pen').checked, e.target.value);
    this.q('pen').onchange = e => this.setPresetLedColor(e.target.checked, this.q('prgb').value);
    this.q('wpfile').onchange = e => this.loadWallpaperFile(e.target.files?.[0]);
    this.q('wpfit').onchange = () => this.redrawWallpaper();
    this.q('wpon').onchange = () => this.pushWallpaperPrefs();
    this.q('wpbright').oninput = e => { this.q('wpbval').textContent = e.target.value + '%'; this.redrawWallpaper(); };
    this.q('wpbright').onchange = () => this.pushWallpaperPrefs();
    this.q('wpzoom').oninput = e => {
      this.wpCrop.zoom = Number(e.target.value) || 1;
      this.q('wpzval').textContent = this.wpCrop.zoom.toFixed(1) + '×';
      this.redrawWallpaper();
    };
    this.q('wpreset').onclick = () => {
      this.wpCrop = { zoom: 1, x: 0, y: 0 };
      this.q('wpzoom').value = '1';
      this.q('wpzval').textContent = '1.0×';
      this.redrawWallpaper();
    };
    {
      const cv = this.q('wpcanvas');
      let drag = null;
      cv.title = 'Drag image to crop · scroll to zoom';
      cv.onpointerdown = e => {
        if (!this.wpImage) return;
        cv.setPointerCapture(e.pointerId);
        drag = { sx: e.clientX, sy: e.clientY, x: this.wpCrop.x, y: this.wpCrop.y };
      };
      cv.onpointermove = e => {
        if (!drag || !this.wpImage) return;
        const dx = (e.clientX - drag.sx) / 80, dy = (e.clientY - drag.sy) / 40;
        this.wpCrop.x = Math.max(-1, Math.min(1, drag.x + dx));
        this.wpCrop.y = Math.max(-1, Math.min(1, drag.y + dy));
        this.redrawWallpaper();
      };
      cv.onpointerup = cv.onpointercancel = () => { drag = null; };
      cv.onwheel = e => {
        if (!this.wpImage) return;
        e.preventDefault();
        const z = Math.max(1, Math.min(3, this.wpCrop.zoom + (e.deltaY < 0 ? 0.1 : -0.1)));
        this.wpCrop.zoom = z;
        this.q('wpzoom').value = String(z.toFixed(2));
        this.q('wpzval').textContent = z.toFixed(1) + '×';
        this.redrawWallpaper();
      };
    }
    this.q('wpupload').onclick = () => this.uploadWallpaperNow();
    this.q('bsupload').onclick = () => this.uploadBootScreenNow();
    this.q('wpdownload').onclick = () => this.downloadWallpaperBin();
    this.q('wpclear').onclick = () => this.clearWallpaperNow();
    this.q('bsclear').onclick = () => this.clearBootScreenNow();
    for (const role of ['exfx', 'extuner', 'exdim', 'exsaver', 'extint', 'exstealth', 'exmood', 'exlock']) this.q(role).onchange = () => this.saveExtras();
    this.q('exspd').oninput = e => { this.q('exspdval').textContent = e.target.value; };
    this.q('exspd').onchange = () => this.saveExtras();
    this.q('exmsgsave').onclick = () => this.saveBootMsg();
    this.q('exmsg').oninput = () => this.drawBootPreview();
    this.q('exreset').onclick = () => this.runAction(0, 'Timer reset!');
    this.q('exrefresh').onclick = () => this.glowStatus(true);
    this.q('exexport').onclick = () => this.exportIchiJson();
    this.q('eximport').onchange = e => this.importIchiJson(e.target.files?.[0]);
    this.q('wpgenbtn').onclick = () => this.generateWallpaper(this.activeTheme || 0, false);
    this.q('extint').onchange = () => { this.redrawWallpaper(); this.saveExtras(); };
    const themes = this.ichiThemes();
    const tbox = this.q('themes');
    themes.forEach((t, idx) => {
      const b = el('button', 'btn ghost small ichi-theme', t.name);
      b.type = 'button';
      b.style.background = `linear-gradient(135deg, ${t.c1}, ${t.c2})`;
      b.style.color = '#fff';
      b.style.borderColor = t.ledOn;
      b.onclick = () => this.generateWallpaper(idx, true);
      tbox.append(b);
    });
    this.activeTheme = 0;
    this.generateWallpaper(0, false);
    this.drawBootPreview();
    if (this.ichiMount) {
      for (const role of ['glow', 'wallpaper', 'extras']) {
        const node = this.root.querySelector(`[data-role="${role}"]`);
        if (node) this.ichiMount.append(node);
      }
    }
    this.q('tour').onclick = () => this.startTour();
    this.q('find').onclick = () => this.find();
    this.q('demo').onclick = () => this.startDemo();
    this.q('reread').onclick = () => this.read();
    this.q('write').onclick = () => this.write();
    const groups = this.q('group');
    for (let g = 0; g < CHOC.GROUPS; g++) { const o = new Option(`Group ${g + 1}`, String(g)); o.dataset.en = o.text; groups.add(o); }
    groups.onchange = () => this.showGroup(Number(groups.value));
    this.q('copyall').onclick = () => this.copyToAll();
  }
  /** A group whose setup on this page differs from what the controller has. */
  groupDirty(g) { return !!this.groupSetups?.[g]?.some((s, i) => !same(recordOfSetup(s), this.groupSaved[g][i])); }
  get dirty() { return !!this.groupSetups && this.groupSetups.some((_, g) => this.groupDirty(g)); }
  /** Something to write: a change in any group, or the controller's mode. */
  get pending() { return this.dirty || !this.advanced; }
  /** Every footswitch of group g sends only PC 0 on channel 1 (preset 01): groups 2 to 8 of a new Chocolate Plus. */
  pcZero(g) {
    return !!this.groupSetups?.[g]?.every(s => { const r = recordOfSetup(s); return r.a.length === 1 && !r.b.length && r.a[0].type === 0 && r.a[0].d1 === 0 && r.a[0].channel === 1; });
  }
  /** The page edits one group at a time; each keeps its own changes until Write. */
  useGroup() { const g = this.group; this.records = this.groups[g]; this.setups = this.groupSetups[g]; this.saved = this.groupSaved[g]; this.custom = this.groupCustom[g]; }
  showGroup(g) { if (!this.groupSetups || !Number.isInteger(g) || g < 0 || g >= this.groupSetups.length || this.busy || g === this.group) return; this.group = g; this.useGroup(); this.render(); }
  /** The setup of the group shown, in all 8 groups: on this page until Write. A choice, for players who want the
   * controller to play the same whatever group A+B or C+D left it in. */
  copyToAll() {
    if (!this.groupSetups || this.layout010 || this.busy) return;
    this.groupSetups.forEach((set, g) => { if (g === this.group) return; this.setups.forEach((s, i) => { set[i] = setupOfRecord(recordOfSetup(s)); }); this.groupCustom[g] = this.custom.slice(); });
    this.render();
    this.hooks.toast?.(`The setup of group ${this.group + 1} is now in every group. Choose Write to controller to keep it.`);
  }
  /** The controller plays its footswitch records only in Advanced Custom mode (chocolate.js, CHOC.MODE). */
  get advanced() { return !this.header || this.header[CHOC.MODE] === CHOC.ADVANCED; }

  // ---- the effects of the preset playing now on the GP-5 (names only: MIDI addresses chain positions) ----
  effect(block) {
    const c = this.hooks.chain?.(), cat = this.catalog;
    if (!c || !cat || !c.order) return null;
    return cat.effects[c.types[c.order[block - 1]]] || { empty: true };
  }
  /** Chain positions of the GP-5 (six or nine slots); nine before a pedal reports its chain. */
  get blockCount() { const c = this.hooks.chain?.(); return c?.types?.length || 9; }
  blockName(block) { const e = this.effect(block); return !e ? `Block ${block}` : e.empty ? `${block} · (empty)` : `${block} · ${e.name}`; }
  control(block, knob) { const e = this.effect(block); return e && !e.empty ? e.params?.[knob - 1] || null : null; }
  valueText(block, knob, v) { const p = this.control(block, knob); return p ? formatValue(p, pedalValue(p, v)) : `MIDI ${v}`; }

  // ---- talking to the controller ----
  async find() {
    if (this.busy) return;
    this.stop();
    try {
      if (!navigator.requestMIDIAccess) throw new Error('This browser has no Web MIDI. Use Chrome or Edge on a computer.');
      const access = await navigator.requestMIDIAccess({ sysex: true });
      const ports = findChocolatePorts(access);
      if (!ports) throw new Error('No Chocolate Plus on USB. Plug it into this computer with its switch on U, then try again.');
      const { inp, out, alias } = ports;
      const link = new ChocolateLink(out);
      this.access = access; this.input = inp; this.link = link; this.demo = false;
      inp.onmidimessage = e => { if (this.link === link) link.receive(e.data); };
      access.onstatechange = e => {
        if (this.link === link && (e.port.id === inp.id || e.port.id === out.id) && e.port.state === 'disconnected') this.lost();
      };
      this.link.onshort = d => this.pressed(d);
      const name = await link.who();
      if (link !== this.link) return;
      if (!name) throw new Error('The controller did not answer. Unplug it, plug it in again (switch on U) and try again.');
      if (alias && !/^FootCtrlPlus(?:_|$)/i.test(name)) throw new Error('The SINCO device did not identify as a Chocolate Plus. No settings were changed.');
      this.layout010 = name === 'FootCtrlPlus_010';
      this.q('name').textContent = name.startsWith('FootCtrlPlus') ? 'Chocolate Plus · ' + name.replace('FootCtrlPlus_', 'firmware ') : name;
      await this.read();
    } catch (e) { this.stop(); this.say(e.message || String(e), 'bad'); }
  }
  async startDemo() {
    if (this.busy) return;
    this.stop();
    const sim = new SimulatedChocolate(); this.link = new ChocolateLink(sim); sim.onmessage = d => this.link?.receive(d); this.demo = true;
    this.link.onshort = d => this.pressed(d);
    this.q('name').textContent = 'Chocolate Plus · demo';
    await this.read();
    this.hooks.toast?.('Demo: a simulated controller. Nothing is written to a real one.');
  }
  async read() {
    const link = this.link;
    if (!link || this.busy) return;
    this.busy = true; this.say('Reading the controller…');
    try {
      // All 8 groups: A+B and C+D on the controller change its group, and each group has its own setup (a new
      // Chocolate Plus: PC 0, preset 01, on every footswitch of groups 2 to 8). The page edits the group chosen in
      // its Group list and writes every group that changed.
      const header = await link.readHeader();
      if (link !== this.link) return;
      const groups = this.layout010 ? [[]] : await link.readGroups();
      if (this.layout010) for (let i = 0; i < CHOC.SWITCHES; i++) {
        const prefix = await link.read(recordAddress010(i), SWITCH_MIDI_BYTES);
        if (link !== this.link) return;
        groups[0].push(checkMidiPrefix010(prefix));
      }
      if (link !== this.link) return;
      this.header = header;
      this.groups = groups;
      this.groupSetups = this.groups.map(set => set.map(r => setupOfRecord(parseRecord(r))));
      this.groupSaved = this.groupSetups.map(set => set.map(recordOfSetup));
      this.groupCustom = this.groupSetups.map(set => set.map(s => recognize(s).id === 'custom'));
      if (!(this.group >= 0 && this.group < groups.length)) this.group = 0;
      this.useGroup();
      this.busy = false; this.say('');
    } catch (e) {
      if (link !== this.link) return;
      this.busy = false; this.records = null; this.groupSetups = null; this.say(e.message || String(e), 'bad');
    }
  }
  async write() {
    const link = this.link;
    if (!link || !this.records || this.busy || !this.pending) return;
    this.busy = true;
    this.say('Writing to the controller…');
    // The controller's own mode is the player's choice: asked first, never switched silently. Declined, the setups are
    // still written (they play once the controller is in Advanced Custom), and the mode stays as it is.
    try {
      let switchMode = false;
      if (this.layout010) {
        if (this.groupSetups.length !== 1 || this.group !== 0) throw new Error('Only Group 1 is verified for firmware 010.');
        // Recheck the mode immediately before writing; 010 mode changes have not been verified.
        const header = await link.readHeader();
        if (link !== this.link) return;
        this.header = header;
        if (!this.advanced) throw new Error('Firmware 010: select Advanced Custom in CubeSuite, then reconnect to write Group 1.');
      }
      if (!this.advanced) {
        const title = 'Switch the controller to Advanced Custom?', text = 'The controller is in another of its modes (such as Program Change), where its footswitches ignore the setups this page writes. Write can switch it to Advanced Custom, as its own app does, after writing the setups. Only that setting changes.';
        switchMode = !!(await (this.hooks.ask ? this.hooks.ask(title, text, 'Switch and write') : confirm(`${title}\n\n${text}`)));
        if (link !== this.link) return;
        if (!switchMode && !this.dirty) {
          this.busy = false; this.say('');
          return;
        }
      }
      for (let g = 0; g < this.groupSetups.length; g++) for (let i = 0; i < CHOC.SWITCHES; i++) {
        const want = recordOfSetup(this.groupSetups[g][i]);
        if (same(this.groupSaved[g][i], want)) continue;
        const address = this.layout010 ? recordAddress010(i, g) : recordAddress(i, g);
        const updated = buildRecord(this.groups[g][i], want);
        await link.write(address, updated.subarray(0, SWITCH_MIDI_BYTES));
        if (link !== this.link) return;
        const stored = await link.read(address, this.layout010 ? SWITCH_MIDI_BYTES : CHOC.RECORD);
        if (link !== this.link) return;
        // Keep the edited setup in place. Update the saved copy so a retry skips verified writes.
        if (this.layout010 && !same(stored, updated)) {
          throw new Error(`Footswitch ${SWITCH_NAMES[i]} in group ${g + 1} did not match after writing. Choose Write to controller to retry.`);
        }
        this.groups[g][i] = stored;
        this.groupSaved[g][i] = parseRecord(stored);
        if (!same(this.groupSaved[g][i], want)) {
          throw new Error(`Footswitch ${SWITCH_NAMES[i]} in group ${g + 1} did not match after writing. Choose Write to controller to retry.`);
        }
      }
      // Switch modes after all changed footswitches have been verified.
      if (switchMode) {
        await link.write(CHOC.MODE, Uint8Array.of(CHOC.ADVANCED));
        if (link !== this.link) return;
        const header = await link.readHeader();
        if (link !== this.link) return;
        this.header = header;
        if (!this.advanced) throw new Error('The controller did not switch to Advanced Custom. Choose Write to controller to retry.');
      }
      this.writes++;
      this.busy = false; this.say('');
      this.hooks.toast?.(this.demo ? 'Saved in the simulated controller.' : 'Write verified over USB.', 'ok');
    } catch (e) {
      if (link !== this.link) return;
      this.busy = false; this.say(e.message || String(e), 'bad');
      this.hooks.toast?.('Writing to the controller failed.', 'bad');
    }
  }
  stop() {
    if (this.input) this.input.onmidimessage = null;
    if (this.access) this.access.onstatechange = null;
    this.layout010 = false; this.link = null; this.input = null; this.access = null; this.records = null; this.groupSetups = null; this.header = null; this.group = 0; this.demo = false; this.busy = false;
    this.lit = [false, false, false, false]; this.toggled = [false, false, false, false];
    this.q('name').textContent = 'Chocolate Plus'; this.q('last').textContent = ''; this.say('');
  }
  lost() { this.stop(); this.say('The controller was unplugged.', 'bad'); }

  // ---- presses ----
  flash(sw) { this.lit[sw] = true; setTimeout(() => { this.lit[sw] = false; this.render(); }, 220); }
  pressed(d) {
    if (!this.records) return;
    if (d[0] === 0xbf) {                                          // channel 16: a footswitch with Frost gestures
      const cc = d[1], n = d[2], loop = this.hooks.loop, inLoop = loop?.mode() === 'loop';
      const press = cc === 28 || cc === 38, foot = (press || cc === 29) && n < 4;
      const out = inLoop ? null : this.bridgeOut();                // Loop mode: the looper has them
      this.gate.feed([...d], { forward: !inLoop, pairs: !!loop?.running?.() });
      if (foot) {
        this.lit[n] = press;
        const who = `Footswitch ${SWITCH_NAMES[n]} ${press ? 'pressed' : 'released'}`;
        this.q('last').textContent = inLoop ? `${who}, played on the looper` : out ? `${who}, passed to the GP-5` : who;
        if (loop) { loop.foot?.(n, press); if (inLoop) this.loopFoot(cc, n); }
        this.render();
      }
      return;
    }
    let sw = switchFor(this.records.map(parseRecord), d[0], d[1]), elsewhere = [];
    // Not the group shown: the controller may be in another one (A+B and C+D change it). Say which can send it.
    if (sw < 0) this.groups.forEach((set, g) => { const k = g === this.group ? -1 : switchFor(set.map(parseRecord), d[0], d[1]); if (k >= 0) { if (sw < 0) sw = k; elsewhere.push(g + 1); } });
    if (sw >= 0) {
      const s = parseRecord(this.records[sw]), hit = list => list.some(m => same(raw(m), [...d].slice(0, raw(m).length)));
      const inA = hit(s.a), inB = hit(s.b);
      if (s.mode === HOLD && !same(s.a, s.b)) this.lit[sw] = inA && !inB;
      else if (s.mode === ALTERNATE && !same(s.a, s.b)) this.toggled[sw] = inA && !inB;
      else this.flash(sw);
    }
    const out = this.q('bridge').checked && !this.demo ? this.gp5() : null;
    if (out) { try { out.send(d); } catch { /* the pedal went away */ } }
    const kind = d[0] & 0xf0, what = kind === 0xc0 ? `PC ${d[1]}` : kind === 0xb0 ? `CC ${d[1]} = ${d[2]}` : [...d].map(x => x.toString(16)).join(' ');
    const who = sw < 0 ? `The controller sent ${what}` : elsewhere.length ? `Footswitch ${SWITCH_NAMES[sw]} sent ${what} (group ${elsewhere.join(', ')})` : `Footswitch ${SWITCH_NAMES[sw]} sent ${what}`;
    this.q('last').textContent = out ? `${who}, passed to the GP-5` : who;
    this.render();
  }
  /** Loop mode: every press goes to the looper instead of the GP-5, and B+C pressed together (both presses within 0.1 s)
   * go back to Effects mode, so B and C first wait those 0.1 s for each other. (In Effects mode the gate above switches
   * to Loop mode.) */
  loopFoot(cc, n) {
    const loop = this.hooks.loop, now = performance.now(), w = this.pairWait;
    if (cc === 38 && (n === 1 || n === 2)) {
      if (w && w.n === 3 - n && now - w.t <= 100) { clearTimeout(w.timer); this.pairWait = null; loop.toggle(); return; }
      if (w) { clearTimeout(w.timer); loop.press(w.n); }
      this.pairWait = { n, t: now, timer: setTimeout(() => { this.pairWait = null; loop.press(n); }, 100) };
      return;
    }
    if (cc === 29 && w?.n === n) { clearTimeout(w.timer); this.pairWait = null; loop.press(n); }
    if (cc === 28 || cc === 38) loop.press(n); else if (cc === 29) loop.release(n);
  }
  /** What each footswitch does in Effects mode, for the Looper page: [press, double press, hold] labels ('' = nothing), or null. */
  feet() {
    if (!this.records) return null;
    return [0, 1, 2, 3].map(i => {
      const g = this.gestures(i);
      if (!g.legacy) return [g.tap, g.double, g.hold].map(x => x.kind === 'none' ? '' : this.actionLabel(x));
      const [plate, sub] = this.plate(i); return [sub ? `${plate} · ${sub}` : plate, '', ''];
    });
  }
  bridgeOut() { return this.q('bridge').checked && !this.demo ? this.gp5() : null; }
  /** For the diagnostic report: whether the controller was found, its mode and header (byte 0: the mode, 3 = Advanced
   * Custom), the group shown with each footswitch's setup (raw and in words), and all 8 groups as read: each record
   * without its trailing zero bytes, whether the page changed it, and whether it sends only PC 0. */
  diagnostic() {
    const hex = r => Array.from(r || [], b => b.toString(16).padStart(2, '0')).join(' ');
    const trimmed = r => { let n = r.length; while (n && !r[n - 1]) n--; return hex(r.subarray(0, n)); };
    return { found: !!this.records, demo: !!this.demo, name: this.q('name')?.textContent || null, bridge: !!this.q('bridge')?.checked,
      unsaved: !!this.dirty, mode: this.header ? this.header[CHOC.MODE] : null, advanced: this.header ? this.advanced : null,
      header: this.header ? hex(this.header) : null, group: this.records ? this.group + 1 : null,
      footswitches: this.records ? this.records.map((r, i) => ({ sw: SWITCH_NAMES[i], shows: this.plate(i).filter(x => typeof x === 'string' && x).join(' · '), record: hex(r) })) : null,
      groups: this.groups && this.groupSetups ? this.groups.map((set, g) => ({ group: g + 1, changed: this.groupDirty(g), pcZero: this.pcZero(g), records: set.map(trimmed) })) : null };
  }
  gp5() { return this.hooks.gp5Out?.() || (this.access ? [...this.access.outputs.values()].find(p => GP5.test(p.name)) : null); }
  /** What pressing the selected footswitch would send (as the setup on this page stands), also to the GP-5.
   * long: on a short/long footswitch, the long press. */
  tryIt(long = false) {
    if (!this.records) return;
    const r = recordOfSetup(this.setups[this.sel]), sw = this.sel;
    const play = list => { const out = this.q('bridge').checked && !this.demo ? this.gp5() : null; for (const m of list) { try { out?.send(raw(m)); } catch { /* gone */ } } return list; };
    let sent;
    if (r.mode === HOLD) { sent = play(r.a); this.lit[sw] = true; setTimeout(() => { play(r.b); this.lit[sw] = false; this.render(); }, 250); }
    else if (r.mode === ALTERNATE && !same(r.a, r.b)) { const on = !this.toggled[sw]; sent = play(on ? r.a : r.b); this.toggled[sw] = on; }
    else { sent = play(long && r.mode === SHORT_LONG ? r.b : r.a); this.flash(sw); }
    this.q('last').textContent = `Footswitch ${SWITCH_NAMES[sw]} sent ${sent.map(describe).join(', ') || 'nothing'}`;
    this.render();
  }

  // ---- the GP-5 footswitch light + custom RGB + wallpaper ----
  async glowStatus(force = false) {
    if (!this.hooks.gp5Out?.()) { this.led = null; this.customUi = null; this.extras = null; this.stats = null; this.glowNote = ''; this.renderGlow(); return; }
    if (this.ledReading) { this.renderGlow(); return; }
    if ((!this.led || force) && this.hooks.ledColours) {
      this.ledReading = true; this.renderGlow();
      try { this.led = await this.hooks.ledColours(); } catch { this.led = null; } finally { this.ledReading = false; }
    }
    if ((!this.customUi || force) && this.hooks.customUi) {
      try { this.customUi = await this.hooks.customUi.get(); } catch { this.customUi = null; }
      if (this.customUi) {
        this.q('onrgb').value = ledToHex(...this.customUi.onRgb);
        this.q('offrgb').value = ledToHex(...this.customUi.offRgb);
        this.q('pmode').checked = !!this.customUi.presetMode;
        this.q('pen').checked = !!this.customUi.presetEn;
        this.q('prgb').value = ledToHex(...this.customUi.presetRgb);
        this.q('wpon').checked = !!this.customUi.wpOn;
        this.q('wpbright').value = String(this.customUi.wpBright || 50);
        this.q('wpbval').textContent = (this.customUi.wpBright || 50) + '%';
      }
    }
    if ((!this.extras || force) && this.hooks.customUi?.getExtras) {
      try { this.extras = await this.hooks.customUi.getExtras(); } catch { this.extras = null; }
      try { this.stats = await this.hooks.customUi.getStats?.(); } catch { this.stats = null; }
      if (this.extras) {
        this.q('exfx').value = String(this.extras.ledFx);
        this.q('exspd').value = String(this.extras.ledFxSpeed);
        this.q('exspdval').textContent = String(this.extras.ledFxSpeed);
        this.q('extuner').value = String(this.extras.tunerLed);
        this.q('exdim').value = String(this.extras.autoDim);
        this.q('exsaver').value = String(this.extras.screensaver);
        this.q('extint').checked = !!this.extras.wpTint;
        this.q('exstealth').checked = !!this.extras.stealth;
        this.q('exmood').checked = !!this.extras.dailyMood;
        this.q('exlock').checked = !!this.extras.stageLock;
        this.q('exmsg').value = this.extras.bootMsg || '';
      }
    }
    this.renderGlow();
  }
  async saveExtras() {
    if (!this.hooks.customUi?.setExtras || !this.gp5()) return;
    const ex = {
      ledFx: Number(this.q('exfx').value) || 0,
      ledFxSpeed: Number(this.q('exspd').value) || 5,
      tunerLed: Number(this.q('extuner').value) || 0,
      wpTint: this.q('extint').checked ? 1 : 0,
      autoDim: Number(this.q('exdim').value) || 0,
      screensaver: Number(this.q('exsaver').value) || 0,
      stealth: this.q('exstealth').checked ? 1 : 0,
      dailyMood: this.q('exmood').checked ? 1 : 0,
      stageLock: this.q('exlock').checked ? 1 : 0,
      secret: this.extras?.secret ? 1 : 0,
    };
    this.extras = { ...this.extras, ...ex };
    try { await this.hooks.customUi.setExtras(ex); this.q('exnote').textContent = 'Extras saved to GP-5.'; }
    catch (e) { this.q('exnote').textContent = e?.message || 'Failed to save extras.'; }
  }
  async saveBootMsg() {
    if (!this.hooks.customUi?.setBootMsg || !this.gp5()) return;
    try { await this.hooks.customUi.setBootMsg(this.q('exmsg').value); this.q('exnote').textContent = 'Boot message saved!'; }
    catch (e) { this.q('exnote').textContent = e?.message || 'Failed to save boot message.'; }
  }
  async runAction(code, okText) {
    if (!this.hooks.customUi?.action || !this.gp5()) return;
    try {
      await this.hooks.customUi.action(code);
      this.q('exnote').textContent = okText;
      if (code === 0 && this.hooks.customUi.getStats) { this.stats = await this.hooks.customUi.getStats(); this.renderGlow(); }
    } catch (e) { this.q('exnote').textContent = e?.message || 'Failed to run action.'; }
  }
  setGlow(key, v) {
    const out = this.gp5(); if (!out) return;
    try { out.send([0xbf, key === 'on' ? 40 : 41, v]); } catch { return; }
    this.led = { on: 0, off: 0, ...this.led, [key]: v };
    if (this.customUi) this.customUi.flags &= key === 'on' ? ~1 : ~2;
    this.glowNote = 'Shown on the GP-5 at once and kept by the pedal.';
    this.renderGlow();
  }
  async setCustomRgb(key, hex) {
    const out = this.gp5(); if (!out || !this.hooks.customUi) return;
    const rgb = hexToLed(hex);
    const cur = this.customUi || { flags: 0, onRgb: [5, 20, 32], offRgb: [0, 0, 0] };
    cur.flags = (cur.flags | (key === 'on' ? 1 : 2)) & 3;
    if (key === 'on') cur.onRgb = rgb; else cur.offRgb = rgb;
    this.customUi = cur;
    this.glowNote = `Custom ${key.toUpperCase()} RGB: ${rgb.join(', ')} (${hex.toUpperCase()})`;
    this.redrawWallpaper();
    this.renderGlow();
    try { await this.hooks.customUi.setRgb(cur.flags, cur.onRgb, cur.offRgb); } catch (e) { this.glowNote = e?.message || 'Failed to set RGB'; this.renderGlow(); }
  }
  async setPresetLedMode(on) {
    if (!this.hooks.customUi) return;
    if (this.customUi) this.customUi.presetMode = on ? 1 : 0;
    try { await this.hooks.customUi.setPresetMode(on); } catch {}
    this.renderGlow();
  }
  async setPresetLedColor(en, hex) {
    if (!this.hooks.customUi) return;
    const preset = this.hooks.activePreset?.();
    if (!(preset >= 0 && preset < 60)) { this.glowNote = 'Load a preset first to set its LED color.'; this.renderGlow(); return; }
    const rgb = hexToLed(hex);
    if (this.customUi) { this.customUi.presetEn = en ? 1 : 0; this.customUi.presetRgb = rgb; }
    try { await this.hooks.customUi.setPresetRgb(preset, en, rgb); this.glowNote = `Preset ${preset + 1} LED ${en ? hex.toUpperCase() : 'disabled'}`; } catch {}
    this.renderGlow();
  }
  loadWallpaperFile(file) {
    if (!file) return;
    this.wpLabel = file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'custom';
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      this.wpImage = img;
      this.wpCrop = { zoom: 1, x: 0, y: 0 };
      this.q('wpzoom').value = '1';
      this.q('wpzval').textContent = '1.0×';
      this.redrawWallpaper();
      this.q('wpnote').textContent = `Ready: ${file.name} (${img.naturalWidth}×${img.naturalHeight} → 160×80 · drag to crop)`;
      this.renderGlow();
    };
    img.onerror = () => { URL.revokeObjectURL(url); this.q('wpnote').textContent = 'Could not read that image file.'; };
    img.src = url;
  }
  redrawWallpaper() {
    const canvas = this.q('wpcanvas'), bright = Number(this.q('wpbright').value) || 50;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (this.wpImage) {
      this.wpPixels = renderWallpaperPreview(this.wpImage, canvas, this.q('wpfit').value, this.wpCrop);
    } else if (this.wpBaseData) {
      ctx.putImageData(this.wpBaseData, 0, 0);
    }
    canvas.style.filter = `brightness(${Math.max(10, bright)}%)`;
    const tintOn = !!this.q('extint')?.checked;
    canvas.style.outline = tintOn ? `2px solid ${this.q('onrgb').value}` : 'none';
    if (tintOn && this.wpPixels) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = this.q('onrgb').value;
      ctx.fillRect(0, 0, 160, 80);
      ctx.restore();
    }
  }
  ichiThemes() {
    return [
      { name: 'Cyberpunk', c1: '#0b1026', c2: '#7a04eb', accent: '#00f0ff', ledOn: '#00f0ff', ledOff: '#120028', fx: 2, spd: 6, tint: 1 },
      { name: 'Sunset',    c1: '#230b2d', c2: '#d9480f', accent: '#ffd43b', ledOn: '#ff7800', ledOff: '#200500', fx: 1, spd: 4, tint: 1 },
      { name: 'Matrix',    c1: '#031208', c2: '#0f4c24', accent: '#39ff14', ledOn: '#00ff33', ledOff: '#001404', fx: 1, spd: 5, tint: 1 },
      { name: 'Ocean',     c1: '#041226', c2: '#0c5c8a', accent: '#4ad7f5', ledOn: '#1e90ff', ledOff: '#000c1e', fx: 1, spd: 3, tint: 1 },
      { name: 'Sakura',    c1: '#260d1f', c2: '#b83280', accent: '#fbb6ce', ledOn: '#ff5cb8', ledOff: '#180510', fx: 1, spd: 4, tint: 1 },
      { name: 'Stage Dark',c1: '#05070c', c2: '#141923', accent: '#289cff', ledOn: '#289cff', ledOff: '#000000', fx: 0, spd: 5, tint: 0 },
    ];
  }
  generateWallpaper(themeIdx, applyToPedal) {
    const t = this.ichiThemes()[themeIdx] || this.ichiThemes()[0];
    this.activeTheme = themeIdx;
    this.wpImage = null;
    this.wpLabel = t.name.toLowerCase().replace(/\s+/g, '-');
    const canvas = this.q('wpcanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 160, 80);
    grad.addColorStop(0, t.c1);
    grad.addColorStop(1, t.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 160, 80);
    ctx.fillStyle = t.accent;
    ctx.fillRect(8, 7, 144, 2);
    ctx.fillRect(8, 71, 144, 2);
    const label = String(this.q('wpgenmsg')?.value || 'THAI THANH').toUpperCase().replace(/[^A-Z0-9 !?.,:/+\-]/g, ' ').trim().slice(0, 20);
    if (label) {
      ctx.font = 'bold 16px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#00000080';
      ctx.fillText(label, 81, 41, 144);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, 80, 40, 144);
    }
    const base = ctx.getImageData(0, 0, 160, 80);
    this.wpBaseData = base;
    this.wpPixels = rgbaToRgb565BE(base.data);
    this.q('wpnote').textContent = `Theme ready: ${t.name} (160×80)`;
    if (applyToPedal) {
      this.q('onrgb').value = t.ledOn;
      this.q('offrgb').value = t.ledOff;
      this.q('exfx').value = String(t.fx);
      this.q('exspd').value = String(t.spd);
      this.q('exspdval').textContent = String(t.spd);
      this.q('extint').checked = !!t.tint;
      if (this.gp5() && this.hooks.customUi) {
        this.setCustomRgb('on', t.ledOn);
        this.setCustomRgb('off', t.ledOff);
        this.saveExtras();
      }
      this.q('wpnote').textContent = `Applied theme: ${t.name} (click Upload to GP-5 to save wallpaper)`;
    }
    this.renderGlow();
  }
  drawBootPreview() {
    const canvas = this.q('bootprev');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const raw = String(this.q('exmsg')?.value || 'XIN CHAO THAI THANH').toUpperCase().replace(/[^A-Z0-9 !?.,:/+\-]/g, ' ').trim();
    const msg = raw || 'XIN CHAO THAI THANH';
    let l1 = msg, l2 = '', cut = -1, best = 99;
    for (let i = 0; i < msg.length; i++) if (msg[i] === ' ') { const d = Math.abs(i - (msg.length - i - 1)); if (d < best) { best = d; cut = i; } }
    if (cut > 0) { l1 = msg.slice(0, cut); l2 = msg.slice(cut + 1); }
    ctx.fillStyle = '#060c18';
    ctx.fillRect(0, 0, 160, 80);
    ctx.fillStyle = '#289cff';
    ctx.fillRect(10, 7, 140, 2);
    ctx.fillRect(10, 71, 140, 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const big = l1.length <= 12 && l2.length <= 12;
    ctx.font = `bold ${big ? 16 : 10}px monospace`;
    if (l2) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(l1, 80, big ? 28 : 30, 148);
      ctx.fillStyle = '#289cff';
      ctx.fillText(l2, 80, big ? 51 : 48, 148);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(l1, 80, 40, 148);
    }
  }
  exportIchiJson() {
    const data = {
      format: 'ichi-mod-v1',
      onRgb: this.q('onrgb').value,
      offRgb: this.q('offrgb').value,
      presetMode: !!this.q('pmode').checked,
      wpOn: !!this.q('wpon').checked,
      wpBright: Number(this.q('wpbright').value) || 50,
      ledFx: Number(this.q('exfx').value) || 0,
      ledFxSpeed: Number(this.q('exspd').value) || 5,
      tunerLed: Number(this.q('extuner').value) || 0,
      wpTint: !!this.q('extint').checked,
      autoDim: Number(this.q('exdim').value) || 0,
      screensaver: Number(this.q('exsaver').value) || 0,
      stealth: !!this.q('exstealth').checked,
      dailyMood: !!this.q('exmood').checked,
      stageLock: !!this.q('exlock').checked,
      bootMsg: this.q('exmsg').value || '',
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = 'ichi-mod-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.q('exnote').textContent = 'Backup exported!';
  }
  async importIchiJson(file) {
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (d.format !== 'ichi-mod-v1') throw new Error('Invalid Ichi backup file');
      if (d.onRgb) this.q('onrgb').value = d.onRgb;
      if (d.offRgb) this.q('offrgb').value = d.offRgb;
      this.q('pmode').checked = !!d.presetMode;
      this.q('wpon').checked = !!d.wpOn;
      if (d.wpBright) { this.q('wpbright').value = String(d.wpBright); this.q('wpbval').textContent = d.wpBright + '%'; }
      this.q('exfx').value = String(d.ledFx || 0);
      this.q('exspd').value = String(d.ledFxSpeed || 5);
      this.q('exspdval').textContent = String(d.ledFxSpeed || 5);
      this.q('extuner').value = String(d.tunerLed || 0);
      this.q('extint').checked = !!d.wpTint;
      this.q('exdim').value = String(d.autoDim || 0);
      this.q('exsaver').value = String(d.screensaver || 0);
      this.q('exstealth').checked = !!d.stealth;
      this.q('exmood').checked = !!d.dailyMood;
      this.q('exlock').checked = !!d.stageLock;
      this.q('exmsg').value = String(d.bootMsg || '');
      this.drawBootPreview();
      this.redrawWallpaper();
      if (this.gp5() && this.hooks.customUi) {
        await this.setCustomRgb('on', this.q('onrgb').value);
        await this.setCustomRgb('off', this.q('offrgb').value);
        await this.setPresetLedMode(this.q('pmode').checked);
        await this.pushWallpaperPrefs();
        await this.saveExtras();
        await this.saveBootMsg();
      }
      this.q('exnote').textContent = 'Backup imported!';
    } catch (e) { this.q('exnote').textContent = e?.message || 'Could not import JSON.'; }
  }
  async pushWallpaperPrefs() {
    if (!this.hooks.customUi || !this.gp5()) return;
    const on = this.q('wpon').checked, bright = Number(this.q('wpbright').value) || 50;
    try { await this.hooks.customUi.setWallpaper(on, bright); this.q('wpnote').textContent = `Wallpaper ${on ? 'ON' : 'OFF'} · ${bright}%`; }
    catch (e) { this.q('wpnote').textContent = e?.message || 'Failed to update wallpaper settings.'; }
  }
  async uploadWallpaperNow() {
    if (!this.wpPixels || !this.hooks.customUi || this.wpBusy) return;
    const prog = this.q('wpprog'), note = this.q('wpnote');
    this.wpBusy = true; prog.hidden = false; prog.value = 0; note.textContent = 'Uploading wallpaper to GP-5…';
    this.renderGlow();
    try {
      const bin = buildWallpaperBin(this.wpPixels, this.wpLabel);
      await this.hooks.customUi.uploadWallpaper(bin, p => { prog.value = p; });
      const on = this.q('wpon').checked, bright = Number(this.q('wpbright').value) || 50;
      await this.hooks.customUi.setWallpaper(on, bright);
      note.textContent = 'Wallpaper uploaded and active on GP-5!';
    } catch (e) { note.textContent = 'Upload failed: ' + (e?.message || e); }
    finally { this.wpBusy = false; prog.hidden = true; this.renderGlow(); }
  }
  downloadWallpaperBin() {
    if (!this.wpPixels) return;
    const bin = buildWallpaperBin(this.wpPixels, this.wpLabel);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bin], { type: 'application/octet-stream' }));
    a.download = `${this.wpLabel || 'wallpaper'}.wp56`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async clearWallpaperNow() {
    if (!this.hooks.customUi || this.wpBusy) return;
    this.wpBusy = true; this.q('wpnote').textContent = 'Clearing wallpaper…'; this.renderGlow();
    try { await this.hooks.customUi.clearWallpaper(); this.q('wpnote').textContent = 'Wallpaper cleared (solid background).'; }
    catch (e) { this.q('wpnote').textContent = 'Clear failed: ' + (e?.message || e); }
    finally { this.wpBusy = false; this.renderGlow(); }
  }
  async uploadBootScreenNow() {
    if (!this.wpPixels || !this.hooks.customUi?.uploadBootScreen || this.wpBusy) return;
    const prog = this.q('wpprog'), note = this.q('wpnote');
    this.wpBusy = true; prog.hidden = false; prog.value = 0; note.textContent = 'Uploading boot screen to GP-5…';
    this.renderGlow();
    try {
      const bin = buildWallpaperBin(this.wpPixels, this.wpLabel, BOOTSCREEN.MAGIC);
      await this.hooks.customUi.uploadBootScreen(bin, p => { prog.value = p; });
      note.textContent = 'Boot screen uploaded! Restart GP-5 to see it.';
    } catch (e) { note.textContent = 'Upload failed: ' + (e?.message || e); }
    finally { this.wpBusy = false; prog.hidden = true; this.renderGlow(); }
  }
  async clearBootScreenNow() {
    if (!this.hooks.customUi?.clearBootScreen || this.wpBusy) return;
    this.wpBusy = true; this.q('wpnote').textContent = 'Clearing boot screen…'; this.renderGlow();
    try { await this.hooks.customUi.clearBootScreen(); this.q('wpnote').textContent = 'Boot screen cleared (XIN CHAO THAI THANH).'; }
    catch (e) { this.q('wpnote').textContent = 'Clear failed: ' + (e?.message || e); }
    finally { this.wpBusy = false; this.renderGlow(); }
  }
  renderGlow() {
    const out = this.gp5(), hasCustom = !!out && !!this.hooks.customUi;
    const flags = this.customUi?.flags || 0;
    for (const [key, role] of [['on', 'ledon'], ['off', 'ledoff']]) this.q(role).querySelectorAll('.ctlswatch').forEach((b, v) => {
      const customBit = key === 'on' ? 1 : 2;
      b.disabled = !out; b.setAttribute('aria-checked', String(!(flags & customBit) && this.led?.[key] === v));
    });
    this.q('onrgb').disabled = !hasCustom; this.q('offrgb').disabled = !hasCustom;
    this.q('pmode').disabled = !hasCustom; this.q('prgb').disabled = !hasCustom; this.q('pen').disabled = !hasCustom;
    this.q('onhex').textContent = flags & 1 ? this.q('onrgb').value.toUpperCase() : '';
    this.q('offhex').textContent = flags & 2 ? this.q('offrgb').value.toUpperCase() : '';
    this.q('wpon').disabled = !hasCustom; this.q('wpbright').disabled = !hasCustom;
    this.q('wpupload').disabled = !hasCustom || !this.wpPixels || this.wpBusy;
    this.q('bsupload').disabled = !hasCustom || !this.wpPixels || this.wpBusy;
    this.q('wpdownload').disabled = !this.wpPixels;
    this.q('wpclear').disabled = !hasCustom || this.wpBusy;
    this.q('bsclear').disabled = !hasCustom || this.wpBusy;
    const hasEx = hasCustom && !!this.extras;
    for (const role of ['exfx', 'exspd', 'extuner', 'exdim', 'exsaver', 'extint', 'exstealth', 'exmood', 'exlock', 'exmsg', 'exmsgsave', 'exreset', 'exrefresh']) this.q(role).disabled = !hasEx;
    if (!hasCustom) this.q('exnote').textContent = 'Connect the GP-5 to configure extras.';
    else if (!this.extras) this.q('exnote').textContent = 'Update firmware to use extras.';
    else if (this.stats) {
      const m = Math.floor(this.stats.timerSec / 60), s = this.stats.timerSec % 60;
      const t = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      this.q('exnote').textContent = `Timer ${t}` + (this.stats.secret ? ' · Secret unlocked' : '');
    }
    this.q('glownote').textContent = !out ? 'Connect the GP-5 (Connect GP-5) to change its footswitch light.'
      : this.ledReading ? 'Reading the GP-5…' : this.glowNote || 'Pick a preset swatch, any RGB color, or per-preset LED override.';
  }

  // ---- the tutorial: each step lights the part of the page it talks about; the page keeps working underneath ----
  startTour() {
    this.tour?.close();
    const at = sel => () => this.root.querySelector(sel);
    const demo = { label: 'Open the demo', run: () => this.startDemo(), show: () => !this.records && !this.busy };
    let picks = 0, before = '', writes = 0;
    const footswitch = () => { if (this.sel >= 4) { this.sel -= 4; this.render(); } };   // these steps talk about one footswitch, not a pair
    const steps = [
      { target: at('.ctlbody'), title: 'The Chocolate Plus on Frost',
        text: 'This tutorial shows how to give each footswitch of the controller up to three actions on the GP-5 and take it to the stage. You can use the page while it is open; Tutorial opens it again any time.' },
      { target: at('[data-role="find"]'), title: 'Connect it', action: demo, done: () => !!this.records, auto: true,
        text: 'Put the controller\'s switch on U and plug it into this computer by USB. Close CubeSuite, then choose Find controller. No controller at hand? Open the demo: it works the same and writes nothing.' },
      { target: at('.ctlrow'), title: 'Choose a footswitch', action: demo, enter: () => { picks = this.picks; }, done: () => this.picks > picks, auto: true,
        text: 'Click one of the four footswitches. Its plate shows the press; the line below shows the double press and the hold.' },
      { target: at('.ctlgestures'), title: 'Three actions per footswitch', action: demo, enter: footswitch,
        text: 'Press: a normal press. Double press: two presses within 0.4 s. Hold 2 s: keep it down for two seconds. Leave Nothing on a line you do not need.' },
      { target: at('.ctlgesture[data-gesture="tap"]'), title: 'Choose an action', action: demo,
        enter: () => { footswitch(); before = JSON.stringify(this.setups); }, done: () => JSON.stringify(this.setups) !== before,
        text: 'Change the Press line. There are previous and next preset, tap tempo, tuner, bypass all, one effect on/off, the preset\'s CTL effects, a scene, a control of an effect with one or two values, loading a preset and any MIDI message. Effect and control names come from the preset playing on the GP-5.' },
      { target: at('.ctlpanel .ctlnote'), title: 'When each action runs', action: demo, enter: footswitch,
        text: 'A footswitch with only a press acts at once. With a double press, the pedal waits 0.4 s for a second press; with a hold, the press acts when you lift your foot. Tap tempo always acts on the press, so its double press stays off.' },
      { target: at('.ctlpairs'), title: 'B and C together', action: demo,
        text: 'Pressing B and C at the same time is one more action. Click B+C to choose what it does. Pressed alone, each footswitch keeps its own actions. A+B and C+D belong to the controller itself, which uses them to change its group.' },
      { target: () => document.querySelector('nav a[data-view="live"], a[data-view="live"]'), title: 'CTL: a different job in each preset',
        text: 'With CTL effects of the preset, the footswitch switches the effects each preset marks as CTL: the drive in one preset, the delay in another. To mark one, open the Editor, select the effect, turn on its CTL line and save the preset on the pedal.' },
      { target: at('.ctlgesture[data-gesture="tap"] button'), title: 'Try it before writing', action: demo, enter: footswitch,
        text: 'Try it plays the action on the GP-5 at once, while both are on this computer and Send presses to the GP-5 is on. Pressing the real footswitch also lights it here.' },
      { target: at('[data-role="write"]'), title: 'Write to the controller', action: demo, enter: () => { writes = this.writes; }, done: () => this.writes > writes,
        text: 'Changed footswitches are marked. Write to controller saves the setup in the Chocolate and reads it back to check it. Until then the controller keeps its old setup.' },
      { target: at('.ctlback'), title: 'On stage',
        text: 'Unplug it from the computer, plug its USB HOST port into the GP-5 and put the switch on H. The setup lives in the controller; the GP-5 needs Frost with footswitch gestures.' },
      { target: at('.ctladvanced summary'), title: 'Other gear: Advanced', action: demo, enter: footswitch,
        text: 'Advanced keeps the controller\'s own modes, for pedals without Frost gestures: alternate, press and release, short and long press, repeat while held, and lists of up to 16 MIDI messages.' },
      { target: at('.ctlglow'), title: 'The GP-5 footswitch colour',
        text: 'Here you choose the colour of the GP-5\'s own footswitch with its effect on and off: it changes at once and the pedal keeps it. The same choice is on the pedal, in GLOBAL SETTINGS → FOOTSWITCH → LED ON and LED OFF.' },
    ];
    this.tour = new Tour(steps, { onclose: () => { this.tour = null; } });
    this.tour.start();
  }

  // ---- drawing ----
  /** A message that stays in the bar until the next action (empty: the bar shows the controller's state). */
  say(text, kind = '') { this.note = text ? { text, kind } : null; this.render(); }
  status() {
    const n = this.note || (this.busy ? { text: '', kind: '' }
      : !this.link ? { text: 'Not connected. Plug the controller in by USB (switch on U).', kind: '' }
      : !this.records ? { text: 'Could not read the controller.', kind: 'bad' }
      : this.layout010 && !this.advanced ? { text: 'Firmware 010: select Advanced Custom in CubeSuite, then reconnect to write Group 1.', kind: 'warn' }
      : this.dirty ? { text: 'Changes not written to the controller yet.', kind: 'warn' }
      : !this.advanced ? { text: 'The controller is not in its Advanced Custom mode (it may be in Program Change or Custom Control): in those modes it ignores what this page writes. Choose Write to switch it to Advanced Custom and put this setup in it.', kind: 'warn' }
      : { text: this.demo ? 'Demo controller.' : 'Controller ready.', kind: 'ok' });
    const s = this.q('state'); s.textContent = n.text; s.dataset.kind = n.kind;
  }
  /** A footswitch label for one command, as short as a scribble strip. */
  commandLabel(c) {
    switch (c.kind) {
      case 'prev': return '◀ PRESET';
      case 'next': return 'PRESET ▶';
      case 'tap': return 'TAP';
      case 'tuner': return 'TUNER';
      case 'bypass': return 'BYPASS';
      case 'block': return `BLOCK ${c.block}`;
      case 'scene': return c.upper ? 'SCENE 7-9' : 'SCENE';
      case 'param': { const p = this.control(c.block, c.knob); return p ? p.name : `KNOB ${c.knob}`; }
      case 'preset': return `PRESET ${pad2(c.preset)}`;
      case 'prevpart': return '◀ PART';
      case 'nextpart': return 'PART ▶';
      case 'prevsong': return '◀ SONG';
      case 'nextsong': return 'SONG ▶';
      case 'song': return `SONG ${c.song}`;
    }
    return 'MIDI';
  }
  plate(i) {
    const s = this.setups[i], g = gesturesOf(recordOfSetup(s));
    if (g) {
      const more = [g.double.kind !== 'none' ? `2x: ${this.actionLabel(g.double)}` : '', g.hold.kind !== 'none' ? `hold: ${this.actionLabel(g.hold)}` : ''].filter(Boolean).join(' · ');
      return [this.actionLabel(g.tap), more];
    }
    const q = this.custom[i] ? { id: 'custom' } : recognize(s);
    switch (q.id) {
      case 'prev': case 'next': case 'tap': case 'prevpart': case 'nextpart': case 'prevsong': case 'nextsong': case 'song': return [this.commandLabel({ kind: q.id, song: q.song }), ''];
      case 'tuner': return ['TUNER', q.hold ? 'while held' : 'on / off'];
      case 'bypass': return ['BYPASS', q.hold ? 'while held' : 'on / off'];
      case 'block': { const e = this.effect(q.block); return [`BLOCK ${q.block}`, e && !e.empty ? e.name : q.hold ? 'while held' : 'on / off']; }
      case 'param': { const p = this.control(q.block, q.knob); return [p ? p.name : `KNOB ${q.knob}`, `${this.valueText(q.block, q.knob, q.value)} / ${this.valueText(q.block, q.knob, q.value2)}`]; }
      case 'scene': return [q.upper ? 'SCENE 7-9' : 'SCENE', q.blocks.length ? q.blocks.join(' ') : 'all off'];
      case 'preset': { const p = this.hooks.presets?.()[q.preset - 1]; return [`PRESET ${pad2(q.preset)}`, p?.name || '', true]; }   // true: the line under it is a preset name
      case 'shortlong': return [this.commandLabel(q.short), `long: ${this.commandLabel(q.long)}`];
    }
    if (s.mode === SHORT_LONG && s.a.length && s.b.length) return [this.commandLabel(s.a[0]), `long: ${this.commandLabel(s.b[0])}`];
    return ['CUSTOM', `${s.a.length + s.b.length} commands`];
  }
  render() {
    if (!this.root.querySelector('.ctlfs')) return;              // still being built
    const on = !!this.records;
    const display = on ? String(this.group + 1).padStart(3,'0') : '···';
    this.q('vr-display').textContent = display;
    const segments = ['012345','12','01346','01236','1256','02356','023456','012','0123456','012356'];
    this.root.querySelectorAll('.vr-ctl-screen [data-digit]').forEach((digit, i) => {
      const active = segments[Number(display[i])] || '';
      digit.querySelectorAll('[data-segment]').forEach(path => path.classList.toggle('active', active.includes(path.dataset.segment)));
    });
    this.status();
    this.root.querySelectorAll('.ctlfs').forEach((b, i) => {
      const [plate, sub, own] = on ? this.plate(i) : ['—', ''];
      b.querySelector('.ctlplate').textContent = plate; keepName(b.querySelector('.ctlsub'), !!own).textContent = sub;
      b.setAttribute('aria-pressed', String(i === this.sel));
      b.setAttribute('aria-label', `Footswitch ${SWITCH_NAMES[i]}: ${plate}${!sub ? '' : own ? ` · "${sub}"` : ` (${sub})`}`);   // a preset name is quoted
      b.classList.toggle('lit', this.lit[i] || this.toggled[i]);
      b.classList.toggle('changed', on && !same(recordOfSetup(this.setups[i]), this.saved[i]));
    });
    this.root.querySelectorAll('.ctlpair').forEach(b => {
      const p = Number(b.dataset.pair);
      const x = on ? this.gestures(p).pair : { kind: 'none' }, label = x.kind === 'none' ? '—' : this.actionLabel(x);
      b.querySelector('.ctlpairdo').textContent = label;
      b.setAttribute('aria-pressed', String(this.sel === 4 + p));
      b.setAttribute('aria-label', `Footswitches ${SWITCH_NAMES[p]} and ${SWITCH_NAMES[p + 1]} together: ${label === '—' ? 'nothing' : label}`);
      b.classList.toggle('set', x.kind !== 'none');
      b.classList.toggle('lit', (this.lit[p] || this.toggled[p]) && (this.lit[p + 1] || this.toggled[p + 1]));
    });
    this.root.classList.toggle('offline', !on);
    this.q('reread').disabled = !on || this.busy;
    this.q('write').disabled = !on || this.busy || !this.pending || (this.layout010 && !this.advanced);
    this.q('find').disabled = this.q('demo').disabled = this.busy;
    // The Group list: which group the page shows, and what the others hold (changed here, or PC 0 on every footswitch).
    const groups = this.q('group');
    groups.disabled = this.q('copyall').disabled = !on || this.busy || this.layout010;
    this.q('layoutnote').hidden = !on || !this.layout010;
    if (on && groups.value !== String(this.group)) groups.value = String(this.group);
    [...groups.options].forEach((o, g) => {
      o.hidden = this.layout010 && g !== 0;
      o.disabled = o.hidden;
      const en = !on ? `Group ${g + 1}` : this.groupDirty(g) ? `Group ${g + 1} · not written` : this.pcZero(g) ? `Group ${g + 1} · PC 0 on every footswitch` : `Group ${g + 1}`;
      if (o.dataset.en !== en) { o.dataset.en = en; o.text = en; }   // only on a change: the page's translator rewrites it
    });
    this.q('legend').textContent = this.sel < 4 ? `Footswitch ${SWITCH_NAMES[this.sel]}` : `Footswitches ${SWITCH_NAMES[this.sel - 4]}+${SWITCH_NAMES[this.sel - 3]} together`;
    this.q('panel').disabled = !on || this.busy || (this.layout010 && !this.advanced);
    this.renderPanel();
  }
  renderPanel() {
    const body = this.q('body'), focus = document.activeElement && body.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    body.textContent = '';
    if (!this.records) { body.append(el('p', 'ctlnote', 'Find the controller (or open the demo) to set its footswitches. New here? Choose Tutorial.')); return; }
    if (this.sel >= 4) { this.renderPair(this.sel - 4); if (focus) body.querySelector(`[data-key="${focus}"]`)?.focus(); return; }
    const i = this.sel, s = this.setups[i], g = this.gestures(i);
    // The three gestures, recognised by Frost: what most footswitches need.
    const rows = el('div', 'ctlgestures');
    const setG = patch => { const next = { tap: g.tap, double: g.double, hold: g.hold, pair: g.pair, joins: g.joins, ...patch }; this.setups[i] = setupOfRecord(gestureRecord(i, next)); this.custom[i] = false; this.relink(); this.render(); };
    const tapTempo = g.tap.kind === 'tap';
    for (const [k, label] of [['tap', 'Press'], ['double', 'Double press'], ['hold', 'Hold 2 s']]) {
      const row = el('div', 'ctlgesture'); row.dataset.gesture = k;
      row.append(el('span', 'ctlgname', label));
      if (k === 'double' && tapTempo) { row.append(el('span', 'ctlhint', 'Off: with tap tempo on the press, two presses are two taps.')); rows.append(row); continue; }
      row.append(this.gestureRow(g[k], x => setG({ [k]: x }), k));
      row.append(button('Try it', () => this.tryGesture(k)));
      rows.append(row);
    }
    body.append(rows);
    body.append(el('p', 'ctlnote', g.legacy ? 'This footswitch still uses a setup of the controller itself (see Advanced). Change any line above to give it the three gestures.'
      : 'Frost on the GP-5 recognises the gestures: a press acts at once unless the footswitch has a double press (then it waits 0.4 s) or a hold (then it acts on release). CTL effects follow each preset: mark them in the Editor. Needs Frost with footswitch gestures.'));
    // The controller's own setups, as before.
    const adv = el('details', 'ctladvanced'); adv.open = !!(this.advancedOpen && this.advancedOpen[i]);
    adv.ontoggle = () => { (this.advancedOpen ||= [])[i] = adv.open; };
    adv.append(el('summary', '', 'Advanced: the controller\'s own modes (without Frost gestures)'));
    const q = this.custom[i] ? { ...QUICK_DEFAULTS, ...recognize(s), id: 'custom' } : recognize(s);
    const set = patch => { this.setups[i] = quickSetup({ ...q, ...patch }); this.render(); };
    const row = el('div', 'ctlfields');
    const fn = select(QUICK.map(id => [id, QUICK_LABELS[id]]), g.legacy ? q.id : 'custom', v => {
      if (v === 'custom') { this.custom[i] = true; this.render(); return; }
      this.custom[i] = false; set({ id: v });
    });
    fn.dataset.key = 'fn'; row.append(labeled('Function', fn));
    if (g.legacy && q.id === 'shortlong') {
      row.append(labeled('Short press', this.commandRow(q.short, c => set({ short: c }))));
      row.append(labeled('Long press', this.commandRow(q.long, c => set({ long: c }))));
    } else if (g.legacy && q.id !== 'custom') {
      if (q.id === 'block' || q.id === 'param') row.append(labeled('Effect', this.blockSelect(q.block, v => set({ block: v, knob: 1 }))));
      if (q.id === 'param') {
        row.append(labeled('Control', this.knobSelect(q.block, q.knob, v => set({ knob: v, value: 127, value2: 0 }))));
        row.append(labeled(q.hold ? 'While held' : '1st press', this.valueInput(q.block, q.knob, q.value, v => set({ value: v }))));
        row.append(labeled(q.hold ? 'Released' : '2nd press', this.valueInput(q.block, q.knob, q.value2, v => set({ value2: v }))));
      }
      if (q.id === 'scene') {
        if (this.blockCount > 6) row.append(labeled('Blocks', this.sceneGroup(q.upper, upper => set({ upper, blocks: upper ? [7, 8, 9] : [1, 2, 3, 4, 5, 6] }))));
        row.append(labeled('Effects that stay on', this.sceneBoxes(q.blocks, q.upper, v => set({ blocks: v }))));
      }
      if (q.id === 'preset') row.append(labeled('Preset', this.presetSelect(q.preset, v => set({ preset: v }))));
      if (q.id === 'song') row.append(labeled('Place in the setlist', this.songInput(q.song, v => set({ song: v }))));
      if (['tuner', 'bypass', 'block', 'param'].includes(q.id)) row.append(labeled('Behaviour', select([['0', 'Alternates at each press'], ['1', 'Only while held']], q.hold ? '1' : '0', v => set({ hold: v === '1' }))));
    }
    adv.append(row);
    if (!g.legacy || q.id === 'custom') adv.append(this.listEditor(s));
    const r = recordOfSetup(s), msgs = el('div', 'ctlmsgs');
    const line = (t, list) => { const p = el('span', 'ctlmsg'); p.append(el('b', '', t), document.createTextNode(list.map(describe).join(', ') || 'nothing')); msgs.append(p); };
    const names = MODES[r.mode];
    if (r.mode === ALTERNATE && same(r.a, r.b)) line('Each press:', r.a);
    else if (names) { line(names[1] + ':', r.a); if (names[2]) line(names[2] + ':', r.b); }
    else { line('List A:', r.a); line('List B:', r.b); }
    adv.append(msgs);
    body.append(adv);
    if (focus) body.querySelector(`[data-key="${focus}"]`)?.focus();
  }
  /** The gestures of footswitch i (and the pair with i+1): as stored, or (legacy) what its own setup does on a press. */
  gestures(i) {
    const s = this.setups[i], g = gesturesOf(recordOfSetup(s));
    if (g) return { tap: g.tap, double: g.double, hold: g.hold, pair: i < 3 ? g.pair : { kind: 'none' }, joins: g.joins, legacy: false };
    return { tap: actionOfQuick(recognize(s)), double: { kind: 'none' }, hold: { kind: 'none' }, pair: { kind: 'none' }, joins: false, legacy: true };
  }
  /** After a change: every footswitch in a pair (its own with the next one, or the previous one's) reports its press
   * as part of a pair, so Frost waits for its neighbour; one that is not stops waiting. A footswitch still on a setup
   * of the controller itself gets gestures when a pair needs it, keeping what its press did. */
  relink() {
    const pairs = [0, 1, 2].map(p => this.gestures(p).pair.kind !== 'none');
    for (let i = 0; i < 4; i++) {
      const g = this.gestures(i), joins = !!(pairs[i] || pairs[i - 1]);
      if (g.legacy ? !joins : g.joins === joins) continue;
      this.setups[i] = setupOfRecord(gestureRecord(i, { ...g, joins })); this.custom[i] = false;
    }
  }
  setPair(p, x) {
    this.setups[p] = setupOfRecord(gestureRecord(p, { ...this.gestures(p), pair: x })); this.custom[p] = false;
    this.relink(); this.render();
  }
  /** The panel of a pair: one action for footswitches p and p+1 pressed together. */
  renderPair(p) {
    const body = this.q('body'), x = this.gestures(p).pair, a = SWITCH_NAMES[p], b = SWITCH_NAMES[p + 1];
    const rows = el('div', 'ctlgestures'), row = el('div', 'ctlgesture'); row.dataset.gesture = 'pair';
    row.append(el('span', 'ctlgname', 'Together'), this.gestureRow(x, v => this.setPair(p, v), 'pair'), button('Try it', () => this.tryPair(p)));
    rows.append(row); body.append(rows);
    body.append(el('p', 'ctlnote', `Press ${a} and ${b} at the same time (within 0.1 s). Pressed alone, each keeps its own actions. A footswitch in a pair acts 0.1 s after its press, so its neighbour can still join it; a tap tempo keeps its spacing. Needs Frost with footswitch pairs.`));
    if (this.gestures(p).legacy || this.gestures(p + 1).legacy) body.append(el('p', 'ctlnote', 'A pair gives both footswitches Frost gestures; their press keeps what it did.'));
  }
  /** Press footswitches p and p+1 together on the GP-5, as the controller would send it. */
  tryPair(p) {
    if (!this.records) return;
    const out = this.q('bridge').checked && !this.demo ? this.gp5() : null, r = [p, p + 1].map(i => recordOfSetup(this.setups[i]));
    const send = list => { for (const m of list) { try { out?.send(raw(m)); } catch { /* gone */ } } };
    send(r[0].a); this.lit[p] = true; this.render();
    setTimeout(() => { send(r[1].a); this.lit[p + 1] = true; this.render(); }, 30);
    setTimeout(() => { send(r[0].b); send(r[1].b); this.lit[p] = this.lit[p + 1] = false; this.render(); }, 300);
    this.q('last').textContent = `Footswitches ${SWITCH_NAMES[p]}+${SWITCH_NAMES[p + 1]} together → ${describeAction(this.gestures(p).pair)}` + (out ? '' : ' (not sent: no GP-5)');
  }
  actionLabel(x) {
    switch (x.kind) {
      case 'none': return '—';
      case 'block': { const e = this.effect(x.block); return e && !e.empty ? e.name : `BLOCK ${x.block}`; }
      case 'param': { const p = this.control(x.block, x.knob); return p ? p.name : `KNOB ${x.knob}`; }
      case 'midi': return 'MIDI';
      case 'ctl': return 'CTL';
    }
    return this.commandLabel({ kind: x.kind, preset: x.preset, block: x.block, song: x.song });
  }
  /** One gesture's action: what it does and its settings. */
  gestureRow(x, set, key) {
    const row = el('div', 'ctlcmd'), patch = p => set({ ...x, ...p });
    const fresh = { none: {}, prev: {}, next: {}, tap: {}, tuner: { mode: 'toggle' }, bypass: { mode: 'toggle' }, block: { block: 1, mode: 'toggle' }, ctl: {}, scene: { blocks: [1, 2, 3, 4, 5, 6] }, param: { block: 1, knob: 1, value: 127, value2: 0 }, preset: { preset: 1 }, prevpart: {}, nextpart: {}, prevsong: {}, nextsong: {}, song: { song: 1 }, midi: { type: 1, d1: 0, d2: 127 } };
    const kind = select(GESTURE_KINDS.map(k => [k, GESTURE_LABELS[k]]), x.kind, k => set({ kind: k, ...fresh[k] }));
    kind.dataset.key = 'g-' + key; row.append(kind);
    const mode = () => select([['toggle', 'On / off (toggles)'], ['on', 'On'], ['off', 'Off']], x.mode, v => patch({ mode: v }));
    if (x.kind === 'tuner' || x.kind === 'bypass') row.append(mode());
    if (x.kind === 'block') row.append(this.blockSelect(x.block, v => patch({ block: v })), mode());
    if (x.kind === 'scene') {
      if (this.blockCount > 6) row.append(this.sceneGroup(x.upper, upper => set({ kind: 'scene', blocks: upper ? [7, 8, 9] : [1, 2, 3, 4, 5, 6], ...(upper ? { upper } : {}) })));
      row.append(this.sceneBoxes(x.blocks, x.upper, v => patch({ blocks: v })));
    }
    if (x.kind === 'param') {
      row.append(this.blockSelect(x.block, v => patch({ block: v, knob: 1 })), this.knobSelect(x.block, x.knob, v => patch({ knob: v })), this.valueInput(x.block, x.knob, x.value, v => patch({ value: v })));
      const alt = el('label', 'ctlmini'), box = el('input'); box.type = 'checkbox'; box.checked = x.value2 != null;
      box.onchange = () => patch({ value2: box.checked ? 0 : null }); alt.append(box, document.createTextNode('alternate with')); row.append(alt);
      if (x.value2 != null) row.append(this.valueInput(x.block, x.knob, x.value2, v => patch({ value2: v })));
    }
    if (x.kind === 'preset') row.append(this.presetSelect(x.preset, v => patch({ preset: v })));
    if (x.kind === 'song') row.append(this.songInput(x.song, v => patch({ song: v })));
    if (x.kind === 'midi') {
      const num = (v, k) => { const n = el('input', 'ctlnum'); n.type = 'number'; n.min = 0; n.max = 127; n.value = v; n.onchange = () => patch({ [k]: Math.max(0, Math.min(127, Number(n.value) || 0)) }); return n; };
      row.append(select([[1, 'CC'], [0, 'PC']], x.type, v => patch({ type: Number(v) })), num(x.d1, 'd1'));
      if (x.type !== 0) row.append(num(x.d2, 'd2'));
    }
    return row;
  }
  /** Play a gesture of the selected footswitch on the GP-5, as the controller would send it. */
  tryGesture(k) {
    if (!this.records) return;
    const i = this.sel, g = this.gestures(i);
    if (g.legacy) { this.tryIt(); return; }
    const r = recordOfSetup(this.setups[i]), out = this.q('bridge').checked && !this.demo ? this.gp5() : null;
    const send = list => { for (const m of list) { try { out?.send(raw(m)); } catch { /* gone */ } } };
    const press = () => { send(r.a); this.lit[i] = true; this.render(); }, release = () => { send(r.b); this.lit[i] = false; this.render(); };
    if (k === 'tap') { press(); setTimeout(release, 120); }
    if (k === 'double') { press(); setTimeout(release, 80); setTimeout(press, 160); setTimeout(release, 240); }
    if (k === 'hold') { press(); setTimeout(release, 2200); }
    const name = { tap: 'press', double: 'double press', hold: 'hold' }[k];
    this.q('last').textContent = `Footswitch ${SWITCH_NAMES[i]}: ${name} → ${describeAction(g[k])}` + (out ? '' : ' (not sent: no GP-5)');
  }

  // ---- field widgets ----
  blockSelect(cur, onchange) { return select(Array.from({ length: this.blockCount }, (_, k) => [k + 1, this.blockName(k + 1)]), cur, v => onchange(Number(v))); }
  knobSelect(block, cur, onchange) {
    const e = this.effect(block), n = e && !e.empty && e.params ? e.params.length : 10;
    return select(Array.from({ length: n }, (_, k) => [k + 1, e?.params?.[k] ? `${k + 1} · ${e.params[k].name}` : `Control ${k + 1}`]), Math.min(cur, n), v => onchange(Number(v)));
  }
  valueInput(block, knob, value, onchange) {
    const p = this.control(block, knob);
    if (p?.labels) {
      const n = p.labels.length, k = pedalValue(p, value);
      return select(p.labels.map((l, j) => [choiceValue(j, n), l]), choiceValue(Math.min(k, n - 1), n), v => onchange(Number(v)));
    }
    const box = el('span', 'ctlvalue'), range = el('input'), out = el('output', '', this.valueText(block, knob, value));
    range.type = 'range'; range.min = p && usesRawValues(p) ? p.min : 0; range.max = p && usesRawValues(p) ? p.max : 127; range.value = value;
    range.oninput = () => { out.textContent = this.valueText(block, knob, Number(range.value)); };
    range.onchange = () => onchange(Number(range.value));
    box.append(range, out); return box;
  }
  /** A scene reaches blocks 1-6 (CC 106) or blocks 7-9 (CC 107); the other group keeps its state. */
  sceneGroup(upper, onchange) { return select([['0', '1 to 6'], ['1', '7 to 9']], upper ? '1' : '0', v => onchange(v === '1')); }
  sceneBoxes(blocks, upper, onchange) {
    const box = el('span', 'ctlscene'), group = upper ? [7, 8, 9] : [1, 2, 3, 4, 5, 6];
    for (const b of group) {
      const l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = blocks.includes(b);
      c.onchange = () => onchange(group.filter(x => x === b ? c.checked : blocks.includes(x)));
      l.append(c, document.createTextNode(this.blockName(b))); box.append(l);
    }
    return box;
  }
  presetSelect(cur, onchange) {
    const presets = this.hooks.presets?.() || {};
    const s = select(Array.from({ length: 60 }, (_, k) => [k + 1, presets[k]?.name ? `${pad2(k + 1)} · ${presets[k].name}` : pad2(k + 1)]), cur, v => onchange(Number(v)));
    [...s.options].forEach((o, k) => keepName(o, !!presets[k]?.name));   // preset names are never translated
    return s;
  }
  listEditor(s) {
    const box = el('div', 'ctlcustom');
    const known = Object.keys(MODES).map(Number), modes = known.includes(s.mode) ? [] : [[s.mode, 'As set in CubeSuite']];
    box.append(labeled('Behaviour', select([...modes, ...[ALTERNATE, HOLD, SHORT_LONG, SINGLE, REPEAT].map(m => [m, MODES[m][0]])], s.mode, v => { s.mode = Number(v); this.render(); })));
    const lists = el('div', 'ctllists'), names = MODES[s.mode] || [null, 'List A', 'List B'];
    for (const [key, title] of [['a', names[1]], ['b', names[2]]]) {
      if (!title) continue;
      const col = el('div', 'ctllist'); col.append(el('div', 'ctllisttitle', title));
      s[key].forEach((c, n) => col.append(this.commandRow(c, nc => { s[key][n] = nc; this.render(); }, () => { s[key].splice(n, 1); this.render(); })));
      const add = button('+ Add a command', () => { s[key].push({ kind: 'tap', on: true }); this.render(); });
      add.disabled = s[key].length >= CHOC.MAX_MESSAGES; col.append(add); lists.append(col);
    }
    box.append(lists); return box;
  }
  /** A song by its place in the pedal's setlist (CC 118). */
  songInput(value, set) {
    const n = el('input', 'ctlnum'); n.type = 'number'; n.min = 1; n.max = 64; n.value = value;
    n.setAttribute('aria-label', 'Place in the setlist'); n.onchange = () => set(Math.max(1, Math.min(64, Math.round(Number(n.value)) || 1)));
    return n;
  }
  /** One command: what it is and its settings. remove: a ✕ button that drops it from its list (omitted: no button). */
  commandRow(c, set, remove = null) {
    const row = el('div', 'ctlcmd'), patch = p => set({ ...c, ...p });
    row.append(select(KINDS.map(k => [k, KIND_LABELS[k]]), c.kind, k => set({ kind: k, ...NEW_COMMAND[k] })));
    const onoff = () => select([['1', 'on'], ['0', 'off']], c.on ? '1' : '0', v => patch({ on: v === '1' }));
    if ('on' in c && !['tuner', 'bypass', 'block'].includes(c.kind) && !c.on) row.append(el('span', 'ctlhint', '(value 0: Frost ignores it)'));
    if (c.kind === 'tuner' || c.kind === 'bypass') row.append(onoff());
    if (c.kind === 'block') row.append(this.blockSelect(c.block, v => patch({ block: v })), onoff());
    if (c.kind === 'scene') row.append(this.sceneBoxes(c.blocks, v => patch({ blocks: v })));
    if (c.kind === 'param') row.append(this.blockSelect(c.block, v => patch({ block: v, knob: 1 })), this.knobSelect(c.block, c.knob, v => patch({ knob: v })), this.valueInput(c.block, c.knob, c.value, v => patch({ value: v })));
    if (c.kind === 'preset') row.append(this.presetSelect(c.preset, v => patch({ preset: v })));
    if (c.kind === 'song') row.append(this.songInput(c.song, v => patch({ song: v })));
    if (c.kind === 'midi') {
      const num = (v, max, key) => { const i = el('input', 'ctlnum'); i.type = 'number'; i.min = key === 'channel' ? 1 : 0; i.max = max; i.value = v; i.onchange = () => patch({ [key]: Math.max(Number(i.min), Math.min(max, Number(i.value) || 0)) }); return i; };
      row.append(select([[0, 'PC'], [1, 'CC'], [2, 'Note on'], [3, 'Note off']], c.type, v => patch({ type: Number(v) })), labeled('ch', num(c.channel, 16, 'channel'), 'ctlmini'), num(c.d1, 127, 'd1'));
      if (c.type !== 0) row.append(num(c.d2, 127, 'd2'));
    }
    if (remove) { const x = button('✕', remove, 'btn ghost small ctlremove'); x.setAttribute('aria-label', 'Remove this command'); row.append(x); }
    return row;
  }
}
