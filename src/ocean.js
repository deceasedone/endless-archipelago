import * as THREE from 'three';

// ---------------------------------------------------------------------------
// One wave definition drives everything: the water mesh, the shading normals,
// the foam decals and the boat's buoyancy all sample the same sum of sines.
// ---------------------------------------------------------------------------
const WAVE_DEFS = [
  // dirX, dirZ, wavelength, amplitude
  [0.8, 0.6, 95, 0.55],
  [-0.45, 0.89, 58, 0.32],
  [0.2, -0.98, 36, 0.18],
];

const WAVES = WAVE_DEFS.map(([dx, dz, len, amp]) => {
  const l = Math.hypot(dx, dz);
  const k = (Math.PI * 2) / len;
  return { dx: dx / l, dz: dz / l, k, amp, w: Math.sqrt(9.8 * k) };
});

export const waveState = { amp: 1 };

export function waveHeight(x, z, t) {
  let h = 0;
  for (const w of WAVES) h += w.amp * Math.sin((x * w.dx + z * w.dz) * w.k + t * w.w);
  return h * waveState.amp;
}

const f = (n) => n.toFixed(5);
export const WAVE_GLSL = `
uniform float uWaveAmp;
float waveH(vec2 p, float t) {
  float h = 0.0;
${WAVES.map((w) => `  h += ${f(w.amp)} * sin(dot(p, vec2(${f(w.dx)}, ${f(w.dz)})) * ${f(w.k)} + t * ${f(w.w)});`).join('\n')}
  return h * uWaveAmp;
}
vec2 waveGrad(vec2 p, float t) {
  vec2 g = vec2(0.0);
${WAVES.map((w) => `  g += ${f(w.amp * w.k)} * vec2(${f(w.dx)}, ${f(w.dz)}) * cos(dot(p, vec2(${f(w.dx)}, ${f(w.dz)})) * ${f(w.k)} + t * ${f(w.w)});`).join('\n')}
  return g * uWaveAmp;
}
`;

export const MAX_ISLANDS = 12;
const OCEAN_HALF = 1600;
const OCEAN_SEGS = 220;
const OCEAN_C = 0.1; // share of linear spacing: small = denser near the boat
export const OCEAN_GRID = OCEAN_HALF * OCEAN_C * (2 / OCEAN_SEGS); // ~1.45 m cells at the centre

// One grid whose spacing grows with distance: ~1.5 m cells near the boat, ~50 m at
// the horizon. Half the triangles of a uniform grid, smoother near waves, no cracks.
function oceanGeometry() {
  const n = OCEAN_SEGS + 1;
  const map = (u) => Math.sign(u) * OCEAN_HALF * (OCEAN_C * Math.abs(u) + (1 - OCEAN_C) * Math.abs(u) ** 4);
  const pos = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    const z = map(j / OCEAN_SEGS * 2 - 1);
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3;
      pos[k] = map(i / OCEAN_SEGS * 2 - 1); pos[k + 1] = 0; pos[k + 2] = z;
    }
  }
  const idx = new Uint32Array(OCEAN_SEGS * OCEAN_SEGS * 6);
  let o = 0;
  for (let j = 0; j < OCEAN_SEGS; j++) {
    for (let i = 0; i < OCEAN_SEGS; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b;
      idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// Tileable ripple normals baked once from periodic value-noise fBm.
let normalTex = null;
export function waterNormalTexture() {
  if (normalTex) return normalTex;
  const S = 256;
  const h = new Float32Array(S * S);
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [cells, amp] of [[8, 1], [16, 0.55], [32, 0.3], [64, 0.15]]) {
    const g = Array.from({ length: cells * cells }, rnd);
    const at = (x, y) => g[((y % cells + cells) % cells) * cells + ((x % cells + cells) % cells)];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const fx = (x / S) * cells, fy = (y / S) * cells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        let tx = fx - ix, ty = fy - iy;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const v = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
        h[y * S + x] += v * amp;
      }
    }
  }
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x - 1 + S) % S)];
      const dy = h[((y + 1) % S) * S + x] - h[((y - 1 + S) % S) * S + x];
      const nx = -dx * 6, ny = -dy * 6, l = Math.hypot(nx, ny, 1);
      const k = (y * S + x) * 4;
      data[k] = (nx / l * 0.5 + 0.5) * 255; data[k + 1] = (ny / l * 0.5 + 0.5) * 255;
      data[k + 2] = (1 / l * 0.5 + 0.5) * 255; data[k + 3] = h[y * S + x] / 2 * 255;
    }
  }
  normalTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.anisotropy = 4;
  normalTex.needsUpdate = true;
  return normalTex;
}

