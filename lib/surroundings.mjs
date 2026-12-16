// Presentation only. The map still owns the playable tiles and collision.
import * as T from "three";

export const ceilingHeight = 3.85;
export const skies = {
  day: {
    horizon: 0xdaf4ff,
    zenith: 0x2483dc,
    sun: 0xfff7cd,
    mist: 0xcee4e3,
    grass: 0x70a75d,
    hill: 0x659486,
    peak: 0x7794b4,
    direct: 0xfff4d6,
    ambient: 0xe1f5ff,
    intensity: 1,
  },
  sunset: {
    horizon: 0xffbd75,
    zenith: 0x6254b4,
    sun: 0xffefae,
    mist: 0xe4a5a3,
    grass: 0x89944f,
    hill: 0x805c7d,
    peak: 0x92689b,
    direct: 0xffb16b,
    ambient: 0xffdfde,
    intensity: 0.87,
  },
  night: {
    horizon: 0x576eae,
    zenith: 0x090e2c,
    sun: 0xd8faff,
    mist: 0x354470,
    grass: 0x497b68,
    hill: 0x293f60,
    peak: 0x384d7b,
    direct: 0x9ec8ff,
    ambient: 0xacc9ff,
    intensity: 0.64,
  },
};

// An inside-out sphere follows the eye, so the sun and horizon stay at infinity.
// A panoramic photo can replace the sky without changing the scene's lighting.
export function skyDome(scene, sky, panorama, media, invalidate) {
  const uniforms = {
    horizon: { value: new T.Color(sky.horizon) },
    zenith: { value: new T.Color(sky.zenith) },
    sun: { value: new T.Color(sky.sun) },
    night: { value: sky === skies.night },
    elevation: { value: sky === skies.sunset ? 0.116 : 0.18 },
  };
  const geometry = new T.SphereGeometry(85, 64, 32);
  geometry.scale(-1, 1, 1);
  const shader = new T.ShaderMaterial({
    uniforms,
    depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 horizon, zenith, sun;
      uniform bool night;
      uniform float elevation;
      float hash(vec2 p) {
        vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
        a += dot(a,a.yzx + 33.33);
        return fract((a.x + a.y) * a.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main() {
        vec3 d = normalize(ray);
        float h = max(d.y,0.);
        vec3 color = mix(horizon,zenith,1.-exp(-h*9.));
        vec3 light = normalize(vec3(-.36,elevation,-1.));
        float r = distance(d,light);
        if(night){
          vec2 p = d.xz / (1.+h) * 135.;
          float star = smoothstep(.965,1.,hash(floor(p))) *
            (1.-smoothstep(.035,.14,length(fract(p)-.5)));
          color += star*smoothstep(.03,.21,h);
        } else {
          vec2 q = d.xz * (1.2 / (h+.05));
          float n = .65*noise(q)+.24*noise(q*2.3)+.11*noise(q*5.1);
          float cloud = smoothstep(.51,.65,n)*smoothstep(.035,.19,h);
          color = mix(color, mix(horizon,vec3(1.),.6),cloud*.76);
        }
        color += sun * (.26*exp(-r*7.)+.62*exp(-r*29.));
        color = mix(color,sun,1.-smoothstep(.033,.035,r));
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new T.Mesh(geometry, shader);
  dome.renderOrder = -10;
  scene.add(dome);
  let disposed = false,
    localUrl,
    texture;
  const release = () => {
    if (localUrl) URL.revokeObjectURL(localUrl);
    localUrl = null;
  };
  if (panorama) {
    if (media)
      localUrl = URL.createObjectURL(
        new Blob([media[panorama]], {
          type: "image/" + panorama.split(".").pop().replace(/^jpg$/, "jpeg"),
        }),
      );
    texture = new T.TextureLoader().load(
      localUrl || panorama,
      (map) => {
        release();
        if (disposed) return;
        map.colorSpace = T.SRGBColorSpace;
        dome.material = new T.MeshBasicMaterial({ map, depthWrite: false, fog: false });
        invalidate();
      },
      undefined,
      () => {
        release();
        if (!disposed) console.warn("Could not load panorama. Using the built-in sky.");
      },
    );
  }
  return {
    follow(camera) {
      dome.position.copy(camera.position);
    },
    dispose() {
      disposed = true;
      release();
      texture?.dispose();
      if (dome.material !== shader) dome.material.dispose();
      geometry.dispose();
      shader.dispose();
    },
  };
}

// These parts share the renderer's instancing batches. Keep tall scenery beyond
// maximum zoom so the moving camera never passes through a tree or hillside.
export function landscape({ sky, w, d, block, part, shapes, panorama, walk }) {
  let seed = 734;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const rock = new T.DodecahedronGeometry(0.5);
  const cone = new T.ConeGeometry(0.5, 1, 8);
  const patch = new T.CircleGeometry(0.5, 12);
  shapes.push(rock, cone, patch);
  block(sky.grass, 0, -0.23, 0, walk ? 155 : w + 4, 0.34, walk ? 155 : d + 4);
  // Meadow edges, low bushes and clusters of daisies.
  for (let side = 0; side < 4; side++) {
    const length = side % 2 ? d : w;
    for (let i = 0; i < length * 2; i++) {
      const along = (rand() - 0.5) * (length + 2);
      const out = ((side % 2 ? w : d) * 0.5 + 0.65 + rand() * (walk ? 4 : 1)) * (side < 2 ? 1 : -1);
      const x = side % 2 ? out : along,
        z = side % 2 ? along : out;
      const s = 0.22 + rand() * 0.58;
      part(rock, rand() < 0.5 ? 0x559843 : 0x87b84a, x, 0.04, z, s * 1.6, s, s, false, 0, rand() * 3);
      if (i % 3 === 0)
        for (let j = 0; j < 4; j++)
          part(
            rock,
            j % 2 ? 0xffcd48 : 0xfff5d6,
            x + rand() * 0.36 - 0.18,
            s * 0.46,
            z + rand() * 0.25 - 0.125,
            0.095,
            0.08,
            0.095,
          );
    }
  }
  if (!walk || panorama) return;
  for (let i = 0; i < 76; i++) {
    const a = i * 2.4,
      far = i % 2 === 0;
    const radius = far ? 54 : 39;
    const h = far ? 9 + rand() * 14 : 4 + rand() * 8;
    const x = Math.cos(a) * radius,
      z = Math.sin(a) * radius;
    if (far) part(cone, sky.peak, x, -2, z, 21 + rand() * 16, h, 28, false, 0, a);
    else part(rock, sky.hill, x, -2, z, 23, h, 20, false, 0, a);
  }
  const shade = new T.Color(sky.grass).multiplyScalar(0.55);
  const leaves = [0x367460, 0x478545, 0x628e3c, 0x80a340, 0x43855a, 0xc09238];
  for (let i = 0; i < 145; i++) {
    const angle = i * 2.4;
    const dx = Math.sin(angle),
      dz = Math.cos(angle);
    const radius = Math.min((w / 2 + 10) / Math.abs(dx), (d / 2 + 10) / Math.abs(dz)) + rand() * 14;
    const x = dx * radius,
      z = dz * radius;
    const h = 2 + rand() * 4;
    part(
      patch,
      shade,
      x + h * 0.15,
      -0.048,
      z + h * 0.12,
      h * 0.96,
      h * 0.7,
      1,
      false,
      -Math.PI / 2,
      0,
      -0.5,
    );
    block(0x6e4633, x, h * 0.29, z, 0.105 * h, h * 0.61, 0.1 * h);
    if (rand() < 0.53) {
      for (let j = 0; j < 3; j++) {
        const width = (0.69 - j * 0.11) * h;
        part(
          cone,
          [0x1f554f, 0x2d7060, 0x448754][j],
          x,
          h * (0.47 + 0.17 * j),
          z,
          width,
          h * 0.53,
          width,
          false,
          0,
          angle,
        );
      }
    } else {
      const tint = leaves[Math.floor(rand() * leaves.length)];
      for (let j = 0; j < 3; j++) {
        const s = (0.48 + rand() * 0.3) * h;
        part(
          rock,
          new T.Color(tint).offsetHSL(0, 0, 0.043 * j),
          x + Math.cos(angle + j * 2) * 0.17 * h,
          h * (0.55 + 0.108 * j),
          z + Math.sin(angle + j * 2) * 0.17 * h,
          s,
          s * 0.92,
          s,
          false,
          0,
          angle,
        );
      }
    }
  }
}

export function fence(block, x, y) {
  const post = (x + y) % 3 === 0;
  block(0x584235, 0, 0.09, -0.51, 1.015, 0.22, 0.26);
  for (const height of [0.36, 0.68]) block(0xa87443, 0, height, -0.51, 1.02, 0.1, 0.1);
  block(0x715038, -0.44, 0.43, -0.51, 0.14, 0.96, 0.15);
  block(0xc19461, -0.44, 0.91, -0.51, 0.19, 0.07, 0.2);
  if (post) {
    block(0x273443, -0.44, 1, -0.51, 0.23, 0.1, 0.23);
    block(0xffdc86, -0.44, 1.15, -0.51, 0.18, 0.24, 0.18, true);
    block(0x273443, -0.44, 1.32, -0.51, 0.29, 0.1, 0.29);
    block(0x425063, -0.44, 1.4, -0.51, 0.17, 0.08, 0.17);
  }
}

export function upperWall(block, colors, index) {
  const { trim, wall, accent } = colors;
  block(trim, 0, 2.96, -0.55, 1.015, 1.89, 0.18);
  block(wall, 0, 2.88, -0.45, 0.95, 1.27, 0.1);
  block(trim, 0, 3.51, -0.4, 1.015, 0.18, 0.34);
  block(accent, 0, 3.48, -0.221, 1.01, 0.036, 0.02, true);
  if (index % 3 === 0) {
    block(trim, 0, 2.84, -0.33, 0.25, 1.5, 0.28);
    block(wall, 0, 2.83, -0.16, 0.14, 1.11, 0.07);
  } else {
    block(trim, 0, 2.83, -0.38, 0.82, 0.62, 0.06);
    for (let j = 0; j < 4; j++) block(wall, 0, 2.63 + 0.13 * j, -0.336, 0.73, 0.057, 0.04, false, 0.25);
  }
}

// A service floor and a ceiling extending beyond the room keep the view
// enclosed even when the camera backs through a cutaway wall.
export function interior(block, colors, w, d, roof) {
  const { trim, wall, light, accent } = colors;
  const width = w + 24,
    depth = d + 24;
  if (!roof) {
    block(trim, 0, -0.24, 0, width, 0.3, depth);
    for (let i = -Math.ceil(width / 2); i <= width / 2; i += 2)
      block(wall, i, -0.09, 0, 0.036, 0.01, depth);
    for (let i = -Math.ceil(depth / 2); i <= depth / 2; i += 2)
      block(wall, 0, -0.09, i, width, 0.01, 0.036);
    for (const sign of [-1, 1]) {
      block(wall, sign * (w / 2 + 1), -0.085, 0, 0.24, 0.01, d + 2);
      block(wall, 0, -0.085, sign * (d / 2 + 1), w + 2, 0.01, 0.24);
      block(accent, sign * (w / 2 + 1), -0.078, 0, 0.032, 0.01, d + 2, true);
      block(accent, 0, -0.078, sign * (d / 2 + 1), w + 2, 0.01, 0.032, true);
    }
    return;
  }
  const h = ceilingHeight;
  block(wall, 0, h + 0.08, 0, width, 0.16, depth);
  for (let x = 0; x < width; x += 2) block(trim, x - width / 2, h - 0.048, 0, 0.085, 0.1, depth);
  for (let z = 0; z < depth; z += 2) {
    block(trim, 0, h - 0.04, z - depth / 2, width, 0.08, 0.1);
    for (let x = 1; x < width; x += 4) {
      const a = x - width / 2,
        b = z + 1 - depth / 2;
      block(trim, a, h - 0.05, b, 1.64, 0.11, 0.62);
      block(light, a, h - 0.11, b, 1.46, 0.025, 0.45, true);
      block(0xe2faff, a, h - 0.13, b, 1.37, 0.02, 0.32, true);
    }
  }
}
