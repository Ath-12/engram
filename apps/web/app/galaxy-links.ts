import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  Vector3,
  QuadraticBezierCurve3,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

export type Link = {
  start: Vector3;
  end: Vector3;
};

export function curveThreads(links: Link[]) {
  return links.flatMap(({ start, end }) => {
    const middle = start.clone().lerp(end, 0.5);
    const normal = new Vector3()
      .crossVectors(end.clone().sub(start), new Vector3(0, 0, 1))
      .normalize();
    middle.addScaledVector(normal, start.distanceTo(end) * 0.15);
    const points = new QuadraticBezierCurve3(start, middle, end).getPoints(18);
    return points.slice(1).map((end, i) => ({ start: points[i], end }));
  });
}

export function makeLinks(
  links: Link[],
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
    segments.flatMap(() => [...backdrop.toArray(), ...backdrop.toArray()]),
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
    setFocus(focused: number) {
      material.linewidth = 1.05;
      mesh.visible = focused < 0 && segments.length > 0;
      opacity.array.fill(0.23);
      opacity.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