// Shared environment colours (sky + water read the same instances).
export function createEnvUniforms() {
  return {
    uTime: { value: 0 },
    uHorizon: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uLightDir: { value: new THREE.Vector3(0, 1, 0) },
    uLightColor: { value: new THREE.Color() },
    uNight: { value: 0 },
    uFogDensity: { value: 0.0013 },
    uWaveAmp: { value: 1 },
    uStorm: { value: 0 },
    uFlash: { value: 0 },
  };
}

export function createOcean(env) {
  const geo = oceanGeometry();

  const uniforms = {
    ...env,
    uDeep: { value: new THREE.Color() },
    uShallow: { value: new THREE.Color() },
    uFoam: { value: new THREE.Color() },
    uIslands: { value: Array.from({ length: MAX_ISLANDS }, () => new THREE.Vector4()) },
    tNormal: { value: waterNormalTexture() },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    // The sea doesn't write depth: foam, wake, shadows and ripples drawn on top of it
    // would otherwise z-fight its (differently tessellated) surface and flicker.
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorld;
      ${WAVE_GLSL}
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Flatten the swell far away: the sparse outer grid moves with the boat and would
        // otherwise resample the waves at new points every snap (horizon shimmer).
        wp.y += waveH(wp.xz, uTime) * (1.0 - smoothstep(500.0, 1000.0, length(position.xz)));
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime, uFogDensity, uStorm, uFlash, uNight;
      uniform vec3 uHorizon, uZenith, uLightDir, uLightColor, uDeep, uShallow, uFoam;
      uniform sampler2D tNormal;
      uniform vec4 uIslands[${MAX_ISLANDS}];
      varying vec3 vWorld;
      ${WAVE_GLSL}

      void main() {
        vec2 p = vWorld.xz;
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;

        // Analytic normal: big swell + small ripples that fade with distance.
        vec2 g = waveGrad(p, uTime);
        float df = exp(-dist * 0.007);
        // Ripples: two scrolling layers of a baked noise normal map (mipmapped, so
        // the far sea calms down instead of aliasing into stripes).
        vec4 t1 = texture2D(tNormal, p * 0.031 + vec2(uTime * 0.011, uTime * 0.007));
        vec4 t2 = texture2D(tNormal, p * 0.083 + vec2(-uTime * 0.019, uTime * 0.013));
        vec4 t3 = texture2D(tNormal, p * 0.0065 + vec2(uTime * 0.003, -uTime * 0.002));
        vec2 d = (t1.xy * 2.0 - 1.0) * 0.55 + (t2.xy * 2.0 - 1.0) * 0.4 + (t3.xy * 2.0 - 1.0) * 0.35;
        float rippleK = mix(0.25, 1.0, df) * (0.85 + uStorm * 0.9);
        g += d * rippleK;
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));

        // Shallows and surf around the nearest islands.
        float shore = 0.0;
        float foam = 0.0;
        float clear = 0.0;
        for (int i = 0; i < ${MAX_ISLANDS}; i++) {
          vec4 I = uIslands[i];
          if (I.z <= 0.0) continue;
          vec2 rel = p - I.xy;
          float dd = length(rel) - I.z;
          if (dd > 45.0) continue;
          float ang = atan(rel.y, rel.x);
          shore = max(shore, 1.0 - smoothstep(0.0, 40.0, dd));
          clear = max(clear, 1.0 - smoothstep(2.0, 16.0, dd));
          float wob = sin(ang * 7.0 + uTime * 0.5) * 1.2;
          float band = sin((dd + wob) * 0.75 - uTime * 1.5);
          float surf = smoothstep(0.72, 0.98, band) * (1.0 - smoothstep(2.0, 20.0, dd)) * smoothstep(-6.0, 0.0, dd);
          foam = max(foam, surf * 0.75);
        }

        vec3 base = mix(uDeep, uShallow, shore * 0.9);
        float h = waveH(p, uTime);
        float crest = smoothstep(0.2, 1.0, h / max(uWaveAmp, 0.01));
        // light glowing through the thin top of each swell
        base = mix(base, uShallow * 1.15, crest * (0.3 - uNight * 0.2));
        // storm whitecaps ride the crests
        float capN = texture2D(tNormal, p * 0.21 + vec2(uTime * 0.05, -uTime * 0.03)).w;
        float capS = smoothstep(0.86, 1.0, crest * 0.45 + capN * 0.55 + t2.w * 0.25);
        foam = max(foam, capS * uStorm * 0.7 * mix(0.15, 1.0, df));

        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        vec3 sky = mix(uHorizon, uZenith, pow(R.y, 0.5));
        float rl = max(dot(R, uLightDir), 0.0);
        float spec = (pow(rl, 220.0) * 1.6 + pow(rl, 28.0) * 0.12) * (1.0 + uNight * 3.0);

        vec3 col = mix(base, sky, fres * 0.85) + uLightColor * spec;
        col += vec3(0.65, 0.72, 1.0) * uFlash * (0.08 + fres * 0.5);
        col = mix(col, uFoam, foam);

        float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uHorizon, fog);

        float alpha = mix(1.0, 0.62, clear * (1.0 - fres));
        alpha = max(alpha, foam);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return { mesh, uniforms };
}

