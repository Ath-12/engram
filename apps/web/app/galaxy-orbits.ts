import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';

// Broken great circles and their instrument ticks share one draw call per
// orientation. The library light and the search wave are point sprites.
export function makeOrbits(radius: number, small: boolean) {
  const group = new Group();
  const rings = Array.from({ length: small ? 3 : 6 }, (_, i) => {
    const path: number[] = [];
    const r = radius * [0.94, 0.86, 0.67, 0.96, 0.53, 0.78][i];
    const vertex = (a: number, k = 1) =>
      path.push(r * k * Math.cos(a), r * k * Math.sin(a), 0);
    const steps = small ? 180 : 360;
    for (let j = 0; j < steps; j++) {
      if ((j + 13 * i) % 71 < 13 || (j + 7 * i) % 31 < 3) continue;
      const a = (j * Math.PI * 2) / steps;
      vertex(a);
      vertex(a + (2 * Math.PI) / steps);
      if (i === 0 && j % 3 === 0) {
        vertex(a, 1.006);
        vertex(a, j % 15 === 0 ? 1.035 : 1.016);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(path, 3));
    const material = new LineBasicMaterial({
      color: new Color(i % 2 ? '#409eff' : '#55daf9'),
      transparent: true,
      opacity: i === 0 ? 0.48 : 0.245,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const arc = new LineSegments(geometry, material);
    arc.rotation.set([0.2, 1.05, -0.82, 0.51, 1.29, 0.7][i], i * 0.76, 0);
    group.add(arc);
    return arc;
  });
  // A fine shell of depth cues around the library light.
  const hull = new BufferGeometry();
  const count = small ? 500 : 1350;
  const vertices = [];
  for (let i = 0; i < count; i++) {
    const y = ((i + 0.5) * 2) / count - 1,
      a = i * 2.399963;
    const r = Math.sqrt(1 - y * y);
    const size = radius * (0.86 + 0.045 * Math.sin(i * 28.7));
    vertices.push(size * r * Math.cos(a), size * y, size * r * Math.sin(a));
  }
  hull.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  const shell = new Points(
    hull,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { pixels: { value: 1 } },
      vertexShader: `uniform float pixels; varying float strength;
      void main(){
       vec4 p=modelViewMatrix*vec4(position,1.);
       vec3 normal=normalize(normalMatrix*position);
       strength=.10+.34*pow(1.-abs(dot(normal,normalize(p.xyz))),3.);
       gl_Position=projectionMatrix*p;gl_PointSize=pixels*1.25;
      }`,
      fragmentShader: `varying float strength;void main(){gl_FragColor=vec4(.10,.61,.97,strength);}`,
    }),
  );
  group.add(shell);
  const geometry = new BufferGeometry();
  const coordinates = new Float32Array(3 * 100);
  geometry.setAttribute('position', new Float32BufferAttribute(coordinates, 3));
  geometry.setAttribute(
    'signal',
    new Float32BufferAttribute(
      Array.from({ length: 100 }, (_, i) => (i === 0 ? 0 : 1)),
      1,
    ),
  );
  geometry.setDrawRange(0, 1);
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      time: { value: 0 },
      pixels: { value: 1 },
      size: { value: small ? 102 : 183 },
    },
    vertexShader: `
 attribute float signal;
 varying float pulse;
 uniform float time;
 uniform float pixels;
 uniform float size;
 void main(){
 pulse=signal;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 gl_PointSize=pixels*mix(size*(1.+.055*sin(time*1.55)),27.,signal);
 }`,
    fragmentShader: `
 varying float pulse;
 void main(){
 vec2 u=gl_PointCoord*2.-1.;
 float r=length(u);
 float falloff=pow(max(0.,1.-r),3.);
 float star=1.-smoothstep(.012,.068,r);
 float light=exp(-abs(u.y)*160.)*pow(max(0.,1.-abs(u.x)),4.);
 float orbit=1.-smoothstep(.0,.013,abs(r-.19));
 float az=atan(u.y,u.x);
 float second=(1.-smoothstep(0.,.009,abs(r-.29)))*step(.26,sin(az*6.));
 float inner=pow(max(0.,1.-r*3.),2.);
 vec3 blue=vec3(.12,.76,1.)*(.67*falloff+.42*light+.26*orbit+.3*second+.23*inner)+vec3(.53,.82,1.)*star;
 vec3 gold=vec3(1.,.52,.08)*(falloff+star);
 gl_FragColor=vec4(mix(blue,gold,pulse),1.);
 }`,
  });
  const light = new Points(geometry, material);
  light.frustumCulled = false;
  group.add(light);
  return {
    group,
    pixels(dpr: number) {
      material.uniforms.pixels.value = dpr;
      shell.material.uniforms.pixels.value = dpr;
    },
    update(time: number, destinations: Vector3[], progress: number) {
      rings.forEach(
        (arc, i) =>
          (arc.rotation.z = time * (i % 2 ? -0.037 : 0.024) * (1 + i * 0.25)),
      );
      material.uniforms.time.value = time;
      shell.rotation.y = time * 0.016;
      const active = progress < 1 ? Math.min(destinations.length, 99) : 0;
      geometry.setDrawRange(0, active + 1);
      if (!active) return;
      const positions = geometry.getAttribute('position');
      for (let i = 0; i < active; i++) {
        const p = destinations[i];
        positions.setXYZ(i + 1, p.x * progress, p.y * progress, p.z * progress);
      }
      positions.needsUpdate = true;
    },
    dispose() {
      hull.dispose();
      shell.material.dispose();
      for (const arc of rings) {
        arc.geometry.dispose();
        arc.material.dispose();
      }
      geometry.dispose();
      material.dispose();
    },
  };
}
