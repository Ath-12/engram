import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import type { MapBrain } from './map-model';
import { galaxyQuality } from './galaxy-quality';

export function makeNebula(brains: MapBrain[], span: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  for (const brain of brains) {
    if (brain.unsorted) continue;
    const count = brain.points.length;
    const center = brain.points.reduce(
      (sum, { x, y, z }) => [
        sum[0] + x / count,
        sum[1] + y / count,
        sum[2] + z / count,
      ],
      [0, 0, 0],
    );
    const tint = new Color('#166dce').lerp(new Color(brain.color), 0.18);
    for (let index = 0; index < (brains.length > 30 ? 1 : 3); index++) {
      const angle = (index + 1) * 2.39996;
      positions.push(
        center[0] + Math.cos(angle) * span * 0.12,
        center[1] + Math.sin(angle) * span * 0.11,
        center[2] + Math.cos(angle * 2) * span * 0.1,
      );
      colors.push(tint.r, tint.g, tint.b);
      sizes.push(span * (0.48 + index * 0.15));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setAttribute(
    'tint',
    new BufferAttribute(new Float32Array(colors), 3),
  );
  geometry.setAttribute(
    'cloudSize',
    new BufferAttribute(new Float32Array(sizes), 1),
  );
  const material = new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    uniforms: {
      screenHeight: { value: 1 },
      pixelRatio: { value: 1 },
      detail: { value: 3 },
      intensity: { value: 0.23 },
      span: { value: span },
    },
    vertexShader: `
      attribute vec3 tint;
      attribute float cloudSize;
      uniform float screenHeight;
      uniform float pixelRatio;
      uniform float span;
      varying vec3 cloudTint;
      varying float seed;
      varying float haze;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = min(600.0 * pixelRatio, cloudSize * screenHeight * projectionMatrix[1][1] / max(-view.z, 0.01));
        cloudTint = tint;
        seed = position.x + position.z;
        haze = 1.0 - 0.55 * smoothstep(span * 0.3, span * 4.0, -view.z);
      }
    `,
    fragmentShader: `
      uniform int detail;
      uniform float intensity;
      varying vec3 cloudTint;
      varying float seed;
      varying float haze;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float edge = 1.0 - smoothstep(0.01, 0.48, length(uv));
        float clouds = 0.53;
        for (int i=0; i<4; i++) {
          if (i >= detail) break;
          float n = float(i + 1);
          clouds += sin(uv.x * (19.0 + n * 8.0) + sin(uv.y * (13.0 + n * 7.0) + seed) + seed * n) * (0.18 / n);
        }
        gl_FragColor = vec4(cloudTint, edge * edge * clouds * haze * intensity);
        #include <colorspace_fragment>
      }
    `,
  });
  const cloud = new Points(geometry, material);
  cloud.renderOrder = -2;
  cloud.frustumCulled = false;
  return cloud;
}

// Render the luminous layer at reduced resolution. The composite samples a
// soft radial kernel and adds the glow to the full-resolution scene.
export function makeBloom(renderer: WebGLRenderer) {
  const target = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const blurred = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  camera.position.z = 1;
  const blurScene = new Scene();
  const compositeScene = new Scene();
  const geometry = new PlaneGeometry(2, 2);
  const screenVertex = `
      varying vec2 screenUv;
      void main() {
        screenUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
  `;
  const blur = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      glow: { value: target.texture },
      stepSize: { value: new Vector2() },
      taps: { value: 3 },
    },
    vertexShader: screenVertex,
    fragmentShader: `
      uniform sampler2D glow;
      uniform vec2 stepSize;
      uniform int taps;
      varying vec2 screenUv;
      void main() {
        vec3 sum = texture2D(glow, screenUv).rgb;
        float weight = 1.0;
        for (int i=0; i<4; i++) {
          if (i >= taps) break;
          float radius = (1.5 + 1.5 * float(i));
          vec2 offset = stepSize * radius;
          vec2 diagonal = vec2(offset.x, float(i - 1) * offset.y * 0.4);
          sum += texture2D(glow, screenUv + diagonal).rgb;
          sum += texture2D(glow, screenUv - diagonal).rgb;
          sum += texture2D(glow, screenUv + vec2(-diagonal.y, diagonal.x)).rgb;
          sum += texture2D(glow, screenUv - vec2(-diagonal.y, diagonal.x)).rgb;
          weight += 4.0;
        }
        gl_FragColor = vec4(max(sum / weight - 0.012, 0.0), 1.0);
      }
    `,
  });
  const composite = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: AdditiveBlending,
    uniforms: { glow: { value: blurred.texture }, intensity: { value: 0.5 } },
    vertexShader: screenVertex,
    fragmentShader: `
      uniform sampler2D glow;
      uniform float intensity;
      varying vec2 screenUv;
      void main() {
        gl_FragColor = vec4(texture2D(glow, screenUv).rgb, intensity);
      }
    `,
  });
  blurScene.add(new Mesh(geometry, blur));
  compositeScene.add(new Mesh(geometry, composite));
  return {
    setFocus(focused: boolean, source: boolean) {
      composite.uniforms.intensity.value = source
        ? 0.09
        : focused
          ? 0.12
          : 0.22;
    },
    resize(width: number, height: number, dpr: number, tier: number) {
      const quality = galaxyQuality[tier];
      target.setSize(
        Math.max(1, Math.round(width * dpr * quality.bloomScale)),
        Math.max(1, Math.round(height * dpr * quality.bloomScale)),
      );
      blurred.setSize(target.width, target.height);
      // Keep the blur radius stable in CSS pixels as sampling density changes.
      blur.uniforms.stepSize.value.set(1 / (width * 0.38), 1 / (height * 0.38));
      blur.uniforms.taps.value = quality.blurTaps;
    },
    render(
      galaxy: Scene,
      view: PerspectiveCamera,
      setPixels: (multiplier: number, height: number) => void,
      dpr: number,
      refresh: boolean,
    ) {
      if (refresh) {
        const mask = view.layers.mask;
        view.layers.set(1);
        renderer.setRenderTarget(target);
        setPixels(
          target.width / renderer.domElement.clientWidth,
          target.height,
        );
        renderer.render(galaxy, view);
        renderer.setRenderTarget(blurred);
        renderer.render(blurScene, camera);
        view.layers.mask = mask;
        renderer.setRenderTarget(null);
      }
      setPixels(dpr, renderer.domElement.height);
      renderer.render(galaxy, view);
      renderer.autoClear = false;
      renderer.render(compositeScene, camera);
      renderer.autoClear = true;
    },
    dispose() {
      target.dispose();
      blurred.dispose();
      blur.dispose();
      composite.dispose();
      geometry.dispose();
    },
  };
}
