/** @file Renders the accessory thumbnail tray on the left side. */

/**
 * Initialize the accessory thumbnail tray.
 * The visible tray contains the user-facing accessories: Full Face, Half Face,
 * Piggy Face, Rabbit Ear, Rabbit Nose, Bear Nose, and Plunger 1.
 * Bear Ear, Plunger 2, and Wing remain available as underlying models but are not shown as tray items.
 */
export function initTray({ accessories = [], loadAccessory = null, onUndo } = {}) {
  const tray = document.getElementById('tray');
  if (!tray) return;

  tray.replaceChildren();
  if (accessories.length === 0) return;

  const tooltip = ensureTooltip();
  const portraitPhone = window.matchMedia('(max-width: 700px) and (orientation: portrait) and (pointer: coarse)');
  let gesture = null;
  tray.classList.toggle('iphone-tray', /iPhone/i.test(navigator.userAgent));
  tray.classList.toggle('mobile-tray', /iPhone|iPad|iPod|Android/i.test(navigator.userAgent));

  const playActionSound = createActionSound();
  const actions = document.createElement('div');
  actions.className = 'tray-actions';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'undo';
  undoBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 10l6 6M3 10h12a5 5 0 0 1 0 10h-3"/></svg>';
  undoBtn.title = 'Undo last placement';
  undoBtn.setAttribute('aria-label', 'Undo last placement');
  undoBtn.disabled = true;
  undoBtn.addEventListener('click', () => {
    onUndo?.();
    playActionSound(520, 340);
  });

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'refresh';
  refreshBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5v6h-6m6 0a8 8 0 1 0-.8 5"/></svg>';
  refreshBtn.setAttribute('aria-label', 'Refresh');
  refreshBtn.addEventListener('click', () => {
    playActionSound(440, 660);
    refreshBtn.disabled = true;
    // Let the cue finish before reloading disposes of the audio context.
    window.setTimeout(() => window.location.reload(), 200);
  });
  actions.append(undoBtn, refreshBtn);
  tray.appendChild(actions);

  const visibleIds = [
    'full_face',
    'half_face',
    'piggy_face1',
    'rabbit_ear',
    'rabbit_nose',
    'bear_nose',
    'plunger1'
  ];

  const byId = new Map(accessories.map((item) => [item.name, item]));

  visibleIds.forEach((id) => {
    const item = byId.get(id);
    if (!item) return;

    const displayName = item.displayName || item.name || '';
    const img = document.createElement('img');
    img.src = item.thumbnail?.startsWith('/')
      ? `${import.meta.env.BASE_URL}${item.thumbnail.slice(1)}`
      : item.thumbnail || '';
    img.alt = displayName;
    img.title = '';
    img.dataset.tooltip = displayName;
    img.dataset.objectId = item.name || '';
    img.dataset.modelReady = 'false';
    img.draggable = false;

    img.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') showTooltip(img);
    });
    img.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse') updateTooltipPosition(img);
    });
    img.addEventListener('pointerleave', () => hideTooltip());
    img.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch' || event.pointerType === 'pen') showTooltip(img);
    });
    img.addEventListener('pointerup', () => hideTooltip());
    img.addEventListener('pointercancel', () => hideTooltip());
    tray.appendChild(img);
  });

  // This listener runs before drag.js's bubbling pointerdown listener.
  // If an accessory is not decoded yet, pause the original gesture, load only
  // that one GLB, then replay the pointerdown so the existing drag/snap code
  // continues unchanged.
  tray.addEventListener('pointerdown', async (event) => {
    const target = event.target?.closest?.('[data-object-id]');
    if (portraitPhone.matches && event.pointerType === 'touch' && event.isTrusted &&
        !event.target.closest('button')) {
      event.stopImmediatePropagation();
      if (event.isPrimary) {
        gesture = {
          id: event.pointerId,
          target,
          x: event.clientX,
          y: event.clientY,
          scrollLeft: tray.scrollLeft,
          direction: null,
          latest: event
        };
      }
      return;
    }
    if (!target || target.dataset.modelReady === 'true' || !loadAccessory) return;

    const accessory = byId.get(target.dataset.objectId);
    if (!accessory) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    target.dataset.modelLoading = 'true';

    try {
      const loaded = await loadAccessory(accessory);
      if (!loaded) throw new Error(`Unable to load accessory: ${accessory.name}`);
      target.dataset.modelReady = 'true';

      const replay = new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        isPrimary: event.isPrimary,
        clientX: event.clientX,
        clientY: event.clientY,
        screenX: event.screenX,
        screenY: event.screenY,
        button: event.button,
        buttons: event.buttons
      });
      target.dispatchEvent(replay);
    } catch (error) {
      console.error('Failed to lazy-load accessory', accessory.name, error);
      target.dataset.modelReady = 'false';
    } finally {
      target.dataset.modelLoading = 'false';
    }
  }, true);

  // Lock to the first gesture direction so scrolling never starts a model drag.
  window.addEventListener('pointermove', async (event) => {
    const current = gesture;
    if (!current || event.pointerId !== current.id) return;
    current.latest = event;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;

    if (!current.direction && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
      current.direction = current.target && dy < -Math.abs(dx) ? 'drag' : 'scroll';
      hideTooltip();
      if (current.direction === 'drag') {
        const { target } = current;
        try {
          if (loadAccessory && target.dataset.modelReady !== 'true') {
            const loaded = await loadAccessory(byId.get(target.dataset.objectId));
            if (!loaded) return;
            target.dataset.modelReady = 'true';
          }
          if (gesture !== current) return;
          const { clientX, clientY, pointerId, pointerType } = current.latest;
          target.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, clientX, clientY, pointerId, pointerType,
            isPrimary: true, button: 0, buttons: 1
          }));
        } catch (error) {
          console.error('Failed to start accessory drag', error);
        }
      }
    }

    if (current.direction === 'scroll') tray.scrollLeft = current.scrollLeft - dx;
  });

  function endGesture(event) {
    if (gesture?.id === event.pointerId) gesture = null;
  }

  window.addEventListener('pointerup', endGesture);
  window.addEventListener('pointercancel', endGesture);

  function showTooltip(el) {
    tooltip.textContent = el.dataset.tooltip || '';
    updateTooltipPosition(el);
    tooltip.classList.add('visible');
  }

  function hideTooltip() {
    tooltip.classList.remove('visible');
  }

  function updateTooltipPosition(el) {
    const rect = el.getBoundingClientRect();
    tooltip.style.left = `${rect.left + rect.width / 2}px`;
    tooltip.style.top = portraitPhone.matches
      ? `${rect.top - tooltip.offsetHeight}px`
      : `${rect.bottom}px`;
  }

  return {
    setUndoAvailable(available) {
      undoBtn.disabled = !available;
    }
  };
}

function ensureTooltip() {
  let tip = document.querySelector('.tray-tooltip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tray-tooltip';
    document.body.appendChild(tip);
  }
  return tip;
}

function createActionSound() {
  let context;

  return (startFrequency, endFrequency) => {
    try {
      context ??= new AudioContext();
      if (context.state !== 'running') void context.resume().catch(() => {});

      const tone = context.createOscillator();
      const volume = context.createGain();
      const start = context.currentTime;
      const end = start + 0.13;
      tone.frequency.setValueAtTime(startFrequency, start);
      tone.frequency.exponentialRampToValueAtTime(endFrequency, end);
      volume.gain.setValueAtTime(0.001, start);
      volume.gain.exponentialRampToValueAtTime(0.10, start + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.001, end);
      tone.connect(volume);
      volume.connect(context.destination);
      tone.onended = () => {
        tone.disconnect();
        volume.disconnect();
      };
      tone.start(start);
      tone.stop(end);
    } catch {
      // Tray controls still work when browser audio is unavailable.
    }
  };
}
