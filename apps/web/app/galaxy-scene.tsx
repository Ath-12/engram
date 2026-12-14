'use client';

import { useEffect, useRef } from 'react';
import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  GridHelper,
  LineSegments,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { MapBrain } from './map-model';

type View = {
  focused: string | null;
  matches: ReadonlySet<string>;
  reduced: boolean;
  paused: boolean;
  command: { action: 'in' | 'out' | 'reset' };
};
type GalaxyProps = View & {
  brains: MapBrain[];
  onFocus: (id: string) => void;
  onNote: (id: string) => void;
  onUnavailable: (value: boolean) => void;
};
const pointVertex = `
  attribute vec3 tint;
  attribute float strength;
  attribute float diameter;
  attribute float kind;
  uniform float pixelRatio;
  varying vec3 starColor;
  varying float starStrength;
  varying float starKind;
  void main() {
    starColor = tint;
    starStrength = strength;
    starKind = kind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = diameter * pixelRatio;
  }
`;
const pointFragment = `
  varying vec3 starColor;
  varying float starStrength;
  varying float starKind;
  void main() {
    float distanceToCenter = length(gl_PointCoord - 0.5) * 2.0;
    float halo = pow(max(0.0, 1.0 - distanceToCenter), 2.5);
    float disc = 1.0 - smoothstep(0.10, 0.22, distanceToCenter);
    float hotCenter = 1.0 - smoothstep(0.045, 0.115, distanceToCenter);
    vec3 tint = mix(starColor, vec3(1.0), hotCenter * starKind);
    gl_FragColor = vec4(tint, (halo * 0.65 + disc * 0.9) * starStrength);
    #include <colorspace_fragment>
  }
`;
const lineVertex = `
  attribute vec3 tint;
  attribute float strength;
  varying vec3 linkColor;
  varying float linkStrength;
  void main() {
    linkColor = tint;
    linkStrength = strength;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const lineFragment = `
  varying vec3 linkColor;
  varying float linkStrength;
  void main() {
    gl_FragColor = vec4(linkColor, linkStrength);
    #include <colorspace_fragment>
  }
