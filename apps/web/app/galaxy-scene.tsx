'use client';

import { useLayoutEffect, useRef } from 'react';
import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { groupCount, type MapBrain } from './map-model';
import {
  brainDiameter,
  labelOffsets,
  topicPairs,
  type TopicLink,
} from './galaxy-layout';
import { makeBloom, makeNebula } from './galaxy-effects';
import { fitSphere, freeFrame } from './galaxy-framing';
import { makeOrbits } from './galaxy-orbits';
import { curveThreads, makeLinks, type Link } from './galaxy-links';
import {
  createQualityController,
  galaxyGlowScale,
  galaxyQuality,
  nearestFree,
  overviewStar,
  placeLabel,
  sceneLabelWidth,
  type LabelBox,
  zoomText,
} from './galaxy-quality';

type View = {
  full: boolean;
  hideNames: boolean;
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
  /** The brains belong to the person, so each one shows its whole name. */
  main: boolean;
  links: TopicLink[];
  onHover: (id: string | null) => void;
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
const backdrop = new Color('#aaccff');
const cameraDirection = new Vector3(0.06, 0.12, 1).normalize();

const pointVertex = `
  attribute vec3 tint;
  attribute float strength;
  attribute float diameter;
  attribute float kind;
  attribute float indexValue;
  attribute float activeFlag;
  uniform float arrived;
  uniform float pixelRatio;
  uniform float closeup;
  uniform float focusDepth;
  uniform float span;
  uniform float clock;
  uniform float moving;
  uniform float hoverIndex;
  varying vec3 starColor;
  varying float starStrength;
  varying float starKind;
  void main() {
    vec3 at = position;
    if(kind < 0.0 || (kind < 0.2 && closeup < 0.5)){
      float phase = indexValue*2.399;
      float radius = kind < 0.0 ? 0.004 : span*0.0018;
      at.xy += radius * vec2(sin(clock*0.53+phase),cos(clock*0.41+phase));
    }
    vec4 positionView = modelViewMatrix * vec4(at, 1.0);
    float depth = -positionView.z;
    float scale = kind < 0.0 ? 1.0 : clamp(sqrt(focusDepth / max(depth, 0.02)), 0.62, 1.75);
    float fog = kind < 0.0 ? 1.0 : mix(1.0, 0.29, smoothstep(0.0, span * 1.85, depth - focusDepth + span * 0.18));
    float sparkle = 1.0 + moving * 0.22 * sin(clock * (1.1 + mod(indexValue, 11.0) * 0.13) + indexValue * 2.399);
    float hovered = 1.0 - step(0.1, abs(indexValue - hoverIndex));
    float pulse = step(0.99,kind) * moving * (0.11 + 0.11*sin(clock*1.6+indexValue)) + hovered * (0.3 + moving * (0.2 + 0.16 * sin(clock * 5.0)));
    float hot = activeFlag>1.5 ? arrived : activeFlag;
    vec3 cool = mix(vec3(.025,.40,.85),tint,kind>.95?.64:.18);
    starColor = kind<0. ? tint : mix(cool,vec3(1.,.38,.038),hot);
    starStrength = strength * mix(fog,1.,hot) * sparkle * (1.0 + pulse);
    starKind = kind;
    gl_Position = projectionMatrix * positionView;
    gl_PointSize = max(1.0, diameter * pixelRatio * scale * (1.0 + pulse * 0.35));
  }
`;
const pointFragment = `
  uniform float closeup;
  varying vec3 starColor;
  varying float starStrength;
  varying float starKind;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float distanceToCenter = length(uv) * 2.0;
    float halo = pow(max(0.0, 1.0 - distanceToCenter), 2.5);
    float focused = closeup * step(0.0, starKind);
    float disc = 1.0 - smoothstep(0.055, mix(0.15, 0.23, focused), distanceToCenter);
    float core = max(starKind, 0.0);
    float soft = halo * mix(0.32, 0.16, focused) + disc * 0.78;
    gl_FragColor = vec4(starColor, soft * starStrength * (1.0 + 0.12 * core));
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

function buildPositions(brains: MapBrain[], relationships: TopicLink[]) {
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
    stars.push({
      key: brain.id,
      position: brain.unsorted ? points[0] : center,
      brain: index,
      kind: 1,
    });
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
      });
    }
    return sphere;
  });
  for (const [a, b] of topicPairs(brains, relationships)) {
    links.push({
      start: clusters[a].center,
      end: clusters[b].center,
    });
  }
  return { clusters, stars, links: curveThreads(links), sources };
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
  const active = new BufferAttribute(new Float32Array(stars.length), 1);
  geometry.setAttribute('activeFlag', active);
  geometry.setAttribute('strength', opacity);
  geometry.setAttribute('diameter', size);
  return { mesh: new Points(geometry, material), opacity, size, active };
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
  const { brains, main } = initial;
  root.dataset.ready = 'false';
  root.setAttribute('aria-busy', 'true');
  const renderer = new WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor('#030610');
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  root.prepend(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(46, 1);
  scene.add(camera);
  const controls = new OrbitControls(camera, canvas);
  // OrbitControls measures speed in revolutions per minute.
  controls.autoRotateSpeed = 60 / 90;
  controls.enablePan = false;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI * 0.78;
  const { clusters, stars, links, sources } = buildPositions(
    brains,
    initial.links,
  );
  const overview = new Sphere(new Vector3(), 0);
  overview.radius = stars.reduce(
    (max, star) => Math.max(max, star.position.distanceTo(overview.center)),
    0,
  );
  const span = Math.max(overview.radius, 0.25);
  camera.near = Math.min(span / 240, 0.05);
  camera.far = Math.max(span * 40, 10);
  controls.minDistance = Math.max(span * 0.006, camera.near * 2);
  controls.maxDistance = span * 12;
  const orbits = makeOrbits(span, matchMedia('(max-width: 700px)').matches);
  scene.add(orbits.group);
  const recent = new Set(
    brains.flatMap((b) =>
      b.points.filter((p) => p.recent).map((p) => p.note_id),
    ),
  );
  let destinations: Vector3[] = [];
  let signal = 1;

  const clouds = makeNebula(brains, span);
  scene.add(clouds);
  const bloom = makeBloom(renderer);
  const colors = brains.map(
    ({ color, unsorted }) => new Color(unsorted ? '#83badc' : color),
  );
  const depth = { value: span };
  const constellation = makeLinks(links, new Color('#41cbff'), depth, span);
  scene.add(constellation.mesh);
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
      arrived: { value: 1 },
      hoverIndex: { value: -1 },
      closeup: { value: 0 },
    },
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = makeStars(stars, colors, starMaterial);
  points.mesh.layers.enable(1);
  scene.add(points.mesh);
  const background = addBackdrop(camera, starMaterial);
  const collectLabels = () =>
    new Map(
      [...root.querySelectorAll<HTMLButtonElement>('[data-node-key]')].map(
        (label) => [label.dataset.nodeKey, label],
      ),
    );
  let labels = collectLabels();
  // Group names carry their size, and larger groups get their name first.
  const groupSize = new Map(
    brains.flatMap((brain) =>
      main
        ? brain.sources.map((source) => [
            sourceKey(brain.id, source.id),
            groupCount(source),
          ])
        : [],
    ),
  );
  const ink = document.createElement('canvas').getContext('2d');
  function nameWidth(label: HTMLElement) {
    if (!ink) return 172;
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(label);
    ink.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    return Math.ceil(ink.measureText(label.textContent ?? '').width) + 8;
  }
  const nameWidths = new Map<string, number>();
  if (main)
    for (const { id } of brains) {
      const label = labels.get(id);
      if (label) nameWidths.set(id, nameWidth(label));
    }
  const hint = root.querySelector<HTMLElement>('.topic-hint')!;
  let hoverBrain: number | undefined;
  const compact =
    brains.length > 12 ||
    (brains.length > 6 && matchMedia('(max-width:700px)').matches);
  root.dataset.compact = String(compact);
  const zoom = root.querySelector<HTMLElement>('.map-axis');
  let width = 1;
  let height = 1;
  let focused = -1;
  let view = initial;
  let flight: {
    center: Vector3;
    position: Vector3;
    fromCenter: Vector3;
    fromPosition: Vector3;
    fromOffset: [number, number];
    offset: [number, number];
    duration: number;
    started?: number;
  } | null = null;
  let offset: [number, number] = [0, 0];
  let focusDistance = 1;
  let focusBounds: LabelBox | undefined;
  let manual = false;
  let overviewMoved = false;
  let overviewFrameDistance = 0;
  let first = true;
  let dirty = true;
  let labelDirty = true;
  let hoveredLabel: HTMLElement | null = null;
  let pressedLabel: HTMLElement | null = null;
  let layoutChanged = true;
  let lastNear = '';
  let request = 0;
  let latestFrame: number | undefined;
  let dpr = 1;
  let bloomAge = 0;
  let bloomInvalid = true;
  const small = matchMedia('(max-width: 700px)').matches;
  const quality = createQualityController(3, small ? 34 : 22);
  const vector = new Vector3();

  function overviewDistance() {
    const vertical = (camera.fov * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    return (span * 1.06) / Math.sin(Math.min(vertical, horizontal));
  }

  function sourceTarget() {
    return view.focused && view.source
      ? sources.get(sourceKey(view.focused, view.source))
      : undefined;
  }

  function panelBoxes(): LabelBox[] {
    if (!root.parentElement) return [];
    const viewport = root.getBoundingClientRect();
    return [
      ...root.parentElement!.querySelectorAll<HTMLElement>('[data-occlusion]'),
    ]
      .filter(
        (panel) =>
          !panel.hidden && getComputedStyle(panel).visibility !== 'hidden',
      )
      .map((panel) => {
        const box = panel.getBoundingClientRect();
        return {
          left: box.left - viewport.left,
          top: box.top - viewport.top,
          right: box.right - viewport.left,
          bottom: box.bottom - viewport.top,
        };
      })
      .filter((box) => box.right > box.left && box.bottom > box.top);
  }

  function projectOffset(x: number, y: number) {
    offset = [x, y];
    camera.setViewOffset(width, height, x, y, width, height);
  }

  function focusScene(reset: boolean, intro = false) {
    const source = sourceTarget();

    const matched =
      focused < 0 && view.matches.size
        ? stars
            .filter((star) => star.note && view.matches.has(star.note))
            .map((star) => star.position)
        : [];
    const target =
      source ??
      clusters[focused] ??
      (matched.length ? sphereAround(matched) : overview);
    const mobileOverview = focused === -1 && width <= 700;
    focusBounds =
      focused === -1 && !mobileOverview && !matched.length
        ? undefined
        : freeFrame(width, height, panelBoxes());
    const fit = focusBounds
      ? fitSphere(
          target.radius,
          span * (matched.length ? 0.18 : 0.012),
          camera.fov,
          width,
          height,
          focusBounds,
          camera.near,
        )
      : { distance: overviewDistance(), offsetX: 0, offsetY: 0 };
    focusDistance = Math.max(controls.minDistance, fit.distance);
    controls.maxDistance = mobileOverview
      ? Math.max(span * 12, focusDistance * 1.65)
      : span * 12;
    if (mobileOverview && !matched.length)
      overviewFrameDistance = focusDistance;
    camera.far = Math.max(span * 40, 10, controls.maxDistance * 2);
    const direction = reset
      ? cameraDirection
      : vector.copy(camera.position).sub(controls.target).normalize();
    const position = target.center
      .clone()
      .addScaledVector(direction, focusDistance);
    if (view.reduced || view.paused || first) {
      controls.target.copy(target.center);
      camera.position.copy(position);
      projectOffset(fit.offsetX, fit.offsetY);
      flight = null;
    } else {
      flight = {
        center: target.center,
        position,
        fromCenter: controls.target.clone(),
        fromPosition: camera.position.clone(),
        fromOffset: offset,
        offset: [fit.offsetX, fit.offsetY],
        duration: intro ? 1100 : 400,
      };
    }
    dirty = labelDirty = true;
  }

  function panelChanged() {
    if (!manual && (focused !== -1 || (width <= 700 && !overviewMoved))) {
      const bounds = freeFrame(width, height, panelBoxes());
      if (
        !focusBounds ||
        (['left', 'top', 'right', 'bottom'] as const).some(
          (key) => Math.abs(bounds[key] - focusBounds![key]) > 1,
        )
      )
        focusScene(false);
    }
    dirty = labelDirty = true;
  }

  let tapped: number | undefined;
  let previousCamera:
    | {
        position: Vector3;
        target: Vector3;
        offset: [number, number];
        scale: number;
        moved: boolean;
      }
    | undefined;
  function setView(next: GalaxyProps) {
    const previous = view;
    if (next.full !== previous.full || next.hideNames !== previous.hideNames) {
      leave();
      tapped = undefined;
      hoveredLabel = null;
      layoutChanged = true;
    }
    if (next.full && !previous.full) {
      previousCamera = {
        position: camera.position.clone(),
        target: controls.target.clone(),
        offset,
        scale: focusDistance,
        moved: overviewMoved,
      };
    }
    view = next;
    if (
      (previous.reduced || previous.paused) !== (next.reduced || next.paused)
    ) {
      quality.resetSamples();
      resizeEffects();
    }
    const nextFocus = brains.findIndex(({ id }) => id === next.focused);
    const changed =
      focused !== nextFocus ||
      previous.source !== next.source ||
      previous.matches !== next.matches;
    focused = nextFocus;
    if (previous.focused !== next.focused || previous.source !== next.source)
      labels = collectLabels();
    if (changed) {
      // Retire the previous projection before React paints the new view.
      // A slow renderer can leave a full frame between state and projection.
      for (const label of labels.values()) {
        if (label.hidden) continue;
        if (document.activeElement === label)
          root.parentElement
            ?.querySelector<HTMLElement>(
              '.map-breadcrumb [aria-current="location"]',
            )
            ?.focus();
        label.hidden = true;
      }
      hoveredLabel = null;
      hint.hidden = true;
      tapped = undefined;
      hoverBrain = undefined;
      overviewMoved = false;
      layoutChanged = true;
    }
    if (
      next.command !== previous.command ||
      previous.selected !== next.selected
    )
      layoutChanged = true;
    syncPanels();
    if (
      changed ||
      previous.selected !== next.selected ||
      (next.reduced && flight)
    )
      focusScene(false);
    else panelChanged();
    if (previous.full && !next.full && previousCamera) {
      resize();
      camera.position.copy(previousCamera.position);
      controls.target.copy(previousCamera.target);
      projectOffset(...previousCamera.offset);
      focusDistance = previousCamera.scale;
      overviewMoved = previousCamera.moved;
      flight = null;
      previousCamera = undefined;
    }
    if (next.command !== previous.command) {
      if (next.command.action === 'reset') {
        overviewMoved = false;
        focusScene(true);
      } else {
        if (focused === -1) overviewMoved = true;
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
    if (changed) {
      destinations =
        focused < 0 && next.matches.size
          ? clusters.flatMap((cluster, i) =>
              brains[i].points.some((p) => next.matches.has(p.note_id))
                ? [
                    brains[i].unsorted
                      ? new Vector3(
                          brains[i].points[0].x,
                          brains[i].points[0].y,
                          brains[i].points[0].z,
                        )
                      : cluster.center,
                  ]
                : [],
            )
          : [];
      signal =
        !previous.full && destinations.length && !next.paused && !next.reduced
          ? 0
          : 1;
    }
    if (next.reduced || next.paused) signal = 1;
    orbits.group.visible = focused < 0;
    const glow = galaxyGlowScale(brains.length, focused >= 0);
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
      const current = star.note
        ? star.note === next.selected || recent.has(star.note)
        : star.source
          ? next.source === star.source && focused === star.brain
          : focused === star.brain;
      points.active.setX(index, match ? 2 : current ? 1 : 0);
      const active =
        focused === -1 ||
        (star.brain === focused &&
          (!next.source || !star.source || next.source === star.source));
      const opacity = star.note
        ? active
          ? next.matches.size
            ? 0.37
            : focused < 0
              ? brains.length > 30
                ? 0.4
                : 0.72
              : 0.95
          : 0.07
        : star.source
          ? focused === star.brain && active
            ? next.source
              ? 0.45
              : 0.87
            : 0.12
          : active
            ? focused === -1
              ? 1.03
              : next.source
                ? 0.18
                : 0.45
            : 0.15;
      const strength =
        star.note && star.note === next.selected
          ? 1.25
          : match
            ? active
              ? 1.5
              : 0.55
            : opacity;
      const diameter = star.note
        ? match
          ? 32
          : next.source
            ? 28
            : focused < 0
              ? brains.length > 30
                ? 7
                : 13
              : 18
        : star.source
          ? active
            ? focused === -1
              ? 20
              : 36
            : 17
          : active
            ? focused === -1
              ? brainDiameter(brains[star.brain].points.length)
              : 62
            : 17;
      if (brains[star.brain].unsorted && focused < 0) {
        points.size.setX(index, star.note ? (match ? 18 : 5 + (index % 5)) : 0);
        points.opacity.setX(index, star.note ? (match ? 1 : 0.55) : 0);
        return;
      }
      if (focused < 0 && star.source && !match) {
        const density = brains[star.brain].points.length;
        points.opacity.setX(
          index,
          star.note
            ? current
              ? Math.min(0.82, 3 / Math.sqrt(density))
              : Math.min(0.68, 2.2 / Math.sqrt(density))
            : 0,
        );
        points.size.setX(
          index,
          star.note ? overviewStar(density, brains.length, main) : 0,
        );
        return;
      }
      const core = star.kind === 1;
      points.opacity.setX(index, strength * (core ? Math.max(0.78, glow) : 1));
      points.size.setX(
        index,
        diameter * (core ? Math.max(0.52, Math.sqrt(glow)) : 1),
      );
    });
    constellation.setFocus(focused);
    starMaterial.uniforms.closeup.value = focused < 0 ? 0 : 1;
    clouds.material.uniforms.intensity.value =
      focused < 0 ? 0.23 * glow : next.source ? 0.032 : 0.065;
    bloom.setFocus(focused >= 0, !!next.source);
    points.active.needsUpdate =
      points.opacity.needsUpdate =
      points.size.needsUpdate =
        true;
    bloomInvalid = true;
    dirty = labelDirty = true;
  }

  function resizeEffects() {
    // Static scenes do not continuously sample rendered frames. Limit their
    // cost without discarding the measured tier used when motion resumes.
    const still = view.reduced || view.paused;
    const tier = still
      ? Math.min(quality.tier, width <= 700 ? 1 : 2)
      : quality.tier;
    dpr = Math.min(
      window.devicePixelRatio || 1,
      galaxyQuality[tier].dpr,
      still ? 1.25 : 2,
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    bloom.resize(width, height, dpr, tier);
    clouds.material.uniforms.detail.value = galaxyQuality[tier].cloudDetail;
    root.dataset.effectQuality = String(tier);
    root.dataset.renderDpr = String(dpr);
    bloomInvalid = true;
    dirty = true;
  }

  function resize() {
    if (root.clientWidth === width && root.clientHeight === height) return;
    width = root.clientWidth || 1;
    height = root.clientHeight || 1;
    layoutChanged = true;
    camera.aspect = width / height;
    projectOffset(offset[0], offset[1]);
    resizeEffects();
    const scale =
      overviewMoved && focused === -1 && !view.matches.size
        ? camera.position.distanceTo(controls.target) / focusDistance
        : 1;
    focusScene(!overviewMoved);
    if (scale !== 1) {
      const destination = flight?.position ?? camera.position;
      destination
        .sub(overview.center)
        .multiplyScalar(scale)
        .add(overview.center);
    }
  }

  function noteLabelsNear() {
    const target = sourceTarget();
    return (
      !!target &&
      camera.position.distanceTo(controls.target) <= focusDistance * 1.13
    );
  }

  function eligible(star: Star, near: boolean) {
    if (focused < 0) return !star.source;
    if (star.brain !== focused) return false;
    if (!view.source) return !!star.source && !star.note;
    return near && star.source === view.source && !!star.note;
  }

  function project(star: Pick<Star, 'position'>) {
    vector.copy(star.position).project(camera);
    return {
      x: ((vector.x + 1) * width) / 2,
      y: ((1 - vector.y) * height) / 2,
      depth: vector.z,
    };
  }

  function placeSceneLabels(near: boolean) {
    const occupied = panelBoxes();
    // Reserve a clear area around every visible core.
    const rect = root.getBoundingClientRect();
    const clearance = brains.length > 30 ? (small ? 2 : 5) : compact ? 7 : 12;
    if (focused < 0) {
      const p = project({ position: orbits.group.position });
      occupied.push({
        left: p.x - 12,
        right: p.x + 12,
        top: p.y - 12,
        bottom: p.y + 12,
      });
    }
    for (const star of stars) {
      if (focused !== -1 || star.source) continue;
      const label = labels.get(star.key);
      if (label) {
        const { x, y, depth } = project(star);
        label.dataset.core = JSON.stringify([
          x + rect.left,
          y + rect.top,
          depth,
        ]);
        if (Math.abs(depth) <= 1) {
          occupied.push({
            left: x - clearance,
            top: y - clearance,
            right: x + clearance,
            bottom: y + clearance,
          });
        }
      }
    }
    if (view.hideNames) {
      for (const [key, label] of labels) {
        const core = label.dataset.core;
        label.hidden = view.full || focused !== -1 || !key || !core;
        if (!label.hidden && core) {
          const [x, y] = JSON.parse(core);
          label.style.width = 'auto';
          label.style.transform =
            'translate(' +
            Math.max(0, Math.min(x - rect.left - 65, width - 145)) +
            'px,' +
            Math.max(0, Math.min(y - rect.top - 38, height - 30)) +
            'px)';
        }
      }
      return;
    }
    const zoomFactor =
      (overviewFrameDistance || overviewDistance()) /
      camera.position.distanceTo(controls.target);
    const budget = focused < 0 ? brains.length : small ? 12 : 20;
    const dense = compact && focused < 0;
    const offsets = labelOffsets(small, zoomFactor);
    const priority = brains.map((brain) =>
      brain.points.some((note) => view.matches.has(note.note_id)) ? 1 : 0,
    );
    const candidates = stars
      .filter((star) => eligible(star, near))
      .map((star) => ({ star, ...project(star) }))
      .filter(
        ({ x, y, depth }) =>
          Math.abs(depth) <= 1 && x > 0 && x < width && y > 0 && y < height,
      )
      .sort(
        (a, b) =>
          priority[b.star.brain] - priority[a.star.brain] ||
          brains[b.star.brain].points.length -
            brains[a.star.brain].points.length ||
          (groupSize.get(b.star.key) ?? 0) - (groupSize.get(a.star.key) ?? 0) ||
          Number(b.star.note === view.selected) -
            Number(a.star.note === view.selected) ||
          Number(view.matches.has(b.star.note ?? '')) -
            Number(view.matches.has(a.star.note ?? '')) ||
          a.depth - b.depth ||
          a.star.key.localeCompare(b.star.key),
      );
    const leaders: string[] = [];
    const visible = new Set<string>();
    const needTitles: string[] = [];
    for (const { star, x, y } of candidates) {
      const label = labels.get(star.key);
      if (!label || visible.size >= budget) continue;
      const labelWidth = dense
        ? (nameWidths.get(star.key) ??
          Math.min(
            small ? 126 : 172,
            Math.max(40, (label.textContent?.length ?? 0) * 6.15 + 8),
          ))
        : sceneLabelWidth(
            label.textContent?.length ?? 0,
            small,
            !!star.note && !view.titles.has(star.note),
          );
      // On crowded views, try a second offset before dropping a name.
      const tryPlace = (gap: number) =>
        placeLabel(
          x,
          y,
          labelWidth,
          dense ? 19 : 28,
          { left: 8, top: 8, right: width - 8, bottom: height - 8 },
          occupied,
          gap,
        );
      let placement = tryPlace(
        star.note ? 12 : star.source ? 16 : dense ? offsets[0] : 19,
      );
      if (!placement && focused < 0) {
        for (const gap of offsets.slice(1)) {
          placement = tryPlace(gap);
          if (placement) break;
        }
      }
      // The highest-priority stars at the edge of a narrow viewport may
      // have space above them, but not enough room to centre a long name.
      if (!placement && dense) {
        const anchor = Math.max(
          9 + labelWidth / 2,
          Math.min(width - 9 - labelWidth / 2, x),
        );
        for (const step of zoomFactor > 1.1
          ? [9, 19, 28, 40, 54, 68, 82, 96, 110]
          : [10, 26, 44, 62, 80]) {
          placement = placeLabel(
            anchor,
            y,
            labelWidth,
            19,
            { left: 8, top: 8, right: width - 8, bottom: height - 8 },
            occupied,
            step,
          );
          if (placement) break;
        }
      }
      if (!placement && dense && (visible.size === 0 || brains.length <= 12)) {
        for (const extra of [100, 120, 140, 160, 180]) {
          placement = placeLabel(
            Math.max(
              9 + labelWidth / 2,
              Math.min(width - 9 - labelWidth / 2, x),
            ),
            y,
            labelWidth,
            19,
            { left: 8, top: 8, right: width - 8, bottom: height - 8 },
            occupied,
            extra,
          );
          if (placement) break;
        }
      }
      // On desktop, every main brain shows its name in the whole galaxy.
      if (!placement && main && focused < 0 && !small)
        placement = nearestFree(
          x,
          y,
          labelWidth,
          dense ? 19 : 28,
          { left: 8, top: 8, right: width - 8, bottom: height - 8 },
          occupied,
        );
      if (!placement) continue;
      if (focused < 0) {
        const tx = Math.max(
          placement.left + 5,
          Math.min(x, placement.right - 5),
        );
        const ty = Math.max(
          placement.top + 2,
          Math.min(y, placement.bottom - 2),
        );
        const length = Math.hypot(tx - x, ty - y);
        if (length > 12) {
          const at = (distance: number) =>
            [
              x + ((tx - x) * distance) / length,
              y + ((ty - y) * distance) / length,
            ]
              .map(Math.round)
              .join(',');
          leaders.push('M' + at(6) + 'L' + at(length - 2));
        }
      }
      visible.add(star.key);
      occupied.push(placement);
      label.style.width = labelWidth + 'px';
      label.style.transform =
        'translate(' +
        Math.round(placement.left) +
        'px,' +
        Math.round(placement.top) +
        'px)';
      if (star.note) needTitles.push(star.note);
    }
    for (const [key, label] of labels) {
      const hide = !key || !visible.has(key);
      if (hide && label === document.activeElement && !view.selected)
        root
          .parentElement!.querySelector<HTMLElement>(
            '.map-breadcrumb [aria-current="location"]',
          )
          ?.focus();
      if (label.hidden !== hide) label.hidden = hide;
    }
    root
      .querySelector('.label-guides path')
      ?.setAttribute('d', leaders.join(' '));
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

  let pointer: {
    id: number;
    x: number;
    y: number;
    moved: boolean;
    star: Star | undefined;
  } | null = null;
  function hit(event: PointerEvent, preview = false) {
    const rect = root.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const near = noteLabelsNear();
    let nearest = -1;
    let best = event.pointerType === 'touch' ? 23 : 16;
    stars.forEach((star, index) => {
      if (
        !eligible(star, near) &&
        !((preview || brains[star.brain].unsorted) && focused < 0 && star.note)
      )
        return;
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
      star: stars[hit(event, view.hideNames)],
    };
  }
  function showName(index: number, event: PointerEvent) {
    const rect = root.getBoundingClientRect();
    hint.textContent = brains[index].name;
    hint.hidden = false;
    hint.style.left =
      Math.max(
        0,
        Math.min(event.clientX - rect.left + 12, width - hint.offsetWidth),
      ) + 'px';
    hint.style.top = Math.max(0, event.clientY - rect.top - 42) + 'px';
  }
  function move(event: PointerEvent) {
    if (
      pointer?.id === event.pointerId &&
      Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5
    )
      pointer.moved = true;
    if (!pointer && event.pointerType === 'mouse') {
      const target = hit(event, true);
      starMaterial.uniforms.hoverIndex.value = target;
      previewBrain(focused === -1 ? stars[target]?.brain : undefined);
      hint.hidden = true;
      if (focused === -1 && target >= 0) showName(stars[target].brain, event);
      if (!view.hideNames && focused === -1 && target < 0 && links.length) {
        hint.textContent = 'These brains cover similar topics';
        const rect = root.getBoundingClientRect(),
          x = event.clientX - rect.left,
          y = event.clientY - rect.top;
        for (const link of links) {
          const a = project({ position: link.start }),
            b = project({ position: link.end });
          if (Math.abs(a.depth) > 1 || Math.abs(b.depth) > 1) continue;
          const dx = b.x - a.x,
            dy = b.y - a.y;
          const fraction =
            ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy);
          if (
            fraction > 0 &&
            fraction < 1 &&
            Math.hypot(x - a.x - dx * fraction, y - a.y - dy * fraction) < 6
          ) {
            hint.hidden = false;
            hint.style.left =
              Math.max(0, Math.min(x + 12, width - hint.offsetWidth)) + 'px';
            hint.style.top = Math.max(0, y - 42) + 'px';
            break;
          }
        }
      }
      canvas.style.cursor = target < 0 ? 'grab' : 'pointer';
      dirty = true;
    }
  }
  function clearPointer() {
    pointer = null;
  }
  function previewBrain(index: number | undefined) {
    if (hoverBrain === index) return;
    hoverBrain = index;
    latest().onHover(index === undefined ? null : brains[index].id);
    dirty = true;
  }
  function leave(event?: PointerEvent) {
    if (event?.pointerType === 'touch' && tapped !== undefined) return;
    tapped = undefined;
    hint.hidden = true;
    previewBrain(undefined);
    starMaterial.uniforms.hoverIndex.value = -1;
    dirty = true;
  }
  function pick(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return;
    move(event);
    const { moved, star: nearest } = pointer;
    clearPointer();
    if (moved || view.full) {
      tapped = undefined;
      leave();
      return;
    }
    if (view.hideNames && focused < 0) {
      if (!nearest) {
        tapped = undefined;
        leave();
        return;
      }
      if (event.pointerType === 'touch' && tapped !== nearest.brain) {
        tapped = nearest.brain;
        previewBrain(tapped);
        showName(nearest.brain, event);
        return;
      }
      tapped = undefined;
      leave();
      latest().onFocus(brains[nearest.brain].id);
      return;
    }
    if (nearest?.note && focused < 0 && brains[nearest.brain].unsorted)
      latest().onFocus(brains[nearest.brain].id);
    else if (nearest?.note) latest().onNote(nearest.note);
    else if (nearest)
      latest().onFocus(brains[nearest.brain].id, nearest.source);
  }
  function start() {
    manual = true;
    if (focused === -1) overviewMoved = true;
    flight = null;
    latest().onIntro();
  }
  function end() {
    manual = false;
    panelChanged();
  }
  function change() {
    dirty = labelDirty = true;
  }
  function labelInteraction(event: PointerEvent) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.dataset.nodeKey) return;
    if (event.type === 'pointerdown' && event.isPrimary && event.button === 0) {
      pressedLabel = target;
      target.setPointerCapture(event.pointerId);
    }
    if (
      event.type === 'pointerover' &&
      event.pointerType === 'mouse' &&
      focused === -1
    ) {
      const index = brains.findIndex((b) => b.id === target.dataset.nodeKey);
      if (index >= 0) previewBrain(index);
    }
    if (event.type === 'pointerout') previewBrain(undefined);
    if (event.type === 'pointerover' && event.pointerType !== 'touch')
      hoveredLabel = target;
    if (event.type === 'pointerout' && hoveredLabel === target)
      hoveredLabel = null;
  }
  function releaseLabel() {
    pressedLabel = null;
  }
  function lost() {
    cancelAnimationFrame(request);
    latest().onUnavailable(true);
  }
  function visibility() {
    quality.resetSamples();
    latestFrame = undefined;
    dirty = true;
  }

  const panelObserver = new ResizeObserver(panelChanged);
  let observedPanels = new Set<HTMLElement>();
  function syncPanels() {
    const next = new Set(
      root.parentElement!.querySelectorAll<HTMLElement>('[data-occlusion]'),
    );
    for (const panel of observedPanels)
      if (!next.has(panel)) panelObserver.unobserve(panel);
    for (const panel of next)
      if (!observedPanels.has(panel)) panelObserver.observe(panel);
    observedPanels = next;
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
  root.addEventListener('pointerover', labelInteraction);
  root.addEventListener('pointerout', labelInteraction);
  root.addEventListener('pointerdown', labelInteraction);
  window.addEventListener('pointerup', releaseLabel);
  window.addEventListener('pointercancel', releaseLabel);
  window.addEventListener('blur', releaseLabel);
  resize();
  first = false;
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  setView(initial);
  let introStarted = false;
  let lastLabelTime = 0;
  let animationClock = 0;

  function frame(time: number) {
    request = requestAnimationFrame(frame);
    if (document.hidden) return;
    const interval = time - (latestFrame ?? time);
    latestFrame = time;
    const step = Math.max(0, Math.min(0.5, interval / 1000));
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
        .addScaledVector(
          cameraDirection,
          (width <= 700 ? focusDistance : overviewDistance()) * 1.65,
        );
      focusScene(true, true);
      latest().onIntro();
    }
    // Keep a pending title response, camera flight or drift from moving the
    // target between press and release. Navigation replaces the old labels.
    const held =
      (pressedLabel && !pressedLabel.hidden) ||
      (!layoutChanged &&
        !manual &&
        ((hoveredLabel && !hoveredLabel.hidden) ||
          root.contains(document.activeElement)));
    if ((held || view.paused) && flight?.started !== undefined)
      flight.started += interval;
    if (!held && !view.paused && signal < 1)
      signal = Math.min(1, signal + step / 0.65);
    starMaterial.uniforms.arrived.value = signal === 1 ? 1 : 0;
    const moving = held || view.paused || signal < 1 ? null : flight;
    if (moving) {
      moving.started ??= time;
      const progress = Math.min(1, (time - moving.started) / moving.duration);
      const amount = 1 - (1 - progress) ** 3;
      camera.position.lerpVectors(moving.fromPosition, moving.position, amount);
      controls.target.lerpVectors(moving.fromCenter, moving.center, amount);
      projectOffset(
        moving.fromOffset[0] +
          (moving.offset[0] - moving.fromOffset[0]) * amount,
        moving.fromOffset[1] +
          (moving.offset[1] - moving.fromOffset[1]) * amount,
      );
      if (progress === 1) {
        flight = null;
        labelDirty = true;
      }
    }
    const phase = signal < 1 ? 'pulse' : flight ? 'flight' : 'settled';
    if (root.dataset.phase !== phase) root.dataset.phase = phase;
    if (root.dataset.flying !== String(!!flight))
      root.dataset.flying = String(!!flight);
    const atmospheric = !view.reduced && !view.paused && !held;

    controls.autoRotate =
      focused === -1 &&
      !view.matches.size &&
      hoverBrain === undefined &&
      atmospheric &&
      !manual &&
      !moving &&
      !held;
    controls.update(step);
    const angle = controls.getAzimuthalAngle().toFixed(5);
    if (root.dataset.azimuth !== angle) root.dataset.azimuth = angle;
    if (!dirty && !moving && !atmospheric && (!labelDirty || held)) return;
    if (atmospheric && !manual && !moving && interval > 0) {
      const tier = quality.tier;
      if (quality.sample(interval) !== tier) resizeEffects();
    }
    dirty = false;
    starMaterial.uniforms.moving.value = view.reduced ? 0 : 1;
    if (atmospheric) animationClock += step;
    starMaterial.uniforms.clock.value = animationClock;
    orbits.update(animationClock, destinations, signal);
    depth.value = camera.position.distanceTo(controls.target);
    if (
      !held &&
      labelDirty &&
      (time - lastLabelTime > 35 || !controls.autoRotate)
    ) {
      camera.updateMatrixWorld();
      placeSceneLabels(noteLabelsNear());
      layoutChanged = false;
      labelDirty = false;
      lastLabelTime = time;
    }
    const ratio = zoomText(
      (width <= 700 && overviewFrameDistance
        ? overviewFrameDistance
        : overviewDistance()) / depth.value,
    );
    if (zoom && zoom.dataset.zoom !== ratio) {
      zoom.dataset.zoom = ratio;
      zoom.textContent = ratio + '×';
    }
    bloom.render(
      scene,
      camera,
      (pixels, screenHeight) => {
        starMaterial.uniforms.pixelRatio.value = pixels;
        orbits.pixels(pixels);
        clouds.material.uniforms.screenHeight.value = screenHeight;
        clouds.material.uniforms.pixelRatio.value = pixels;
      },
      dpr,
      bloomInvalid || bloomAge === 0 || !!moving || manual || !atmospheric,
    );
    bloomInvalid = false;
    bloomAge = (bloomAge + 1) % galaxyQuality[quality.tier].bloomInterval;
    if (root.dataset.ready !== 'true') {
      root.dataset.ready = 'true';
      root.setAttribute('aria-busy', 'false');
    }
  }
  request = requestAnimationFrame(frame);
  return {
    setView,
    destroy() {
      cancelAnimationFrame(request);
      observer.disconnect();
      panelObserver.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      root.removeEventListener('pointerover', labelInteraction);
      root.removeEventListener('pointerout', labelInteraction);
      root.removeEventListener('pointerdown', labelInteraction);
      window.removeEventListener('pointerup', releaseLabel);
      window.removeEventListener('pointercancel', releaseLabel);
      window.removeEventListener('blur', releaseLabel);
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

        starMaterial,

        clouds.geometry,
        clouds.material,
      ].forEach((item) => item.dispose());
      constellation.dispose();
      orbits.dispose();
      bloom.dispose();
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

export default function GalaxyScene(props: GalaxyProps) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const galaxy = useRef<ReturnType<typeof mountGalaxy> | null>(null);
  const { brains, links, onUnavailable } = props;
  useLayoutEffect(() => {
    latest.current = props;
    galaxy.current?.setView(props);
  }, [props]);
  useLayoutEffect(() => {
    // Skip transient mounts (including Strict Mode's setup/cleanup pass).
    const request = requestAnimationFrame(() => {
      if (!root.current) return;
      try {
        galaxy.current = mountGalaxy(
          root.current,
          latest.current,
          () => latest.current,
        );
      } catch {
        onUnavailable(true);
      }
    });
    return () => {
      cancelAnimationFrame(request);
      galaxy.current?.destroy();
      galaxy.current = null;
    };
  }, [brains, links, onUnavailable]);

  return (
    <div
      ref={root}
      className="map-galaxy"
      data-quiet={props.hideNames}
      data-highlighted={props.matches.size}
      role="region"
      aria-label="3D galaxy"
      aria-busy="true"
    >
      <p className="map-loading map-scene-loading" role="status">
        Drawing galaxy…
      </p>
      <svg className="label-guides" aria-hidden="true">
        <path />
      </svg>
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
          {props.focused === brain.id &&
            brain.sources.map((source) => (
              <div key={source.id}>
                <button
                  hidden
                  type="button"
                  className="map-node-label source-label"
                  data-node-key={sourceKey(brain.id, source.id)}
                  data-counted={props.main || undefined}
                  onClick={() => props.onFocus(brain.id, source.id)}
                >
                  {props.main ? (
                    <>
                      <span>{source.label}</span>
                      <span> · {groupCount(source)}</span>
                    </>
                  ) : (
                    source.label
                  )}
                </button>
                {props.source === source.id &&
                  source.notes.map(({ note_id }, index) => (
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
      <span hidden className="topic-hint">
        These brains cover similar topics
      </span>
      <span aria-hidden="true" className="map-axis">
        X / Y / Z
      </span>
    </div>
  );
}
