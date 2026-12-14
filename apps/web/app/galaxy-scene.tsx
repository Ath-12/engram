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
import { makeBloom, makeNebula } from './galaxy-effects';
import {
  createQualityController,
  galaxyQuality,
  placeLabel,
  type LabelBox,
} from './galaxy-quality';

type View = {
  focused: string | null;
  source: string | null;
  titles: ReadonlyMap<string, string>;
  selected: string | null;
  matches: ReadonlySet<string>;
  reduced: boolean;
  paused: boolean;
  showIntro: boolean;
  command: { action: 'in' | 'out' | 'reset' };
};
type GalaxyProps = View & {
  brains: MapBrain[];
  onFocus: (brainId: string, sourceId?: string) => void;
  onNote: (id: string, trigger?: HTMLElement) => void;
  onNear: (brainId: string, sourceId: string, ids: string[]) => void;
  onIntro: () => void;
  onUnavailable: (value: boolean) => void;
};
type Star = {
  key: string;
  position: Vector3;
  brain: number;
  source?: string;
  note?: string;
  kind: number;
};
type Link = {
  start: Vector3;
  end: Vector3;
  brain: number | null;
  source?: string;
};
const backdrop = new Color('#aaccff');
const cameraDirection = new Vector3(0.23, 0.34, 1).normalize();

