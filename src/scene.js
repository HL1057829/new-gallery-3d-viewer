/** @file Scene factory that applies defaults from config. */
import * as THREE from 'three';

const defaultSceneConfig = {
  background: '#eeeeee',
  camera: { fov: 50, position: [0, 0, 5] },
  lights: {
    directional: { color: '#ffffff', intensity: 1.0, position: [3, 5, 2] },
    ambient: { color: '#ffffff', intensity: 0.4 }
  }
};

/**
 * Create a Three.js scene with values merged from config.
 * Mobile Safari gets a lower GPU framebuffer cost while desktop rendering is
 * left at the existing quality settings.
 */
export function createScene(sceneConfig = {}) {
  const background = sceneConfig.background ?? defaultSceneConfig.background;
  const cameraConfig = {
    ...defaultSceneConfig.camera,
    ...(sceneConfig.camera || {})
  };
  const lightsConfig = {
    directional: {
      ...defaultSceneConfig.lights.directional,
      ...(sceneConfig.lights?.directional || {})
    },
    ambient: {
      ...defaultSceneConfig.lights.ambient,
      ...(sceneConfig.lights?.ambient || {})
    }
  };

  const canvas = document.getElementById('app');
  const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

  // Antialiasing plus a high device-pixel-ratio framebuffer is expensive on
  // iOS Safari, so use antialiasing only on non-mobile devices.
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isMobile,
    alpha: true,
    powerPreference: 'high-performance'
  });
  renderer.setClearColor(new THREE.Color(background), 0);

  const scene = new THREE.Scene();
  scene.background = null;

  const { width: initialWidth, height: initialHeight } = getViewportSize();
  const camera = new THREE.PerspectiveCamera(
    cameraConfig.fov,
    initialWidth / initialHeight,
    0.1,
    100
  );
  camera.position.set(
    cameraConfig.position?.[0] ?? 0,
    cameraConfig.position?.[1] ?? 0,
    cameraConfig.position?.[2] ?? 5
  );

  const directional = new THREE.DirectionalLight(
    lightsConfig.directional.color,
    lightsConfig.directional.intensity
  );
  directional.position.set(
    lightsConfig.directional.position?.[0] ?? 3,
    lightsConfig.directional.position?.[1] ?? 5,
    lightsConfig.directional.position?.[2] ?? 2
  );
  scene.add(directional);

  const ambient = new THREE.AmbientLight(
    lightsConfig.ambient.color,
    lightsConfig.ambient.intensity
  );
  scene.add(ambient);

  const portraitPhone = window.matchMedia('(max-width: 700px) and (orientation: portrait) and (pointer: coarse)');
  const isIPhone = /iPhone/i.test(navigator.userAgent);
  const galleryLayout = window.matchMedia('(min-width: 701px) and (orientation: landscape)');

  function onResize() {
    const { width, height } = portraitPhone.matches
      ? canvas.getBoundingClientRect()
      : getViewportSize();
    if (!(width > 0 && height > 0)) return;
    const isGalleryMonitor = !isMobile && galleryLayout.matches;
    ambient.intensity = lightsConfig.ambient.intensity * (isGalleryMonitor ? 0.925 : 1);

    const pixelRatioCap = isGalleryMonitor ? 2 : 1.5;
    const pixelRatio = isMobile ? 1 : Math.min(window.devicePixelRatio, pixelRatioCap);
    if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);

    camera.aspect = width / height;
    if (isIPhone && portraitPhone.matches) {
      camera.setViewOffset(width, height, 0, -10, width, height);
    } else if (isGalleryMonitor) {
      camera.setViewOffset(width, height, 0, -20, width, height);
    } else if (camera.view?.enabled) {
      camera.clearViewOffset();
    } else {
      camera.updateProjectionMatrix();
    }
    renderer.setSize(width, height, !portraitPhone.matches);
  }
  window.addEventListener('resize', onResize);
  if (isMobile) {
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener('pageshow', onResize);

    // The QR scanner's in-app browser may resize the CSS viewport after
    // its resize event. Keep the drawing buffer and projection synchronized
    // with the actual portrait canvas whenever its layout changes.
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => {
        if (portraitPhone.matches) onResize();
      }).observe(canvas);
    }
  }
  onResize();

  if (isIPhone || /Android/i.test(navigator.userAgent)) {
    // A phone's QR scanner browser can settle its viewport after the
    // first resize/pageshow events, while the WebGL canvas is already visible.
    // Reapply the actual canvas dimensions after layout and toolbar animation.
    // Gallery, landscape and iPad behavior is unchanged.
    let settlingTimers = [];
    function syncPhonePortrait() {
      if (portraitPhone.matches) onResize();
    }
    function settlePhoneViewport() {
      settlingTimers.forEach(clearTimeout);
      settlingTimers = [];
      if (!portraitPhone.matches) return;
      requestAnimationFrame(() => requestAnimationFrame(syncPhonePortrait));
      settlingTimers = [100, 300, 750, 1500, 2500].map(delay =>
        setTimeout(syncPhonePortrait, delay)
      );
    }
    settlePhoneViewport();
    window.addEventListener('pageshow', settlePhoneViewport);
    if (document.readyState !== 'complete') {
      window.addEventListener('load', settlePhoneViewport, { once: true });
    }
  }

  return { scene, camera, renderer };
}

function getViewportSize() {
  if (window.visualViewport) {
    return { width: window.visualViewport.width, height: window.visualViewport.height };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}
