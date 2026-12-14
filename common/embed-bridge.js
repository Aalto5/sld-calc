/* NEXUS embed bridge, loaded only by index.html?nexusEmbed=builder.
 * The new app hosts the legacy builder in a same-origin iframe and calls window.NexusEmbedBridge
 * directly (iframe.contentWindow.NexusEmbedBridge). The builder reports back with
 * window.parent.postMessage({source:'nexus-embed', type, ...}, own origin):
 *   ready                the builder booted and its boot screen is gone; carries the preset button state
 *   preset-status        what the legacy header button #btnGlobalPreset would show changed
 *   boot-error           the builder boot failed; carries the legacy code (E1001-E1005, S1001)
 *   focus-preset-button  legacy code returned focus to the header preset button
 * Types and the message guard for the host: app/src/features/builder/bridge-protocol.ts.
 */
(() => {
  'use strict';
  if (window.NexusEmbedBridge || window.NEXUS_EMBED_MODE !== 'builder') return;
  const SOURCE = 'nexus-embed', VERSION = 1;
  // Same key and range as the legacy main window's setFontScale() (nexus/app.js).
  const FONT_KEY = 'nexusFontScaleV2', FONT_MIN = 0.8, FONT_MAX = 2;
  const VIEW_BUTTONS = [['btnViewUnitboard', 'unitboard'], ['btnViewChecklist', 'checklist'], ['btnViewBuilder', 'builder']];
  const get = id => document.getElementById(id);
  let readyPosted = false, errorPosted = false, statusQueued = false, lastStatus = '';

  /* ── 01 · Messages to the host ── */
  // Only a same-origin parent hears from the builder; a foreign page framing the site gets nothing.
  function host() {
    if (window.parent === window || location.origin === 'null') return null;
    try { return window.parent.location.origin === location.origin ? window.parent : null; } catch { return null; }
  }
  function post(type, detail) {
    host()?.postMessage({ source: SOURCE, type, ...detail }, location.origin);
  }

  /* ── 02 · Boot state ── */
  const booted = () => window.__dpsAppReady === true;
  function isReady() {
    const pane = get('buildDirectPane');
    return booted() && !window.__dpsBootError && !!pane && !pane.classList.contains('dps-booting');
  }
  function bootError() {
    const code = window.DPS_LAST_BOOT_ERROR?.code;
    return code ? String(code) : null;
  }
  function checkBoot() {
    const code = bootError();
    if (code && !errorPosted) {
      errorPosted = true;
      post('boot-error', { code });
    }
    if (!readyPosted && isReady()) {
      readyPosted = true;
      const preset = presetStatus();
      lastStatus = JSON.stringify(preset);
      post('ready', { version: VERSION, preset });
    }
    return readyPosted || errorPosted;
  }

  /* ── 03 · Preset button state (written by build/preset.js) ── */
  function presetStatus() {
    const button = get('btnGlobalPreset');
    return {
      status: button?.dataset.status || null,
      title: button?.title || '',
      warning: button?.querySelector('i')?.textContent === '!',
      expanded: button?.getAttribute('aria-expanded') === 'true'
    };
  }
  function queueStatus() {
    if (statusQueued) return;
    statusQueued = true;
    // A microtask runs after the other observers of this round, so in English the title is already translated.
    queueMicrotask(() => {
      statusQueued = false;
      if (!readyPosted) return;
      const preset = presetStatus(), key = JSON.stringify(preset);
      if (key === lastStatus) return;
      lastStatus = key;
      post('preset-status', { preset });
    });
  }

  /* ── 04 · Header state ── */
  // nexus/app.js switchLayout() leaves this state in the header, which is hidden here: feedback.js reads the
  // selected view, and the preset button's visibility decides whether legacy code returns focus to it.
  function selectView(builder) {
    const view = builder ? 'builder' : 'unitboard';
    for (const [id, key] of VIEW_BUTTONS) {
      const button = get(id);
      if (!button) continue;
      button.classList.toggle('active', key === view);
      if (key === view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    const preset = get('btnGlobalPreset');
    if (preset) preset.hidden = !builder;
    window.NexusFeedback?.sync();
  }
  const managerOpen = () => get('traitPresetManagerOverlay')?.hidden === false;

  /* ── 05 · Font scale ── */
  // The legacy main window also scales the nexus-side text (body, feedback dialog) through --fs-scale.
  function applyDocumentScale(value) {
    const scale = parseFloat(value);
    if (!Number.isFinite(scale)) return null;
    const next = Math.max(FONT_MIN, Math.min(FONT_MAX, scale));
    document.documentElement.style.setProperty('--fs-scale', String(next));
    return next;
  }
  try { applyDocumentScale(localStorage.getItem(FONT_KEY)); } catch { /* storage blocked: default scale */ }
  window.addEventListener('storage', event => { if (event.key === FONT_KEY) applyDocumentScale(event.newValue); });

  /* ── 06 · Start ── */
  function start() {
    // As if the user had switched the main window to 빌더.
    selectView(true);
    const button = get('btnGlobalPreset');
    if (button) {
      // Legacy returns focus to #btnGlobalPreset when the manager, the Hall or the feedback dialog closes;
      // the host focuses its own preset button instead.
      button.focus = () => post('focus-preset-button');
      new MutationObserver(queueStatus).observe(button, { attributes: true, attributeFilter: ['data-status', 'title', 'aria-expanded'], childList: true, characterData: true, subtree: true });
    }
    const pane = get('buildDirectPane');
    if (pane && !checkBoot()) {
      // The boot loader toggles dps-booting/dps-boot-error on the pane when it settles.
      const observer = new MutationObserver(() => { if (checkBoot()) observer.disconnect(); });
      observer.observe(pane, { attributes: true, attributeFilter: ['class'] });
    }
  }

  /* ── 07 · Public API ── */
  window.NexusEmbedBridge = Object.freeze({
    version: VERSION,
    isReady,
    getBootError: bootError,
    getPresetStatus: presetStatus,
    // The header preset button (legacy data-action="toggleBuilderPreset"). Returns whether the manager is open.
    togglePresetManager() {
      if (!booted()) return false;
      window.DpsPreset.toggleManager();
      return managerOpen();
    },
    // Selecting the builder view, as legacy switchLayout('builder'): NEXUS_ACTIVATE_BUILDER(true) opens the
    // manager when no preset is applied, but only when the pane was hidden (after deactivate()), so selecting
    // the view while it is shown leaves a closed manager closed. Returns whether the manager is open.
    openIfUnloaded() {
      selectView(true);
      window.NEXUS_ACTIVATE_BUILDER?.(true);
      return managerOpen();
    },
    // Leaving the builder view: legacy switchLayout() closes the manager and hides the builder, which also
    // closes the Hall of Fame and pauses the responsive layout until openIfUnloaded().
    deactivate() {
      selectView(false);
      window.DpsPreset?.closeManager();
      window.NEXUS_ACTIVATE_BUILDER?.(false);
    },
    // NEXUS_PREPARE_BUILDER_WINDOW: saves the builder state synchronously, so a pop-out opened next in the
    // same click handler boots from it. False before the builder booted or when saving failed.
    prepareWindow() {
      return booted() && window.NEXUS_PREPARE_BUILDER_WINDOW?.() === true;
    },
    // Applies a font scale now, like the legacy host through NEXUS_SET_BUILDER_FONT_SCALE. The host still
    // writes nexusFontScaleV2 itself (this window never does). False when scale is not a finite number.
    setFontScale(scale) {
      const next = typeof scale === 'number' ? applyDocumentScale(scale) : null;
      if (next === null) return false;
      window.NEXUS_SET_BUILDER_FONT_SCALE?.(next);
      return true;
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
