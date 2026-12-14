/** @file App entrypoint: create scene, load config, and add base model. */
import { Box3, MathUtils, Sphere, Vector3 } from 'three';
import { getModelMeta, loadModel } from './loaders.js';
import { createScene } from './scene.js';
import { loadObjectConfig } from './config.js';
import { createInteractionController } from './interaction.js';
import { initTray } from './tray.js';
import { initDrag } from './drag.js';

// GitHub Pages serves this project from /new-gallery-3d-viewer/ rather than
// the domain root. The drag system uses an absolute /sounds/... path, so
// normalize audio URLs here without changing the existing drag logic.
installAudioPathFix();

(async () => {
  const { base, accessories, debug } = await loadObjectConfig();
  const { scene, renderer, camera } = createScene(base.scene);
  const model = await loadModel(scene, { ...base, debug });
  if (!model) return;

  const baseSize = Number.isFinite(base.size) ? base.size : 1;
  const baseSizeRank = Number.isFinite(base.sizeRank) ? base.sizeRank : Infinity;
  const baseMeta = getModelMeta(base.name);
  const baseRadius = Number.isFinite(baseMeta?.radius) && baseMeta.radius > 0 ? baseMeta.radius : 1;

  const loadAccessory = (entry) => loadAccessoryModel(scene, entry, baseSize, baseRadius, debug);
  const tray = initTray({
    accessories,
    loadAccessory,
    onUndo: () => drag?.undoLastPlacement()
  });

  const baseCameraZ = camera.position.z;
  const portraitPhone = window.matchMedia('(max-width: 700px) and (orientation: portrait) and (pointer: coarse)').matches;
  const galleryLayout = window.matchMedia('(min-width: 701px) and (orientation: landscape)').matches;
  const fitPadding = base.scene?.fitPadding ?? 1.0;
  const framingScale = galleryLayout ? 1 / (0.729 * 1.05 ** 2) : 1;
  const iphonePortrait = portraitPhone && /iPhone/i.test(navigator.userAgent);
  const phoneFramingScale = (portraitPhone ? 0.9 : 1) / (iphonePortrait ? 1.05 ** 2 * 0.95 : 1);
  const fitDistance = fitCameraToModel(camera, model, {
    padding: fitPadding * framingScale * phoneFramingScale,
    portraitScale: base.scene?.fitPaddingPortraitScale ?? 1.25
  });
  if (galleryLayout) {
    camera.filmOffset = -1;
    camera.updateProjectionMatrix();
  } else if (iphonePortrait) {
    const canvas = renderer.domElement;
    const offsetPhoneFraming = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const halfFrustumHeight = Math.tan(MathUtils.degToRad(camera.getEffectiveFOV() / 2));
      camera.filmOffset = -20 * halfFrustumHeight * camera.aspect * camera.getFilmWidth() / width;
      camera.updateProjectionMatrix();
    };
    offsetPhoneFraming();
    new ResizeObserver(offsetPhoneFraming).observe(canvas);
  }

  const adjustedInteraction = scaleZoomRange(base.interaction || {}, baseCameraZ, fitDistance);
  const interactions = createInteractionController(model, camera, renderer.domElement, adjustedInteraction, debug || {});

  const drag = initDrag({
    scene, camera, renderer, interaction: interactions, accessories,
    baseSize, baseRadius, baseSizeRank, baseModel: model, baseName: base.name,
    visibilityIntervalMs: base?.interaction?.socketVisibilityIntervalMs,
    dragOpacity: base?.interaction?.dragOpacity,
    socketSelectionRadius: base?.interaction?.socketSelectionRadius,
    dragPlaneRadiusScale: base?.interaction?.dragPlaneRadiusScale,
    onUndoAvailabilityChange: (available) => tray?.setUndoAvailable(available),
    loadAccessory
  });

  const rotateWhenIdle = galleryLayout && !document.getElementById('tray').classList.contains('mobile-tray')
    ? createGalleryActivity(model)
    : null;
  let previousTime = 0;
  renderer.setAnimationLoop((time) => {
    const delta = (time - previousTime) / 1000;
    previousTime = time;
    interactions.update(delta);
    rotateWhenIdle?.(delta);
    renderer.render(scene, camera);
  });
})();

function installAudioPathFix() {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') return;
  if (window.__galleryAudioPathFixInstalled) return;

  const NativeAudio = window.Audio;
  const baseUrl = import.meta.env.BASE_URL || '/';

  window.Audio = function GalleryAudio(src) {
    const resolved = resolveAudioPath(src, baseUrl);
    return new NativeAudio(resolved);
  };
  window.Audio.prototype = NativeAudio.prototype;
  window.__galleryAudioPathFixInstalled = true;
}

function resolveAudioPath(src, baseUrl) {
  if (typeof src !== 'string' || !src.startsWith('/sounds/')) return src;
  const prefix = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  return `${prefix}${src}`;
}

