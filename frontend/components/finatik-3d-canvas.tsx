"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

type Finatik3DCanvasProps = {
  variant: "auth" | "landing";
  onUnavailable?: () => void;
};

type PlatePalette = {
  light: string;
  mid: string;
  dark: string;
};

type PlateConfig = {
  palette: PlatePalette;
  direction: [number, number];
  y: number;
  phase: number;
};

const PLATE_SIZE = 1.64;
const PLATE_HALF_SIZE = PLATE_SIZE / 2;

const PLATES: PlateConfig[] = [
  {
    y: 0.42,
    phase: 0.2,
    direction: [-0.55, -0.55],
    palette: { light: "#b6ff86", mid: "#1fe08a", dark: "#0cbf95" },
  },
  {
    y: 0,
    phase: 1.75,
    direction: [0.55, 0.55],
    palette: { light: "#c0a8ff", mid: "#6f5bff", dark: "#4638d8" },
  },
  {
    y: -0.42,
    phase: 3.4,
    direction: [-0.55, 0.2],
    palette: { light: "#ff8f7a", mid: "#ff4664", dark: "#e52a71" },
  },
];

function createRoundedDiamondShape(size: number, radius: number) {
  const halfSize = size / 2;
  const corners = [
    new THREE.Vector2(0, halfSize),
    new THREE.Vector2(halfSize, 0),
    new THREE.Vector2(0, -halfSize),
    new THREE.Vector2(-halfSize, 0),
  ];
  const shape = new THREE.Shape();

  for (let index = 0; index < corners.length; index += 1) {
    const current = corners[index];
    const previous = corners[(index - 1 + corners.length) % corners.length];
    const next = corners[(index + 1) % corners.length];
    const incoming = new THREE.Vector2().subVectors(previous, current).normalize();
    const outgoing = new THREE.Vector2().subVectors(next, current).normalize();
    const start = current.clone().addScaledVector(incoming, radius);
    const end = current.clone().addScaledVector(outgoing, radius);

    if (index === 0) {
      shape.moveTo(start.x, start.y);
    } else {
      shape.lineTo(start.x, start.y);
    }
    shape.quadraticCurveTo(current.x, current.y, end.x, end.y);
  }

  shape.closePath();
  return shape;
}

function createPlateGeometry(palette: PlatePalette, direction: [number, number]) {
  const shape = createRoundedDiamondShape(PLATE_SIZE, 0.24);
  const rawGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.022,
    bevelSegments: 8,
    curveSegments: 20,
  });

  rawGeometry.center();
  rawGeometry.rotateX(-Math.PI / 2);
  rawGeometry.deleteAttribute("uv");
  rawGeometry.deleteAttribute("normal");

  const geometry = mergeVertices(rawGeometry, 1e-4);
  rawGeometry.dispose();
  geometry.computeVertexNormals();

  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const light = new THREE.Color(palette.light);
  const mid = new THREE.Color(palette.mid);
  const dark = new THREE.Color(palette.dark);
  const mixed = new THREE.Color();

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const t = THREE.MathUtils.clamp(
      0.5 + ((x / PLATE_SIZE) * direction[0] + (z / PLATE_SIZE) * direction[1]) * 1.15,
      0,
      1
    );

    if (t < 0.52) {
      mixed.copy(dark).lerp(mid, t / 0.52);
    } else {
      mixed.copy(mid).lerp(light, (t - 0.52) / 0.48);
    }
    colors[index * 3] = mixed.r;
    colors[index * 3 + 1] = mixed.g;
    colors[index * 3 + 2] = mixed.b;
  }

  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function createEnvironmentTexture(renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const base = context.createLinearGradient(0, 0, 0, canvas.height);
  base.addColorStop(0, "#15102d");
  base.addColorStop(0.48, "#090713");
  base.addColorStop(1, "#05040b");
  context.fillStyle = base;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const glow = (
    x: number,
    y: number,
    radius: number,
    inner: string,
    outer: string
  ) => {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(1, outer);
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
  };

  glow(canvas.width * 0.28, canvas.height * 0.25, canvas.width * 0.28, "rgba(255,255,255,0.6)", "rgba(255,255,255,0)");
  glow(canvas.width * 0.7, canvas.height * 0.4, canvas.width * 0.24, "rgba(180,145,255,0.85)", "rgba(180,145,255,0)");
  glow(canvas.width * 0.84, canvas.height * 0.28, canvas.width * 0.18, "rgba(255,105,170,0.6)", "rgba(255,105,170,0)");
  glow(canvas.width * 0.16, canvas.height * 0.62, canvas.width * 0.18, "rgba(52,211,153,0.5)", "rgba(52,211,153,0)");
  glow(canvas.width * 0.55, canvas.height * 0.78, canvas.width * 0.24, "rgba(36,145,255,0.4)", "rgba(36,145,255,0)");

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(texture).texture;
  pmrem.dispose();
  texture.dispose();
  return environment;
}

function createDustTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(205,190,255,0.8)");
  gradient.addColorStop(1, "rgba(205,190,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function easeInOutSine(value: number) {
  return -(Math.cos(Math.PI * value) - 1) / 2;
}

function stepSpring(value: number, velocity: number, target: number, delta: number) {
  const stiffness = 190;
  const damping = 16;
  const acceleration = (target - value) * stiffness - velocity * damping;
  const nextVelocity = velocity + acceleration * delta;
  return [value + nextVelocity * delta, nextVelocity] as const;
}

export default function Finatik3DCanvas({ variant, onUnavailable }: Finatik3DCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      onUnavailable?.();
      return;
    }

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const maxPixelRatio = variant === "landing" ? 1.85 : 1.6;

    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.06;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);

    const environment = createEnvironmentTexture(renderer);
    if (environment) {
      scene.environment = environment;
      scene.environmentIntensity = 0.72;
    }

    const ambient = new THREE.AmbientLight(0xb6a8ff, 0.5);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff8ff, 1.85);
    keyLight.position.set(-3.2, 5.4, 4.2);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xa58cff, 1.15);
    fillLight.position.set(4.2, 2.8, 3.6);
    scene.add(fillLight);

    const pinkRim = new THREE.PointLight(0xff5b9d, 42, 16, 2);
    pinkRim.position.set(3.4, -2.0, -3.2);
    scene.add(pinkRim);

    const greenRim = new THREE.PointLight(0x34d399, 30, 14, 2);
    greenRim.position.set(-4.0, -0.6, -2.8);
    scene.add(greenRim);

    const root = new THREE.Group();
    scene.add(root);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const plateMeshes: THREE.Mesh[] = [];
    const plates: {
      group: THREE.Group;
      mesh: THREE.Mesh;
      baseY: number;
      phase: number;
      offsetY: number;
      velocityY: number;
      rotX: number;
      velocityRotX: number;
      rotZ: number;
      velocityRotZ: number;
      targetOffsetY: number;
      targetRotX: number;
      targetRotZ: number;
    }[] = [];

    PLATES.forEach((plate) => {
      const geometry = createPlateGeometry(plate.palette, plate.direction);
      const material = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.24,
        metalness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.16,
        reflectivity: 0.65,
        envMapIntensity: 1.15,
        emissive: new THREE.Color(plate.palette.mid),
        emissiveIntensity: 0.11,
        transparent: true,
        opacity: 0.9,
        depthWrite: true,
      });
      geometries.push(geometry);
      materials.push(material);

      const mesh = new THREE.Mesh(geometry, material);
      const group = new THREE.Group();
      group.add(mesh);
      group.position.y = plate.y;

      root.add(group);
      plateMeshes.push(mesh);
      plates.push({
        group,
        mesh,
        baseY: plate.y,
        phase: plate.phase,
        offsetY: 0,
        velocityY: 0,
        rotX: 0,
        velocityRotX: 0,
        rotZ: 0,
        velocityRotZ: 0,
        targetOffsetY: 0,
        targetRotX: 0,
        targetRotZ: 0,
      });
    });

    const dustTexture = createDustTexture();
    const dustCount = coarsePointer ? 34 : 62;
    const dustPositions = new Float32Array(dustCount * 3);
    const dustRandom = seededRandom(211);
    for (let index = 0; index < dustCount; index += 1) {
      const radius = 1.5 + dustRandom() * 2.8;
      const theta = dustRandom() * Math.PI * 2;
      const phi = Math.acos(2 * dustRandom() - 1);
      dustPositions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      dustPositions[index * 3 + 1] = radius * Math.cos(phi) * 0.62;
      dustPositions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    }
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    const dustMaterial = new THREE.PointsMaterial({
      color: 0xd9ceff,
      size: 0.055,
      map: dustTexture ?? undefined,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    geometries.push(dustGeometry);
    materials.push(dustMaterial);
    const dust = new THREE.Points(dustGeometry, dustMaterial);
    scene.add(dust);

    let width = 1;
    let height = 1;
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerInside = false;

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      pointerInside = inside;
      if (!inside) return;
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };
    const onPointerLeave = () => {
      pointerInside = false;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);

    let scrollProgress = 0;
    const updateScrollProgress = () => {
      if (variant !== "landing") return;
      const range = Math.max(window.innerHeight * 0.8, 1);
      scrollProgress = THREE.MathUtils.clamp(window.scrollY / range, 0, 1);
    };
    updateScrollProgress();
    window.addEventListener("scroll", updateScrollProgress, { passive: true });
    window.addEventListener("resize", updateScrollProgress);

    // Isometric elevation like the brand icon: atan(1 / sqrt(2)).
    const ISOMETRIC_ELEVATION = Math.atan(1 / Math.SQRT2);

    const updateCamera = (elapsed: number, progress: number) => {
      const minDimension = Math.min(width, height);
      const sizeCapScale = Math.max(
        1,
        minDimension / (variant === "auth" ? 620 : 760)
      );

      if (variant === "auth") {
        const aspect = width / Math.max(height, 1);
        const azimuth = Math.sin(elapsed * 0.11) * 0.09;
        const elevation = ISOMETRIC_ELEVATION + Math.sin(elapsed * 0.16) * 0.03;
        const radius =
          Math.max(4.45, 4.36 / Math.max(aspect, 0.1)) * sizeCapScale -
          Math.sin(elapsed * 0.13) * 0.05;
        camera.position.set(
          radius * Math.cos(elevation) * Math.sin(azimuth),
          radius * Math.sin(elevation),
          radius * Math.cos(elevation) * Math.cos(azimuth)
        );
        camera.lookAt(0, 0, 0);
        return;
      }

      const eased = easeInOutSine(progress);
      const azimuth = eased * Math.PI * 1.25 + Math.sin(elapsed * 0.14) * 0.06;
      const elevation =
        ISOMETRIC_ELEVATION -
        Math.sin(eased * Math.PI) * 0.2 +
        Math.sin(elapsed * 0.16) * 0.02;
      const radius =
        (5.9 - Math.sin(eased * Math.PI) * 1.0 + eased * 0.25) * sizeCapScale;
      camera.position.set(
        radius * Math.cos(elevation) * Math.sin(azimuth),
        radius * Math.sin(elevation),
        radius * Math.cos(elevation) * Math.cos(azimuth)
      );
      camera.lookAt(0, 0, 0);
    };

    const updateInteraction = () => {
      for (const plate of plates) {
        plate.targetOffsetY = 0;
        plate.targetRotX = 0;
        plate.targetRotZ = 0;
      }
      if (!pointerInside || reduceMotion) return;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(plateMeshes, false);
      if (!hits.length) return;

      const hit = hits[0];
      const plateIndex = plateMeshes.indexOf(hit.object as THREE.Mesh);
      const plate = plates[plateIndex];
      if (!plate) return;

      const localPoint = plate.group.worldToLocal(hit.point.clone());
      const nx = THREE.MathUtils.clamp(localPoint.x / PLATE_HALF_SIZE, -1, 1);
      const nz = THREE.MathUtils.clamp(localPoint.z / PLATE_HALF_SIZE, -1, 1);

      plate.targetOffsetY = -0.075;
      plate.targetRotX = nz * 0.14;
      plate.targetRotZ = -nx * 0.14;
    };

    const applyStaticPose = () => {
      updateCamera(0.7, scrollProgress);
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      plates.forEach((plate) => {
        plate.group.position.set(0, plate.baseY, 0);
        plate.group.rotation.set(0, 0, 0);
        plate.group.scale.setScalar(1);
      });
      dust.rotation.set(0, 0, 0);
      dustMaterial.opacity = 0.5;
      pinkRim.position.x = 3.4;
      greenRim.position.x = -4.0;
    };

    const applyAnimatedPose = (time: number) => {
      root.position.y = Math.sin(time * 0.5) * 0.055;
      root.rotation.y = Math.sin(time * 0.2) * 0.045;
      root.rotation.z = Math.sin(time * 0.18) * 0.012;

      plates.forEach((plate, index) => {
        const bob = Math.sin(time * 0.65 + plate.phase) * 0.035;
        plate.group.position.x = Math.sin(time * 0.3 + plate.phase) * 0.02;
        plate.group.position.y = plate.baseY + bob + plate.offsetY;
        plate.group.position.z = Math.cos(time * 0.26 + plate.phase) * 0.018;
        plate.group.rotation.y = Math.sin(time * 0.32 + plate.phase) * 0.045;
        plate.group.rotation.x = Math.sin(time * 0.25 + plate.phase * 0.7) * 0.035 + plate.rotX;
        plate.group.rotation.z = Math.sin(time * 0.21 + plate.phase * 0.5) * 0.02 + plate.rotZ;
        plate.group.scale.setScalar(1 + Math.sin(time * 0.55 + index) * 0.008);
      });

      dust.rotation.y = time * 0.035;
      dust.rotation.x = Math.sin(time * 0.12) * 0.08;
      dustMaterial.opacity = 0.48 + Math.sin(time * 0.7) * 0.08;

      pinkRim.position.x = 3.4 + Math.sin(time * 0.25) * 0.5;
      greenRim.position.x = -4.0 + Math.cos(time * 0.22) * 0.45;
    };

    const renderOnce = () => {
      applyStaticPose();
      renderer.render(scene, camera);
    };

    let rafId = 0;
    let running = false;
    let lastTime = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      if (!running) return;
      const delta = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += delta;
      const physicsDelta = Math.min(delta, 1 / 30);

      if (variant === "landing") {
        const range = Math.max(window.innerHeight * 0.8, 1);
        const target = THREE.MathUtils.clamp(window.scrollY / range, 0, 1);
        scrollProgress += (target - scrollProgress) * Math.min(1, delta * 5.5);
      }

      updateCamera(elapsed, scrollProgress);
      updateInteraction();

      for (const plate of plates) {
        [plate.offsetY, plate.velocityY] = stepSpring(
          plate.offsetY,
          plate.velocityY,
          plate.targetOffsetY,
          physicsDelta
        );
        [plate.rotX, plate.velocityRotX] = stepSpring(
          plate.rotX,
          plate.velocityRotX,
          plate.targetRotX,
          physicsDelta
        );
        [plate.rotZ, plate.velocityRotZ] = stepSpring(
          plate.rotZ,
          plate.velocityRotZ,
          plate.targetRotZ,
          physicsDelta
        );
      }

      applyAnimatedPose(elapsed);
      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (reduceMotion || running || document.hidden) return;
      running = true;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      running = false;
      window.cancelAnimationFrame(rafId);
    };

    if (reduceMotion) {
      renderOnce();
    } else {
      startLoop();
    }

    let visible = true;
    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (reduceMotion) return;
        if (visible && !document.hidden) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.01 }
    );
    intersectionObserver.observe(canvas);

    const onVisibilityChange = () => {
      if (reduceMotion) return;
      if (document.hidden) {
        stopLoop();
      } else if (visible) {
        startLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("scroll", updateScrollProgress);
      window.removeEventListener("resize", updateScrollProgress);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      dustTexture?.dispose();
      environment?.dispose();
      renderer.dispose();
    };
  }, [onUnavailable, variant]);

  return <canvas ref={canvasRef} className="finatik-3d-canvas" aria-hidden />;
}