const pointVertex = `
  attribute vec3 tint;
  attribute float strength;
  attribute float diameter;
  attribute float kind;
  attribute float indexValue;
  uniform float pixelRatio;
  uniform float focusDepth;
  uniform float span;
  uniform float clock;
  uniform float moving;
  uniform float hoverIndex;
  varying vec3 starColor;
  varying float starStrength;
  varying float starKind;
  void main() {
    vec4 positionView = modelViewMatrix * vec4(position, 1.0);
    float depth = -positionView.z;
    float scale = kind < 0.0 ? 1.0 : clamp(sqrt(focusDepth / max(depth, 0.02)), 0.62, 1.75);
    float fog = kind < 0.0 ? 1.0 : mix(1.0, 0.29, smoothstep(0.0, span * 1.85, depth - focusDepth + span * 0.18));
    float sparkle = 1.0 + moving * 0.22 * sin(clock * (1.1 + mod(indexValue, 11.0) * 0.13) + indexValue * 2.399);
    float hovered = 1.0 - step(0.1, abs(indexValue - hoverIndex));
    float pulse = hovered * (0.3 + moving * (0.2 + 0.16 * sin(clock * 5.0)));
    starColor = tint;
    starStrength = strength * fog * sparkle * (1.0 + pulse);
    starKind = kind;
    gl_Position = projectionMatrix * positionView;
    gl_PointSize = max(1.0, diameter * pixelRatio * scale * (1.0 + pulse * 0.35));
  }
`;
const pointFragment = `
  varying vec3 starColor;
  varying float starStrength;
  varying float starKind;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float distanceToCenter = length(uv) * 2.0;
    float halo = pow(max(0.0, 1.0 - distanceToCenter), 2.5);
    float disc = 1.0 - smoothstep(0.085, 0.20, distanceToCenter);
    float spark = (1.0 - smoothstep(0.0, 0.14, min(abs(uv.x), abs(uv.y)) * 10.0)) * halo;
    float core = max(starKind, 0.0);
    float hotCenter = (1.0 - smoothstep(0.035, 0.10, distanceToCenter)) * core;
    gl_FragColor = vec4(mix(starColor, vec3(1.0), hotCenter), (halo * 0.66 + disc * 0.94 + spark * core * 0.49) * starStrength);
    #include <colorspace_fragment>
  }
`;
const lineVertex = `
  attribute vec3 tint;
  attribute float strength;
  varying vec3 linkColor;
  varying float linkStrength;
  uniform float focusDepth;
  uniform float span;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    linkColor = tint;
    linkStrength = strength * mix(1.0, 0.24, smoothstep(0.0, span * 2.0, -view.z - focusDepth));
    gl_Position = projectionMatrix * view;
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

function sphereAround(points: Vector3[]) {
  return new Box3().setFromPoints(points).getBoundingSphere(new Sphere());
}

function noteKey(brain: string, note: string) {
  return brain + ':' + note;
}
function sourceKey(brain: string, source: string) {
  return brain + ':' + source;
}

function buildPositions(brains: MapBrain[]) {
  const stars: Star[] = [];
  const links: Link[] = [];
  const sources = new Map<string, Sphere>();
  const clusters = brains.map((brain, index) => {
    const points = brain.points.map(({ x, y, z }) => new Vector3(x, y, z));
    const center = points
      .reduce((sum, point) => sum.add(point), new Vector3())
      .divideScalar(points.length);
    const sphere = new Sphere(
      center,
      Math.max(...points.map((point) => center.distanceTo(point))),
    );
    stars.push({ key: brain.id, position: center, brain: index, kind: 1 });
    for (const source of brain.sources) {
      const key = sourceKey(brain.id, source.id);
      const position = new Vector3(...source.center);
      const memberPositions = source.notes.map(
        ({ x, y, z }) => new Vector3(x, y, z),
      );
      sources.set(
        key,
        new Sphere(
          position,
          Math.max(
            0,
            ...memberPositions.map((member) => position.distanceTo(member)),
          ),
        ),
      );
      stars.push({
        key,
        position,
        brain: index,
        source: source.id,
        kind: 0.58,
      });
      links.push({
        start: center,
        end: position,
        brain: index,
        source: source.id,
      });
      memberPositions.forEach((member, memberIndex) => {
        const note = source.notes[memberIndex].note_id;
        stars.push({
          key: noteKey(brain.id, note),
          position: member,
          brain: index,
          source: source.id,
          note,
          kind: 0.14,
        });
        links.push({
          start: position,
          end: member,
          brain: index,
          source: source.id,
        });
        let nearest: Vector3 | undefined;
        let distance = Infinity;
        // Only look backward so each additional edge is drawn once.
        for (let candidate = 0; candidate < memberIndex; candidate++) {
          const other = memberPositions[candidate];
          const next = member.distanceToSquared(other);
          if (next < distance) {
            nearest = other;
            distance = next;
          }
        }
        if (nearest)
          links.push({
            start: member,
            end: nearest,
            brain: index,
            source: source.id,
          });
      });
    }
    return sphere;
  });
  clusters.slice(1).forEach(({ center }, index) => {
    links.push({ start: clusters[index].center, end: center, brain: null });
  });
  return { clusters, stars, links, sources };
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
    new BufferAttribute(new Float32Array(stars.map(({ kind }) => kind)), 1),
  );
  geometry.setAttribute(
    'indexValue',
    new BufferAttribute(
      new Float32Array(
        stars.map(({ kind }, index) => (kind < 0 ? 300 + index : index)),
      ),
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
  const stars = Array.from({ length: 410 }, (_, index) => ({
    key: String(index),
    position: new Vector3((random() - 0.5) * 2.6, (random() - 0.5) * 1.4, -1),
    brain: 0,
    kind: -1,
  }));
  const layer = makeStars(stars, [backdrop], material);
  stars.forEach((_, index) => {
    layer.opacity.setX(index, 0.15 + random() * 0.45);
    layer.size.setX(index, 2.3 + random() * 4);
  });
  layer.mesh.frustumCulled = false;
  layer.mesh.renderOrder = -3;
  camera.add(layer.mesh);
  return layer.mesh.geometry;
}

function mountGalaxy(
  root: HTMLDivElement,
  initial: GalaxyProps,
  latest: () => GalaxyProps,
) {
  const { brains } = initial;
  const renderer = new WebGLRenderer({ antialias: false, alpha: false });
  renderer.setClearColor('#030610');
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  root.prepend(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(46, 1);
  scene.add(camera);
  const controls = new OrbitControls(camera, canvas);
  controls.autoRotateSpeed = 0.66;
  controls.enablePan = false;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 0.78;
  const { clusters, stars, links, sources } = buildPositions(brains);
  const overview = sphereAround(stars.map(({ position }) => position));
  const span = Math.max(overview.radius, 0.25);
  camera.near = Math.min(span / 240, 0.05);
  camera.far = Math.max(span * 40, 10);
  controls.minDistance = span * 0.03;
  controls.maxDistance = span * 12;
  const grid = new GridHelper(span * 3.1, 12, '#263856', '#1b2b46');
  grid.position.copy(overview.center).add(new Vector3(0, -span * 0.8, 0));
  grid.material.transparent = true;
  grid.material.opacity = 0.17;
  grid.material.depthWrite = false;
  grid.renderOrder = -1;
  scene.add(grid);

  const clouds = makeNebula(brains, span);
  scene.add(clouds);
  const bloom = makeBloom(renderer);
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
  const depth = { value: span };
  const linkMaterial = new ShaderMaterial({
    vertexShader: lineVertex,
    fragmentShader: lineFragment,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    uniforms: { focusDepth: depth, span: { value: span } },
  });
  scene.add(new LineSegments(linksGeometry, linkMaterial));
  const starMaterial = new ShaderMaterial({
    vertexShader: pointVertex,
    fragmentShader: pointFragment,
    transparent: true,
    uniforms: {
      pixelRatio: { value: 1 },
      focusDepth: depth,
      span: { value: span },
      clock: { value: 0 },
      moving: { value: 0 },
      hoverIndex: { value: -1 },
    },
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = makeStars(stars, colors, starMaterial);
  points.mesh.layers.enable(1);
  scene.add(points.mesh);
  const background = addBackdrop(camera, starMaterial);
  const labels = new Map(
    [...root.querySelectorAll<HTMLButtonElement>('[data-node-key]')].map(
      (label) => [label.dataset.nodeKey, label],
    ),
  );
  const zoom = root.querySelector<HTMLElement>('.map-axis');
  let width = 1;
  let height = 1;
  let focused = -1;
  let view = initial;
  let flight: { center: Vector3; position: Vector3 } | null = null;
  let manual = false;
  let first = true;
  let dirty = true;
  let labelDirty = true;
  let lastNear = '';
  let request = 0;
  let latestFrame: number | undefined;
  let dpr = 1;
  let bloomAge = 0;
  let bloomInvalid = true;
  const small = matchMedia('(max-width: 620px)').matches;
  const quality = createQualityController(small ? 2 : 3, small ? 34 : 22);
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
    return fit(span * (camera.aspect >= 1 ? 0.76 : 0.9));
  }

  function sourceTarget() {
    return view.focused && view.source
      ? sources.get(sourceKey(view.focused, view.source))
      : undefined;
  }

  function sourceDistance(target: Sphere) {
    return Math.max(fit(target.radius), overviewDistance() / 5.4);
  }

  function focusScene(reset: boolean) {
    const source = sourceTarget();
    const target = source ?? clusters[focused] ?? overview;
    const distance = source
      ? sourceDistance(source)
      : focused === -1
        ? overviewDistance()
        : Math.max(fit(target.radius), overviewDistance() / 2.8);
    const direction = reset
      ? cameraDirection
      : vector.copy(camera.position).sub(controls.target).normalize();
    const position = target.center.clone().addScaledVector(direction, distance);
    if (view.reduced || view.paused || first) {
      controls.target.copy(target.center);
      camera.position.copy(position);
      flight = null;
    } else {
      flight = { center: target.center, position };
    }
    dirty = labelDirty = true;
  }

  function setView(next: GalaxyProps) {
    const previous = view;
    view = next;
    const nextFocus = brains.findIndex(({ id }) => id === next.focused);
    const changed = focused !== nextFocus || previous.source !== next.source;
    focused = nextFocus;
    if (changed || ((next.reduced || next.paused) && flight)) focusScene(false);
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
    stars.forEach((star, index) => {
      const match = star.note
        ? next.matches.has(star.note)
        : star.source
          ? brains[star.brain].sources
              .find(({ id }) => id === star.source)
              ?.notes.some(({ note_id }) => next.matches.has(note_id))
          : brains[star.brain].points.some(({ note_id }) =>
              next.matches.has(note_id),
            );
      const active =
        focused === -1 ||
        (star.brain === focused &&
          (!next.source || !star.source || next.source === star.source));
      const opacity = star.note
        ? active
          ? next.matches.size
            ? 0.37
            : 0.85
          : 0.07
        : star.source
          ? focused === star.brain && !next.source
            ? 1.08
            : 0.12
          : active
            ? 1.18
            : 0.15;
      points.opacity.setX(index, match ? (active ? 1.5 : 0.55) : opacity);
      points.size.setX(
        index,
        star.note
          ? match
            ? 33
            : next.source
              ? 27
              : 21
          : star.source
            ? active
              ? 48
              : 17
            : active
              ? 103
              : 17,
      );
    });
    links.forEach(({ brain, source }, index) => {
      const active =
        focused === -1 ||
        (brain === focused && (!next.source || next.source === source));
      const strength =
        brain === null
          ? focused === -1
            ? 0.085
            : 0.012
          : active
            ? 0.16
            : 0.023;
      linkOpacity.setX(index * 2, strength);
      linkOpacity.setX(index * 2 + 1, strength);
    });
    points.opacity.needsUpdate =
      points.size.needsUpdate =
      linkOpacity.needsUpdate =
        true;
    bloomInvalid = true;
    dirty = labelDirty = true;
  }

  function resizeEffects() {
    const tier = quality.tier;
    dpr = Math.min(window.devicePixelRatio || 1, galaxyQuality[tier].dpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    bloom.resize(width, height, tier);
    clouds.material.uniforms.detail.value = galaxyQuality[tier].cloudDetail;
    root.dataset.effectQuality = String(tier);
    bloomInvalid = true;
    dirty = true;
  }

  function resize() {
    if (root.clientWidth === width && root.clientHeight === height) return;
    width = root.clientWidth || 1;
    height = root.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    resizeEffects();
    focusScene(true);
  }

  function noteLabelsNear() {
    const target = sourceTarget();
    return (
      !!target &&
      camera.position.distanceTo(controls.target) <=
        sourceDistance(target) * 1.13
    );
  }

  function eligible(star: Star, near: boolean) {
    if (focused < 0) return !star.source;
    if (star.brain !== focused) return false;
    if (!view.source) return !!star.source && !star.note;
    return near && star.source === view.source && !!star.note;
  }

  function project(star: Star) {
    vector.copy(star.position).project(camera);
    return {
      x: ((vector.x + 1) * width) / 2,
      y: ((1 - vector.y) * height) / 2,
      depth: vector.z,
    };
  }

  function placeSceneLabels(near: boolean) {
    const viewport = root.getBoundingClientRect();
    const occupied: LabelBox[] = [
      ...root.parentElement!.querySelectorAll<HTMLElement>('[data-occlusion]'),
    ]
      .filter(
        (panel) =>
          !panel.hidden &&
          !(view.selected && panel.classList.contains('map-list')),
      )
      .map((panel) => {
        const box = panel.getBoundingClientRect();
        return {
          left: box.left - viewport.left,
          top: box.top - viewport.top,
          right: box.right - viewport.left,
          bottom: box.bottom - viewport.top,
        };
      });
    const candidates = stars
      .filter((star) => eligible(star, near))
      .map((star) => ({ star, ...project(star) }))
      .filter(
        ({ x, y, depth }) =>
          Math.abs(depth) <= 1 && x > 0 && x < width && y > 0 && y < height,
      )
      .sort(
        (a, b) =>
          Number(b.star.note === view.selected) -
            Number(a.star.note === view.selected) ||
          Number(view.matches.has(b.star.note ?? '')) -
            Number(view.matches.has(a.star.note ?? '')) ||
          a.depth - b.depth ||
          a.star.key.localeCompare(b.star.key),
      );
    const visible = new Set<string>();
    const needTitles: string[] = [];
    for (const { star, x, y } of candidates) {
      const label = labels.get(star.key);
      if (!label || visible.size >= (small ? 12 : 20)) continue;
      const labelWidth = Math.min(
        small ? 132 : 186,
        Math.max(40, (label.textContent?.length ?? 0) * 6.7 + 17),
      );
      const placement = placeLabel(
        x,
        y,
        labelWidth,
        25,
        { left: 8, top: 8, right: width - 8, bottom: height - 8 },
        occupied,
        star.note ? 9 : star.source ? 12 : 15,
      );
      if (!placement) continue;
      visible.add(star.key);
      occupied.push(placement);
      label.style.width = labelWidth + 'px';
      label.style.transform =
        'translate(' + placement.left + 'px,' + placement.top + 'px)';
      if (star.note) needTitles.push(star.note);
    }
    for (const [key, label] of labels) label.hidden = !key || !visible.has(key);
    const nextNear =
      near && !flight && !manual ? needTitles.sort().join(',') : '';
    const requestKey =
      (view.focused ?? '') + ':' + (view.source ?? '') + ':' + nextNear;
    if (
      lastNear !== requestKey &&
      view.focused &&
      view.source &&
      !manual &&
      !flight
    ) {
      lastNear = requestKey;
      latest().onNear(
        view.focused,
        view.source,
        nextNear ? nextNear.split(',') : [],
      );
    }
  }

  let pointer: { id: number; x: number; y: number; moved: boolean } | null =
    null;
  function hit(event: PointerEvent) {
    const rect = root.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const near = noteLabelsNear();
    let nearest = -1;
    let best = event.pointerType === 'touch' ? 23 : 16;
    stars.forEach((star, index) => {
      if (!eligible(star, near)) return;
      const point = project(star);
      if (Math.abs(point.depth) > 1) return;
      const distance = Math.hypot(x - point.x, y - point.y);
      if (distance < best) {
        nearest = index;
        best = distance;
      }
    });
    return nearest;
  }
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
    if (!pointer && event.pointerType === 'mouse') {
      const target = hit(event);
      starMaterial.uniforms.hoverIndex.value = target;
      canvas.style.cursor = target < 0 ? 'grab' : 'pointer';
      dirty = true;
    }
  }
  function clearPointer() {
    pointer = null;
  }
  function leave() {
    starMaterial.uniforms.hoverIndex.value = -1;
    dirty = true;
  }
  function pick(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return;
    move(event);
    const moved = pointer.moved;
    clearPointer();
    if (moved) return;
    const nearest = stars[hit(event)];
    if (nearest?.note) latest().onNote(nearest.note);
    else if (nearest)
      latest().onFocus(brains[nearest.brain].id, nearest.source);
  }
  function start() {
    manual = true;
    flight = null;
    latest().onIntro();
  }
  function end() {
    manual = false;
    dirty = labelDirty = true;
  }
  function change() {
    dirty = labelDirty = true;
  }
  function lost() {
    latest().onUnavailable(true);
  }
  function visibility() {
    quality.resetSamples();
    latestFrame = undefined;
    dirty = true;
  }

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', pick);
  canvas.addEventListener('pointercancel', clearPointer);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('webglcontextlost', lost);
  document.addEventListener('visibilitychange', visibility);
  controls.addEventListener('start', start);
  controls.addEventListener('end', end);
  controls.addEventListener('change', change);
  resize();
  first = false;
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  const panelObserver = new ResizeObserver(change);
  for (const panel of root.parentElement!.querySelectorAll('[data-occlusion]'))
    panelObserver.observe(panel);
  setView(initial);
  let introStarted = false;
  let lastLabelTime = 0;
  let animationClock = 0;

  function frame(time: number) {
    request = requestAnimationFrame(frame);
    if (document.hidden) return;
    const interval = time - (latestFrame ?? time);
    latestFrame = time;
    const step = Math.min(0.05, interval / 1000);
    if (
      !introStarted &&
      !view.reduced &&
      !view.paused &&
      view.showIntro &&
      focused < 0 &&
      !manual &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      introStarted = true;
      camera.position
        .copy(overview.center)
        .addScaledVector(cameraDirection, overviewDistance() * 1.65);
      focusScene(true);
      latest().onIntro();
    }
    const moving = flight;
    if (moving) {
      const amount = 1 - Math.exp(-step * 5);
      camera.position.lerp(moving.position, amount);
      controls.target.lerp(moving.center, amount);
      if (
        camera.position.distanceTo(moving.position) < span * 0.001 &&
        controls.target.distanceTo(moving.center) < span * 0.001
      ) {
        camera.position.copy(moving.position);
        controls.target.copy(moving.center);
        flight = null;
        labelDirty = true;
      }
    }
    const atmospheric = !view.reduced && !view.paused;
    controls.autoRotate = focused === -1 && atmospheric && !manual && !moving;
    controls.update(step);
    if (!dirty && !moving && !atmospheric && !labelDirty) return;
    if (atmospheric && !manual && !moving && interval > 0) {
      const tier = quality.tier;
      if (quality.sample(interval) !== tier) resizeEffects();
    }
    dirty = false;
    starMaterial.uniforms.moving.value = atmospheric ? 1 : 0;
    if (atmospheric) animationClock += step;
    starMaterial.uniforms.clock.value = animationClock;
    depth.value = camera.position.distanceTo(controls.target);
    if (labelDirty && (time - lastLabelTime > 35 || !controls.autoRotate)) {
      placeSceneLabels(noteLabelsNear());
      labelDirty = false;
      lastLabelTime = time;
    }
    const ratio = (overviewDistance() / depth.value).toFixed(1);
    if (zoom && zoom.dataset.zoom !== ratio) {
      zoom.dataset.zoom = ratio;
      zoom.textContent = 'X / Y / Z    ' + ratio + '×';
    }
    bloom.render(
      scene,
      camera,
      (pixels, screenHeight) => {
        starMaterial.uniforms.pixelRatio.value = pixels;
        clouds.material.uniforms.screenHeight.value = screenHeight;
      },
      dpr,
      bloomInvalid || bloomAge === 0 || !!moving || manual || !atmospheric,
    );
    bloomInvalid = false;
    bloomAge = (bloomAge + 1) % galaxyQuality[quality.tier].bloomInterval;
  }
  request = requestAnimationFrame(frame);
  return {
    setView,
    destroy() {
      cancelAnimationFrame(request);
      observer.disconnect();
      panelObserver.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      controls.dispose();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', pick);
      canvas.removeEventListener('pointercancel', clearPointer);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('webglcontextlost', lost);
      [
        points.mesh.geometry,
        background,
        linksGeometry,
        grid.geometry,
        starMaterial,
        linkMaterial,
        grid.material,
        clouds.geometry,
        clouds.material,
      ].forEach((item) => item.dispose());
      bloom.dispose();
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
      galaxy.current = mountGalaxy(
        root.current,
        latest.current,
        () => latest.current,
      );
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
      role="region"
      aria-label="3D galaxy"
    >
      {brains.map((brain) => (
        <div key={brain.id}>
          <button
            hidden
            type="button"
            className="map-node-label"
            data-node-key={brain.id}
            onClick={() => props.onFocus(brain.id)}
          >
            {brain.name}
          </button>
          {brain.sources.map((source) => (
            <div key={source.id}>
              <button
                hidden
                type="button"
                className="map-node-label source-label"
                data-node-key={sourceKey(brain.id, source.id)}
                onClick={() => props.onFocus(brain.id, source.id)}
              >
                {source.label}
              </button>
              {source.notes.map(({ note_id }, index) => (
                <button
                  hidden
                  type="button"
                  key={note_id}
                  className="map-node-label note-label"
                  data-node-key={noteKey(brain.id, note_id)}
                  onClick={(event) =>
                    props.onNote(note_id, event.currentTarget)
                  }
                >
                  {props.titles.get(note_id) || 'Note ' + (index + 1)}
                </button>
              ))}
            </div>
          ))}
        </div>
      ))}
      <span aria-hidden="true" className="map-axis">
        X / Y / Z
      </span>
    </div>
  );
}