`;

type Star = { position: Vector3; brain: number; noteId?: string };
type Link = { start: Vector3; end: Vector3; brain: number | null };
const backdrop = new Color('#aaccff');
const cameraDirection = new Vector3(0.23, 0.34, 1).normalize();

function sphereAround(points: Vector3[]) {
  return new Box3().setFromPoints(points).getBoundingSphere(new Sphere());
}

function buildPositions(brains: MapBrain[]) {
  const stars: Star[] = [];
  const links: Link[] = [];
  const clusters = brains.map((brain, index) => {
    const points = brain.points.map(({ x, y, z }) => new Vector3(x, y, z));
    const sphere = sphereAround(points);
    const center = points
      .reduce((mean, point) => mean.add(point), new Vector3())
      .divideScalar(points.length);
    sphere.radius += sphere.center.distanceTo(center);
    sphere.center.copy(center);
    stars.push({ position: center, brain: index });
    const linked = new Set<string>();
    points.forEach((position, noteIndex) => {
      stars.push({
        position,
        brain: index,
        noteId: brain.points[noteIndex].note_id,
      });
      links.push({ start: center, end: position, brain: index });
      let nearest = -1;
      let distance = Infinity;
      for (const [otherIndex, other] of points.entries()) {
        if (otherIndex === noteIndex) continue;
        const candidate = position.distanceToSquared(other);
        if (candidate < distance) {
          nearest = otherIndex;
          distance = candidate;
        }
      }
      if (
        nearest !== -1 &&
        !linked.has(
          Math.min(nearest, noteIndex) + ':' + Math.max(nearest, noteIndex),
        )
      ) {
        linked.add(
          Math.min(nearest, noteIndex) + ':' + Math.max(nearest, noteIndex),
        );
        links.push({ start: position, end: points[nearest], brain: index });
      }
    });
    return sphere;
  });
  clusters.slice(1).forEach((cluster, index) => {
    links.push({
      start: clusters[index].center,
      end: cluster.center,
      brain: null,
    });
  });
  if (clusters.length > 2) {
    links.push({
      start: clusters.at(-1)!.center,
      end: clusters[0].center,
      brain: null,
    });
  }
  return { clusters, stars, links };
}

function makeStars(stars: Star[], colors: Color[], material: ShaderMaterial) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array(stars.flatMap(({ position }) => position.toArray())),
      3,
    ),
  );
  geometry.setAttribute(
    'tint',
    new BufferAttribute(
      new Float32Array(stars.flatMap(({ brain }) => colors[brain].toArray())),
      3,
    ),
  );
  geometry.setAttribute(
    'kind',
    new BufferAttribute(
      new Float32Array(stars.map(({ noteId }) => (noteId ? 0.15 : 1))),
      1,
    ),
  );
  const opacity = new BufferAttribute(new Float32Array(stars.length), 1);
  const size = new BufferAttribute(new Float32Array(stars.length), 1);
  geometry.setAttribute('strength', opacity);
  geometry.setAttribute('diameter', size);
  return { mesh: new Points(geometry, material), opacity, size };
}

function addBackdrop(camera: PerspectiveCamera, material: ShaderMaterial) {
  let seed = 9123;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const stars = Array.from({ length: 260 }, () => ({
    position: new Vector3((random() - 0.5) * 2.4, (random() - 0.5) * 1.4, -1),
    brain: 0,
    noteId: 'background',
  }));
  const layer = makeStars(stars, [backdrop], material);
  stars.forEach((_, index) => {
    layer.opacity.setX(index, 0.1 + random() * 0.36);
    layer.size.setX(index, 2.3 + random() * 4);
  });
  layer.mesh.frustumCulled = false;
  layer.mesh.renderOrder = -3;
  camera.add(layer.mesh);
  return layer.mesh.geometry;
}

function mountGalaxy(root: HTMLDivElement, props: GalaxyProps) {
  const { brains } = props;
  const renderer = new WebGLRenderer({ antialias: false, alpha: false });
  renderer.setClearColor('#030610');
  renderer.domElement.setAttribute('aria-hidden', 'true');
  root.prepend(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(46, 1);
  scene.add(camera);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.autoRotateSpeed = 0.85;
  controls.enablePan = false;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 0.78;
  const { clusters, stars, links } = buildPositions(brains);
  const overview = sphereAround(stars.map(({ position }) => position));
  const span = Math.max(overview.radius, 0.25);
  camera.near = Math.min(span / 240, 0.05);
  camera.far = Math.max(span * 40, 10);
  controls.minDistance = span * 0.03;
  controls.maxDistance = span * 12;
  const grid = new GridHelper(span * 3.1, 12, '#263856', '#1b2b46');
  grid.position.copy(overview.center).add(new Vector3(0, -span * 0.8, 0));
  grid.material.transparent = true;
  grid.material.opacity = 0.22;
  grid.material.depthWrite = false;
  grid.renderOrder = -2;
  scene.add(grid);

  const colors = brains.map(({ color }) => new Color(color));
  const linksGeometry = new BufferGeometry();
  linksGeometry.setAttribute(
    'position',
    new BufferAttribute(
      new Float32Array(
        links.flatMap(({ start, end }) => [
          ...start.toArray(),
          ...end.toArray(),
        ]),
      ),
      3,
    ),
  );
  linksGeometry.setAttribute(
    'tint',
    new BufferAttribute(
      new Float32Array(
        links.flatMap(({ brain }) => {
          const rgb = (brain === null ? backdrop : colors[brain]).toArray();
          return [...rgb, ...rgb];
        }),
      ),
      3,
    ),
  );
  const linkOpacity = new BufferAttribute(
    new Float32Array(links.length * 2),
    1,
  );
  linksGeometry.setAttribute('strength', linkOpacity);
  const linkMaterial = new ShaderMaterial({
    vertexShader: lineVertex,
    fragmentShader: lineFragment,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const network = new LineSegments(linksGeometry, linkMaterial);
  network.renderOrder = -1;
  scene.add(network);

  const starMaterial = new ShaderMaterial({
    vertexShader: pointVertex,
    fragmentShader: pointFragment,
    transparent: true,
    uniforms: { pixelRatio: { value: 1 } },
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = makeStars(stars, colors, starMaterial);
  scene.add(points.mesh);
  const background = addBackdrop(camera, starMaterial);
  const labels = Array.from(
    root.querySelectorAll<HTMLButtonElement>('.map-core-label'),
  );
  const zoom = root.querySelector<HTMLElement>('.map-axis');
  let width = 1;
  let height = 1;
  let focused = -1;
  let view = props;
  let flight: { center: Vector3; position: Vector3 } | null = null;
  let manual = false;
  let first = true;
  let dirty = true;
  let request = 0;
  let latestFrame: number | undefined;
  const vector = new Vector3();

  function fit(radius: number) {
    const vertical = (camera.fov * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return (
      (Math.max(radius, span * 0.055) /
        Math.sin(Math.min(vertical, horizontal))) *
      1.1
    );
  }

  function overviewDistance() {
    return fit(span * (camera.aspect >= 1 ? 0.73 : 0.9));
  }

  function focusScene(reset: boolean) {
    const target = clusters[focused] ?? overview;
    const distance =
      focused === -1
        ? overviewDistance()
        : Math.max(fit(target.radius), overviewDistance() / 2.8);
    const direction = reset
      ? cameraDirection
      : vector.copy(camera.position).sub(controls.target).normalize();
    const position = target.center.clone().addScaledVector(direction, distance);
    if (view.reduced || first) {
      controls.target.copy(target.center);
      camera.position.copy(position);
      flight = null;
    } else {
      flight = { center: target.center, position };
    }
  }

  function setView(next: View) {
    const previous = view;
    view = { ...props, ...next };
    const nextFocus = brains.findIndex(({ id }) => id === next.focused);
    const changed = focused !== nextFocus;
    focused = nextFocus;
    if (changed || (next.reduced && flight)) focusScene(false);
    if (next.command !== previous.command) {
      if (next.command.action === 'reset') focusScene(true);
      else {
        flight = null;
        vector.copy(camera.position).sub(controls.target);
        const factor = next.command.action === 'in' ? 1 / 1.35 : 1.35;
        camera.position
          .copy(controls.target)
          .add(
            vector.setLength(
              Math.max(
                controls.minDistance,
                Math.min(controls.maxDistance, vector.length() * factor),
              ),
            ),
          );
      }
    }
    stars.forEach(({ brain, noteId }, index) => {
      const active = focused === -1 || brain === focused;
      const match = !!noteId && next.matches.has(noteId);
      points.opacity.setX(
        index,
        match ? 1.45 : active ? (next.matches.size && noteId ? 0.44 : 1) : 0.14,
      );
      points.size.setX(
        index,
        noteId
          ? match
            ? 32
            : active && focused >= 0
              ? 28
              : 21
          : active
            ? 82
            : 11,
      );
    });
    links.forEach(({ brain }, index) => {
      const strength =
        brain === null
          ? focused >= 0
            ? 0
            : 0.07
          : focused === -1 || brain === focused
            ? 0.13
            : 0.025;
      linkOpacity.setX(index * 2, strength);
      linkOpacity.setX(index * 2 + 1, strength);
    });
    points.opacity.needsUpdate =
      points.size.needsUpdate =
      linkOpacity.needsUpdate =
        true;
    dirty = true;
  }

  function resize() {
    width = root.clientWidth || 1;
    height = root.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      width < 600 ? 1.35 : 1.65,
    );
    starMaterial.uniforms.pixelRatio.value = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    focusScene(true);
    dirty = true;
  }

  let pointer: { id: number; x: number; y: number; moved: boolean } | null =
    null;
  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) {
      if (pointer) pointer.moved = true;
      return;
    }
    pointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
  }
  function move(event: PointerEvent) {
    if (
      pointer?.id === event.pointerId &&
      Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5
    )
      pointer.moved = true;
  }
  function clearPointer() {
    pointer = null;
  }
  function pick(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return;
    move(event);
    const moved = pointer.moved;
    clearPointer();
    if (moved) return;
    const rect = root.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let nearest: Star | undefined;
    let best = event.pointerType === 'touch' ? 22 : 14;
    for (const star of stars) {
      if (
        star.noteId &&
        focused >= 0 &&
        focused !== star.brain &&
        !view.matches.has(star.noteId)
      )
        continue;
      vector.copy(star.position).project(camera);
      if (Math.abs(vector.z) > 1) continue;
      const distance = Math.hypot(
        x - ((vector.x + 1) * width) / 2,
        y - ((1 - vector.y) * height) / 2,
      );
      if (distance < best) {
        nearest = star;
        best = distance;
      }
    }
    if (nearest?.noteId) props.onNote(nearest.noteId);
    else if (nearest) props.onFocus(brains[nearest.brain].id);
  }
  function start() {
    manual = true;
    flight = null;
  }
  function end() {
    manual = false;
  }
  function change() {
    dirty = true;
  }
  function lost() {
    props.onUnavailable(true);
  }
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', pick);
  canvas.addEventListener('pointercancel', clearPointer);
  canvas.addEventListener('webglcontextlost', lost);
  controls.addEventListener('start', start);
  controls.addEventListener('end', end);
  controls.addEventListener('change', change);
  resize();
  first = false;
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  setView(props);

  function frame(time: number) {
    request = requestAnimationFrame(frame);
    const step = Math.min(0.05, (time - (latestFrame ?? time)) / 1000);
    latestFrame = time;
    if (document.hidden) return;
    const moving = flight;
    if (moving) {
      const amount = 1 - Math.exp(-step * 7);
      camera.position.lerp(moving.position, amount);
      controls.target.lerp(moving.center, amount);
      if (
        camera.position.distanceTo(moving.position) < span * 0.001 &&
        controls.target.distanceTo(moving.center) < span * 0.001
      ) {
        camera.position.copy(moving.position);
        controls.target.copy(moving.center);
        flight = null;
      }
    }
    controls.autoRotate =
      focused === -1 && !view.reduced && !view.paused && !manual && !moving;
    controls.update(step);
    if (!dirty && !controls.autoRotate && !moving) return;
    dirty = false;
    renderer.render(scene, camera);
    clusters.forEach(({ center }, index) => {
      vector.copy(center).project(camera);
      const label = labels[index];
      const pixelX = ((vector.x + 1) * width) / 2;
      const pixelY = ((1 - vector.y) * height) / 2;
      label.hidden =
        (focused !== -1 && focused !== index) ||
        Math.abs(vector.z) > 1 ||
        pixelX < 28 ||
        pixelX > width - 28 ||
        pixelY < 18 ||
        pixelY > height - 12;
      if (!label.hidden)
        label.style.transform =
          'translate(' + pixelX + 'px,' + pixelY + 'px) translate(-50%, -100%)';
    });
    const ratio = (
      overviewDistance() / camera.position.distanceTo(controls.target)
    ).toFixed(1);
    if (zoom && zoom.dataset.zoom !== ratio) {
      zoom.dataset.zoom = ratio;
      zoom.textContent = 'X / Y / Z    ' + ratio + '×';
    }
  }
  request = requestAnimationFrame(frame);
  return {
    setView,
    destroy() {
      cancelAnimationFrame(request);
      observer.disconnect();
      controls.dispose();
      controls.removeEventListener('start', start);
      controls.removeEventListener('end', end);
      controls.removeEventListener('change', change);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', pick);
      canvas.removeEventListener('pointercancel', clearPointer);
      canvas.removeEventListener('webglcontextlost', lost);
      [
        points.mesh.geometry,
        background,
        linksGeometry,
        grid.geometry,
        starMaterial,
        linkMaterial,
        grid.material,
      ].forEach((item) => item.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

export default function GalaxyScene(props: GalaxyProps) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const galaxy = useRef<ReturnType<typeof mountGalaxy> | null>(null);
  const { brains, onUnavailable } = props;
  useEffect(() => {
    latest.current = props;
    galaxy.current?.setView(props);
  }, [props]);
  useEffect(() => {
    if (!root.current) return;
    try {
      galaxy.current = mountGalaxy(root.current, latest.current);
      return () => {
        galaxy.current?.destroy();
        galaxy.current = null;
      };
    } catch {
      onUnavailable(true);
    }
  }, [brains, onUnavailable]);

  return (
    <div
      ref={root}
      className="map-galaxy"
      data-highlighted={props.matches.size}
      aria-label="3D galaxy"
    >
      {brains.map((brain) => (
        <button
          hidden
          type="button"
          key={brain.id}
          className="map-core-label"
          disabled={props.focused === brain.id}
          onClick={() => props.onFocus(brain.id)}
        >
          {brain.name}
        </button>
      ))}
      <span aria-hidden="true" className="map-axis">
        X / Y / Z
      </span>
    </div>
  );
}
