import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  type Vector3,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

export type Link = {
  start: Vector3;
  end: Vector3;
  brain: number | null;
  source?: string;
};

export function makeLinks(
  links: Link[],
  colors: Color[],
  backdrop: Color,
  depth: { value: number },
  span: number,
) {
  // Coincident points (including single-note sources) have no visible edge.
  const segments = links.filter(({ start, end }) => !start.equals(end));
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(
    segments.flatMap(({ start, end }) => [
      ...start.toArray(),
      ...end.toArray(),
    ]),
  );
  geometry.setColors(
    segments.flatMap(({ brain }) => {
      const color = (brain === null ? backdrop : colors[brain]).toArray();
      return [...color, ...color];
    }),
  );
  const opacity = new InstancedBufferAttribute(
    new Float32Array(segments.length),
    1,
  );
  geometry.setAttribute('instanceStrength', opacity);
  const material = new LineMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  // Keep the original depth fade while using screen-space line width and MSAA.
  material.uniforms.focusDepth = depth;
  material.uniforms.galaxySpan = { value: span };
  material.vertexShader = `attribute float instanceStrength;
    uniform float focusDepth;
    uniform float galaxySpan;
    varying float linkStrength;
    ${material.vertexShader.replace(
      '#include <fog_vertex>',
      `
      linkStrength = instanceStrength * mix(1.0, 0.24, smoothstep(0.0, galaxySpan * 2.0, -mvPosition.z - focusDepth));
      #include <fog_vertex>`,
    )} `;
  material.fragmentShader = `varying float linkStrength;
    ${material.fragmentShader.replace('float alpha = opacity;', 'float alpha = opacity * linkStrength;')}`;
  const mesh = new LineSegments2(geometry, material);
  mesh.visible = segments.length > 0;
  return {
    mesh,
    setFocus(focused: number, selectedSource: string | null) {
      material.linewidth = focused === -1 ? 1.35 : 1.65;
      segments.forEach(({ brain, source }, index) => {
        const active =
          focused === -1 ||
          (brain === focused && (!selectedSource || selectedSource === source));
        const strength =
          brain === null
            ? focused === -1
              ? 0.075
              : 0.009
            : active
              ? focused === -1
                ? 0.115
                : 0.19
              : 0.018;
        opacity.setX(index, strength);
      });
      opacity.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