async function loadAccessoryModel(scene, entry, baseSize, baseRadius, debug) {
  if (!entry?.name) return null;
  const existing = getModelMeta(entry.name);
  if (existing?.model) return existing.model;

  const model = await loadModel(scene, {
    ...entry,
    addToScene: false,
    visible: false,
    debug
  });
  if (!model) return null;

  const meta = getModelMeta(entry.name);
  const accessoryRadius = Number.isFinite(meta?.radius) && meta.radius > 0 ? meta.radius : undefined;
  const scale = scaleForEntry(entry, baseSize, baseRadius, accessoryRadius);
  if (scale != null) model.scale.setScalar(scale);
  return model;
}

function fitCameraToModel(camera, model, options = {}) {
  const padding = options.padding ?? 1.0;
  const portraitScale = options.portraitScale ?? 1.0;
  const box = new Box3().setFromObject(model);
  const sphere = new Sphere();
  box.getBoundingSphere(sphere);
  const aspect = camera.aspect || 1;
  const aspectScale = aspect < 1 ? portraitScale : 1;
  const radius = sphere.radius * padding * aspectScale;
  if (!isFinite(radius) || radius <= 0) return camera.position.z;
  const vFov = MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  const distance = Math.max(radius / Math.tan(vFov / 2), radius / Math.tan(hFov / 2));
  const center = new Vector3();
  box.getCenter(center);
  camera.position.set(center.x, center.y, center.z + distance);
  camera.lookAt(center);
  return distance;
}

function scaleZoomRange(interaction, baseDistance, fitDistance) {
  if (!baseDistance || !fitDistance || !isFinite(baseDistance) || !isFinite(fitDistance)) return interaction;
  const scale = fitDistance / baseDistance;
  if (!isFinite(scale) || scale <= 0) return interaction;
  const next = { ...interaction };
  if (interaction.minZoom != null) next.minZoom = interaction.minZoom * scale;
  if (interaction.maxZoom != null) next.maxZoom = interaction.maxZoom * scale;
  return next;
}

function scaleForEntry(entry, baseSize, baseRadius, accessoryRadius) {
  if (!entry || entry.objClass !== 'accessory') return undefined;
  const base = Number.isFinite(baseSize) && baseSize > 0 ? baseSize : 1;
  const size = Number.isFinite(entry.size) ? entry.size : null;
  if (size === null) return undefined;
  const relativeScale = size / base;
  const radiusRatio = Number.isFinite(baseRadius) && Number.isFinite(accessoryRadius) && accessoryRadius > 0
    ? baseRadius / accessoryRadius : 1;
  const finalScale = relativeScale * radiusRatio;
  return Number.isFinite(finalScale) && finalScale > 0 ? finalScale : undefined;
}

function createGalleryActivity(model) {
  const key = 'spaces.gallery.gestures';
  const pointers = new Set();
  let lastActivity = performance.now();
  let lastWheel = -Infinity;
  let total = 0;
  let persistent = true;
  try {
    total = Number(localStorage.getItem(key)) || 0;
  } catch {
    persistent = false;
  }

  function countGesture() {
    total += 1;
    try {
      localStorage.setItem(key, String(total));
    } catch {
      persistent = false;
    }
  }

  function releasePointers() {
    pointers.clear();
    lastActivity = performance.now();
  }

  window.addEventListener('pointerdown', event => {
    if (!event.isTrusted) return;
    if (!pointers.size) countGesture();
    pointers.add(event.pointerId);
    lastActivity = performance.now();
  }, true);

  function finishPointer(event) {
    if (pointers.delete(event.pointerId)) lastActivity = performance.now();
  }
  window.addEventListener('pointerup', finishPointer, true);
  window.addEventListener('pointercancel', finishPointer, true);
  window.addEventListener('blur', releasePointers);
  document.addEventListener('visibilitychange', releasePointers);
  window.addEventListener('wheel', event => {
    if (!event.isTrusted) return;
    const now = performance.now();
    if (!pointers.size && now - lastWheel > 500) countGesture();
    lastWheel = now;
    lastActivity = now;
  }, { passive: true, capture: true });

  window.addEventListener('keydown', event => {
    if (event.code !== 'KeyI' || !event.shiftKey || event.repeat ||
        event.metaKey || event.altKey || event.ctrlKey) return;
    const warning = persistent ? '' : '\nBrowser storage unavailable. Count may be lost on reload.';
    window.alert('SPACE/S · Gallery interactions: ' + total + warning);
    lastActivity = performance.now();
  });

  return function rotateWhenIdle(delta) {
    if (pointers.size || document.hidden || performance.now() - lastActivity < 60000) return;
    model.rotation.y += Math.min(delta, 0.1) * (2 * Math.PI / 60);
  };
}