export function createSky(env) {
  const mat = new THREE.ShaderMaterial({
    uniforms: env,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uHorizon, uZenith, uSunDir, uSunColor;
      uniform float uNight, uStorm, uFlash;
      varying vec3 vDir;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.42));

        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (smoothstep(0.9990, 0.9995, sd) * 4.0 + pow(sd, 10.0) * 0.22 + pow(sd, 120.0) * 0.5) * (1.0 - uStorm * 0.85);

        float md = max(dot(d, -uSunDir), 0.0);
        col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9992, 0.9995, md) * 1.6 + pow(md, 60.0) * 0.12) * uNight * (1.0 - uStorm * 0.85);

        vec3 q = d * 170.0;
        float r = hash(floor(q));
        float star = step(0.9962, r) * smoothstep(0.5, 0.05, length(fract(q) - 0.5));
        star *= 0.6 + 0.4 * sin(r * 6000.0);
        col += vec3(star) * uNight * smoothstep(0.02, 0.25, d.y) * 1.4 * (1.0 - uStorm);
        col += vec3(0.7, 0.76, 1.0) * uFlash * (0.25 + 0.5 * h);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

// Foam decals that ride the same wave surface as the water.
export function createWake(env, foamColor) {
  const MAX = 320;
  const offs = new Float32Array(MAX * 2);
  const sa = new Float32Array(MAX * 2);
  const parts = Array.from({ length: MAX }, () => ({ age: 1, life: 1, s0: 0, s1: 0, vx: 0, vz: 0 }));
  let cursor = 0;

  const base = new THREE.PlaneGeometry(1, 1);
  base.rotateX(-Math.PI / 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const aOff = new THREE.InstancedBufferAttribute(offs, 2);
  const aSA = new THREE.InstancedBufferAttribute(sa, 2);
  aOff.setUsage(THREE.DynamicDrawUsage);
  aSA.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aOff', aOff);
  geo.setAttribute('aSA', aSA);
  geo.instanceCount = MAX;

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: env.uTime, uWaveAmp: env.uWaveAmp, uFoam: foamColor, tNormal: { value: waterNormalTexture() } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      attribute vec2 aOff;
      attribute vec2 aSA;
      varying vec2 vUv;
      varying vec2 vSeed;
      varying float vA;
      ${WAVE_GLSL}
      void main() {
        vUv = uv;
        vSeed = aOff * 0.017;
        vA = aSA.y;
        vec2 p = aOff + position.xz * aSA.x;
        vec3 wp = vec3(p.x, waveH(p, uTime) + 0.07, p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uFoam;
      uniform sampler2D tNormal;
      varying vec2 vUv;
      varying vec2 vSeed;
      varying float vA;
      void main() {
        // Broken, bubbly foam instead of a perfect disc.
        float r = length(vUv - 0.5) * 2.0;
        float n = texture2D(tNormal, vUv * 0.45 + vSeed).w;
        float a = smoothstep(0.2, 0.55, (1.0 - r) * 0.85 + n * 0.55 - 0.35) * vA;
        gl_FragColor = vec4(uFoam, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  return {
    mesh,
    emit(x, z, s0, s1, life, vx = 0, vz = 0) {
      const p = parts[cursor];
      p.age = 0; p.life = life; p.s0 = s0; p.s1 = s1; p.vx = vx; p.vz = vz;
      offs[cursor * 2] = x;
      offs[cursor * 2 + 1] = z;
      cursor = (cursor + 1) % MAX;
    },
    update(dt) {
      for (let i = 0; i < MAX; i++) {
        const p = parts[i];
        if (p.age >= p.life) { sa[i * 2] = 0; sa[i * 2 + 1] = 0; continue; }
        p.age += dt;
        const t = Math.min(1, p.age / p.life);
        offs[i * 2] += p.vx * dt;
        offs[i * 2 + 1] += p.vz * dt;
        sa[i * 2] = p.s0 + (p.s1 - p.s0) * Math.sqrt(t);
        sa[i * 2 + 1] = (1 - t) * (1 - t) * 0.7;
      }
      aOff.needsUpdate = true;
      aSA.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Continuous foam wake: a ribbon of points dropped behind the stern that
// spreads into a V and fades, foamy at the edges and churned in the middle.
// ---------------------------------------------------------------------------
export function createTrail(env, foamColor) {
  const N = 110;
  const pts = [];
  const pos = new Float32Array(N * 2 * 3);
  const dat = new Float32Array(N * 2 * 3);
  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aDat = new THREE.BufferAttribute(dat, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos);
  geo.setAttribute('aData', aDat);
  const idx = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: env.uTime, uWaveAmp: env.uWaveAmp, uFoam: foamColor, tNormal: { value: waterNormalTexture() } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `
      uniform float uTime;
      attribute vec3 aData;
      varying vec3 vData;
      varying vec2 vP;
      ${WAVE_GLSL}
      void main() {
        vData = aData; vP = position.xz;
        vec3 wp = vec3(position.x, waveH(position.xz, uTime) + 0.06, position.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uFoam; uniform sampler2D tNormal; uniform float uTime;
      varying vec3 vData; varying vec2 vP;
      void main() {
        float across = abs(vData.x);
        float age = clamp(vData.y, 0.0, 1.0);
        float n = texture2D(tNormal, vP * 0.09 + vec2(uTime * 0.01, 0.0)).w;
        float n2 = texture2D(tNormal, vP * 0.23 - vec2(0.0, uTime * 0.02)).w;
        // Kelvin-style wake: two thin diverging foam lines plus a churned centre
        // that is widest right behind the stern and dissolves quickly.
        float edge = smoothstep(0.84, 0.95, across) * (1.0 - smoothstep(0.95, 1.0, across));
        edge *= (0.4 + 0.6 * smoothstep(0.35, 0.8, n2 * 0.7 + n * 0.5)) * (1.0 - age * 0.6);
        float coreW = mix(0.55, 0.18, age);
        float core = (1.0 - smoothstep(0.0, coreW, across)) * smoothstep(0.3, 0.72, n * 0.75 + n2 * 0.45);
        core *= (1.0 - age) * (1.0 - age);
        float foam = edge * 0.6 + core;
        float fade = (1.0 - age) * vData.z * smoothstep(0.0, 0.03, age);
        float a = clamp(foam * fade, 0.0, 1.0) * 0.8;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uFoam, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const LIFE = 7;
  let dropT = 0;
  return {
    mesh,
    clear() { pts.length = 0; },
    update(dt, x, z, heading, speed) {
      for (const p of pts) p.age += dt;
      while (pts.length && pts[pts.length - 1].age > LIFE) pts.pop();
      dropT -= dt;
      const last = pts[0];
      const moved = last ? Math.hypot(x - last.x, z - last.z) : 99;
      if (Math.abs(speed) > 1.2 && (moved > 1.6 || dropT <= 0)) {
        dropT = 0.2;
        pts.unshift({ x, z, h: heading, age: 0, k: Math.min(1, Math.abs(speed) / 18) });
        if (pts.length > N) pts.pop();
      }
      // The newest point follows the stern so the ribbon stays attached.
      if (pts.length && Math.abs(speed) > 0.5) { pts[0].x = x; pts[0].z = z; pts[0].h = heading; }
      for (let i = 0; i < N; i++) {
        const p = pts[Math.min(i, pts.length - 1)];
        const o = i * 6;
        if (!p) { dat[o + 2] = dat[o + 5] = 0; continue; }
        const t = p.age / LIFE;
        const w = 1.0 + p.age * (1.0 + p.k * 4.2);
        const rx = Math.cos(p.h), rz = -Math.sin(p.h);
        pos[o] = p.x + rx * w; pos[o + 1] = 0; pos[o + 2] = p.z + rz * w;
        pos[o + 3] = p.x - rx * w; pos[o + 4] = 0; pos[o + 5] = p.z - rz * w;
        const live = i < pts.length ? p.k : 0;
        dat[o] = 1; dat[o + 1] = t; dat[o + 2] = live;
        dat[o + 3] = -1; dat[o + 4] = t; dat[o + 5] = live;
      }
      aPos.needsUpdate = true;
      aDat.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Far layer: hazy silhouettes of distant high islands ringing the horizon.
// Follows the camera so it always sits "at the edge of the world".
// ---------------------------------------------------------------------------
export function createHorizon(env) {
  const N = 360, R = 2700;
  const pos = [], shade = [];
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // a handful of island ranges, each a cluster of peaks
  const ranges = Array.from({ length: 9 }, () => ({ a: rnd() * Math.PI * 2, w: 0.12 + rnd() * 0.25, h: 40 + rnd() * 120, far: rnd() }));
  const heightAt = (a) => {
    let h = 0;
    for (const r of ranges) {
      let d = Math.abs(a - r.a); d = Math.min(d, Math.PI * 2 - d);
      if (d > r.w) continue;
      const k = 1 - d / r.w;
      const bumps = 0.75 + 0.25 * Math.sin(a * 53 + r.h) + 0.15 * Math.sin(a * 131 + r.a * 7);
      h = Math.max(h, r.h * k * k * (3 - 2 * k) * bumps);
    }
    return h;
  };
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const h0 = heightAt(a0), h1 = heightAt(a1);
    if (h0 < 1 && h1 < 1) continue;
    const x0 = Math.sin(a0) * R, z0 = Math.cos(a0) * R, x1 = Math.sin(a1) * R, z1 = Math.cos(a1) * R;
    pos.push(x0, -40, z0, x1, -40, z1, x1, h1, z1, x0, -40, z0, x1, h1, z1, x0, h0, z0);
    shade.push(0, 0, 1, 0, 1, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHorizon: env.uHorizon, uZenith: env.uZenith, uNight: env.uNight, uStorm: env.uStorm, uAlpha: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float aShade; varying float vShade; void main(){ vShade = aShade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uHorizon, uZenith; uniform float uNight, uStorm, uAlpha; varying float vShade;
      void main(){
        vec3 tone = mix(uHorizon, uZenith, 0.55) * mix(0.72, 0.55, uNight);
        vec3 col = mix(uHorizon, tone, 0.42 + vShade * 0.18);
        gl_FragColor = vec4(col, uAlpha * (1.0 - uStorm * 0.85));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -8;
  return { mesh, mat };
}
