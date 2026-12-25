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
  const galleryViewport = window.matchMedia('(min-width: 701px) and (orientation: landscape)');
  const galleryLayout = galleryViewport.matches;
  const fitPadding = base.scene?.fitPadding ?? 1.0;
  const framingScale = galleryLayout ? 1 / (0.729 * 1.05 ** 2) : 1;
  const isIPhone = /iPhone/i.test(navigator.userAgent);
  const iphonePortrait = portraitPhone && isIPhone;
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

  const mobileTray = document.getElementById('tray').classList.contains('mobile-tray');
  const adjustedInteraction = scaleZoomRange(base.interaction || {}, baseCameraZ, fitDistance);
  const interactions = createInteractionController(model, camera, renderer.domElement, {
    ...adjustedInteraction,
    clockwiseStartupSpin: isIPhone || (galleryLayout && !mobileTray)
  }, debug || {});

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

  const getIdleYawDelta = isIPhone || !mobileTray
    ? createGalleryActivity(galleryViewport, isIPhone)
    : null;
  let previousTime = 0;
  renderer.setAnimationLoop((time) => {
    const delta = (time - previousTime) / 1000;
    previousTime = time;
    interactions.update(delta, getIdleYawDelta?.(delta));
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

function createGalleryActivity(galleryViewport, isIPhone) {
  const idleDelay = 60000;
  let lastActivity = performance.now();

  function resetIdleTimer() {
    lastActivity = performance.now();
  }

  function noteInput(event) {
    if (event.isTrusted) resetIdleTimer();
  }

  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'wheel']) {
    window.addEventListener(type, noteInput, { passive: true, capture: true });
  }
  window.addEventListener('pointermove', event => {
    if (event.buttons || event.pointerType === 'touch') noteInput(event);
  }, { passive: true, capture: true });
  window.addEventListener('blur', resetIdleTimer);
  document.addEventListener('visibilitychange', resetIdleTimer);
  galleryViewport.addEventListener('change', resetIdleTimer);

  return function getIdleYawDelta(delta) {
    if (document.hidden || (!isIPhone && !galleryViewport.matches)) return;
    if (performance.now() - lastActivity < idleDelay) return;
    const direction = isIPhone ? -1 : 1;
    return direction * Math.min(delta, 0.1) * (2 * Math.PI / 60);
  };
}
