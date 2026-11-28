import * as THREE from 'three';

// Soft shadows, ambient occlusion and smooth edges come from averaging many renders, each with the key
// light, sky light and camera nudged a little. The preview and the saved picture use the same path.

const PREVIEW_SAMPLES = matchMedia('(pointer: coarse)').matches ? 24 : 48;
const SHADOW_SIZE = 2048;

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const pass = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({
  vertexShader: VERTEX, fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, uniforms,
  depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra,
});

// low-discrepancy sequence, so the same picture comes out every time
function halton(i, base) {
  let f = 1, r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base); }
  return r;
}

export function createStudio(renderer, scene, camera) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x000000, 0);

  const directional = (shadow) => {
    const light = new THREE.DirectionalLight();
    light.target.position.set(0, 18, 0);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
      Object.assign(light.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 200 });
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.12;
    }
    scene.add(light, light.target);
    return light;
  };
  const key = directional(true), sky = directional(true), rimA = directional(false), rimB = directional(false);
  // optional second lamp; it only costs a shadow pass while it is on
  const lamp = directional(true);
  lamp.castShadow = false;
  lamp.intensity = 0;
  const hemi = new THREE.HemisphereLight();
  scene.add(hemi);

  const aim = (light, direction, height) => {
    const a = THREE.MathUtils.degToRad(direction), e = THREE.MathUtils.degToRad(height);
    light.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(80)
      .add(light.target.position);
    light.position.sub(light.target.position).multiplyScalar(1 + reach / 80).add(light.target.position);
  };
  let reach = 0; // extra distance for casts wider than one player

  /** Centres the lights on the cast and widens the shadows to fit it. */
  function setBounds({ x, z, radius }) {
    reach = radius - 30;
    for (const light of [key, sky, rimA, rimB, lamp]) {
      light.target.position.set(x, 18, z);
      if (!light.shadow) continue;
      Object.assign(light.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, far: 200 + radius * 2 });
      light.shadow.camera.updateProjectionMatrix();
    }
    if (settings) aim(lamp, settings.extraDirection, settings.extraHeight);
  }

  let settings;
  function setLights(next) {
    settings = next;
    key.color.set(next.color);
    sky.color.set(next.sky);
    hemi.color.set(next.sky);
    hemi.groundColor.set('#6a4a30');
    rimA.color.set(next.rimLeft);
    rimB.color.set(next.rimRight);
    lamp.color.set(next.extraColor);
    lamp.castShadow = next.extra;
    lamp.intensity = next.extra ? (2.2 * next.extraStrength) / 100 : 0;
    aim(lamp, next.extraDirection, next.extraHeight);
  }

  // Rims follow the camera so there is always a lit edge on both sides.
  function placeRims() {
    const view = camera.position.clone().sub(key.target.position);
    const azimuth = THREE.MathUtils.radToDeg(Math.atan2(view.x, view.z));
    aim(rimA, azimuth - 143, 18);
    aim(rimB, azimuth + 130, 35);
    rimA.intensity = (3.2 * settings.rimLeftPower) / 100;
    rimB.intensity = (2.4 * settings.rimRightPower) / 100;
  }

  // i = null is the quick frame shown while something is moving
  function lightSample(i) {
    const strength = settings.strength / 100, ambient = settings.ambient / 100;
    placeRims();
    key.intensity = 2.5 * strength;
    if (i === null) {
      aim(key, settings.direction, settings.height);
      sky.intensity = 0;
      hemi.intensity = 1.7 * ambient;
      return;
    }
    const r = Math.sqrt(halton(i + 1, 2)) * 9 * (settings.soft / 100), t = halton(i + 1, 3) * Math.PI * 2;
    aim(key, settings.direction + r * Math.cos(t), settings.height + r * Math.sin(t));
    // one random patch of sky per sample adds up to soft ambient light with occlusion
    aim(sky, halton(i + 1, 5) * 360, THREE.MathUtils.radToDeg(Math.asin(0.05 + 0.93 * halton(i + 1, 7))));
    sky.intensity = 1.5 * ambient;
    hemi.intensity = 0.35 * ambient;
  }

  // set by the camera controls: roll in degrees, blur 0..100, focus point and nearer/farther shift
  const view = { roll: 0, blur: 0, shift: 0, focus: new THREE.Vector3() };

  // characters are on layer 1 too, so they can be traced on their own for the outline
  scene.traverse(o => { if (o.isLight) o.layers.enableAll(); });
  const outline = { width: 0, color: '#ffffff', shadow: false };

  // ---- render targets ----
  const target = (samples = 0) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthBuffer: true });
  const frame = target(), sum = target(), smallA = target(), smallB = target(), cutout = target(4);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material, to) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(quad, flat);
  };

  const add = pass('uniform sampler2D map; void main() { gl_FragColor = texture2D(map, vUv); }', { map: { value: frame.texture } }, {
    blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
    blendSrcAlpha: THREE.ConstantAlphaFactor, blendDstAlpha: THREE.OneMinusConstantAlphaFactor,
  });
  // glow source: only what is brighter than paper white
  const bright = pass(`uniform sampler2D map; uniform vec2 texel;
    void main() {
      vec4 c = vec4(0.0);
      for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2) c += texture2D(map, vUv + texel * vec2(x, y));
      c /= 4.0;
      // rgb feeds the glow, alpha is how much of the character is around
      gl_FragColor = vec4(c.rgb * smoothstep(0.35, 1.1, max(c.r, max(c.g, c.b))), c.a);
    }`, { map: { value: null }, texel: { value: new THREE.Vector2() } });
  const blur = pass(`uniform sampler2D map; uniform vec2 step;
    void main() {
      vec4 c = texture2D(map, vUv) * 0.227;
      c += (texture2D(map, vUv + step * 1.385) + texture2D(map, vUv - step * 1.385)) * 0.316;
      c += (texture2D(map, vUv + step * 3.231) + texture2D(map, vUv - step * 3.231)) * 0.0702;
      gl_FragColor = c;
    }`, { map: { value: null }, step: { value: new THREE.Vector2() } });

  const background = {
    mode: { value: 1 }, // 0 transparent, 1 gradient, 2 picture
    colorA: { value: new THREE.Color() }, colorB: { value: new THREE.Color() },
    picture: { value: null }, cover: { value: new THREE.Vector2(1, 1) },
  };
  const composite = pass(`uniform sampler2D map; uniform sampler2D glowMap; uniform float glow;
    uniform vec3 hazeA; uniform vec3 hazeB;
    uniform float exposure; uniform float saturation; uniform float grade; uniform vec3 shadowTint; uniform vec3 highTint;
    uniform float grain; uniform float vignette; uniform float aspect;
    uniform sampler2D cutout; uniform float edgeWidth; uniform vec3 edgeColor; uniform float edgeShadow;
    // how close the character is: the most covered of the points on two rings around this one
    float near(vec2 at, float radius) {
      float most = texture2D(cutout, at).a;
      for (int i = 0; i < 24; i++) {
        float a = float(i) * 0.2617994;
        vec2 step = vec2(cos(a) / aspect, sin(a)) * radius;
        most = max(most, max(texture2D(cutout, at + step).a, texture2D(cutout, at + step * 0.5).a));
      }
      return most;
    }
    uniform int mode; uniform vec3 colorA; uniform vec3 colorB; uniform sampler2D picture; uniform vec2 cover;
    vec3 shoulder(vec3 c) { return mix(c, 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2)), step(0.8, c)); }
    void main() {
      vec4 fg = texture2D(map, vUv);
      vec4 around = texture2D(glowMap, vUv);
      float edge = smoothstep(0.7, 1.0, fg.a) * (1.0 - around.a); // not on the floor shadow
      vec3 haze = mix(hazeA, hazeB, smoothstep(0.25, 0.75, vUv.x)) * edge;
      vec3 color = shoulder(fg.rgb * exposure + (around.rgb + haze * 0.35) * glow);
      float alpha = fg.a;
      if (mode == 0) {
        color = alpha > 0.0 ? min(color / alpha, 1.0) : vec3(0.0);
      } else {
        vec3 bg = mode == 1
          ? mix(colorA, colorB, smoothstep(0.0, 1.0, (vUv.x + vUv.y) * 0.5))
          : texture2D(picture, (vUv - 0.5) * cover + 0.5).rgb;
        color += bg * (1.0 - alpha);
        alpha = 1.0;
      }
      gl_FragColor = vec4(color, alpha);
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(lum), c, saturation);
      vec3 tint = mix(shadowTint, highTint, smoothstep(0.1, 0.9, lum));
      c += (tint - dot(tint, vec3(0.2126, 0.7152, 0.0722))) * grade * 0.4;
      c *= 1.0 - vignette * smoothstep(0.25, 1.0, length(vUv - 0.5) * 1.414);
      // grain cells are tied to the picture, not the pixels, so every export size looks alike
      vec2 cell = floor(vUv * vec2(aspect, 1.0) * 1080.0);
      float noise = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
      c += (noise - 0.5) * grain * 0.22;
      alpha = gl_FragColor.a;
      if (edgeWidth > 0.0) {
        float body = texture2D(cutout, vUv).a;
        float ring = clamp(near(vUv, edgeWidth) - body, 0.0, 1.0);
        // the sticker shadow falls down and to the right of the outline
        float shade = edgeShadow * 0.4 * near(vUv + vec2(-1.6 / aspect, 1.6) * edgeWidth, edgeWidth) * (1.0 - max(body, ring));
        c *= 1.0 - shade;
        c = mix(c, edgeColor, ring);
        alpha = max(alpha, max(ring, shade));
      }
      gl_FragColor.a = alpha;
      gl_FragColor.rgb = clamp(c, 0.0, 1.0) * alpha;
    }`, { map: { value: sum.texture }, glowMap: { value: smallA.texture }, glow: { value: 0 }, hazeA: { value: new THREE.Color() }, hazeB: { value: new THREE.Color() },
      exposure: { value: 1 }, saturation: { value: 1 }, grade: { value: 0 }, shadowTint: { value: new THREE.Vector3() },
      highTint: { value: new THREE.Vector3() }, grain: { value: 0 }, vignette: { value: 0 }, aspect: { value: 1 },
      cutout: { value: cutout.texture }, edgeWidth: { value: 0 }, edgeColor: { value: new THREE.Vector3() }, edgeShadow: { value: 0 }, ...background });

  let width = 1, height = 1;
  function setSize(w, h, msaa) {
    width = w; height = h;
    if (frame.samples !== msaa) { frame.samples = msaa; frame.dispose(); }
    frame.setSize(w, h);
    sum.setSize(w, h);
    cutout.setSize(w, h);
    const sw = Math.max(1, w >> 3), sh = Math.max(1, h >> 3);
    smallA.setSize(sw, sh);
    smallB.setSize(sw, sh);
  }

  /** Renders sample i and folds it into the average. */
  function accumulate(i) {
    lightSample(i);
    const home = camera.position.clone(), aimed = camera.quaternion.clone();
    camera.rotateZ(THREE.MathUtils.degToRad(view.roll));
    if (i === null) {
      camera.clearViewOffset();
    } else {
      let x = halton(i + 1, 2) - 0.5, y = halton(i + 1, 3) - 0.5;
      if (view.blur > 0) {
        // depth of field: look from a different spot on the lens each time, keeping the focus plane still
        const forward = camera.getWorldDirection(new THREE.Vector3());
        const distance = Math.max(1, view.focus.clone().sub(camera.position).dot(forward) + view.shift);
        const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        // at full strength, things far behind smear over 5% of the picture height
        const aperture = (view.blur / 100) * 0.05 * distance * tan * 2;
        const r = Math.sqrt(halton(i + 1, 11)) * aperture, a = halton(i + 1, 13) * Math.PI * 2;
        const dx = r * Math.cos(a), dy = r * Math.sin(a);
        camera.position.add(new THREE.Vector3(dx, dy, 0).applyQuaternion(camera.quaternion));
        const pixels = height / (2 * distance * tan);
        x -= dx * pixels;
        y += dy * pixels;
      }
      camera.setViewOffset(width, height, x, y, width, height);
    }
    camera.updateMatrixWorld();
    renderer.setRenderTarget(frame);
    renderer.clear();
    renderer.render(scene, camera);
    camera.clearViewOffset();
    camera.position.copy(home);
    camera.quaternion.copy(aimed);
    camera.updateMatrixWorld();
    add.blendAlpha = i ? 1 / (i + 1) : 1;
    renderer.autoClear = false;
    draw(add, sum);
    renderer.autoClear = true;
  }

  // the characters alone, from the same camera, without jitter
  function traceCharacters() {
    const aimed = camera.quaternion.clone();
    camera.rotateZ(THREE.MathUtils.degToRad(view.roll));
    camera.updateMatrixWorld();
    camera.layers.set(1);
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(cutout);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = true;
    camera.layers.set(0);
    camera.quaternion.copy(aimed);
    camera.updateMatrixWorld();
  }

  /** Adds glow and background and draws the result to the canvas. */
  function present() {
    bright.uniforms.map.value = sum.texture;
    bright.uniforms.texel.value.set(2 / width, 2 / height);
    draw(bright, smallA);
    // radius relative to the picture, so the glow looks the same at every export size
    const spread = Math.max(width, height) / 8 / 160;
    for (const s of [1, 2]) {
      blur.uniforms.map.value = smallA.texture;
      blur.uniforms.step.value.set((s * spread) / smallA.width, 0);
      draw(blur, smallB);
      blur.uniforms.map.value = smallB.texture;
      blur.uniforms.step.value.set(0, (s * spread) / smallA.height);
      draw(blur, smallA);
    }
    composite.uniforms.glow.value = (settings.glow / 100) * 0.9;
    composite.uniforms.hazeA.value.set(settings.rimLeft).multiplyScalar(settings.rimLeftPower / 100);
    composite.uniforms.hazeB.value.set(settings.rimRight).multiplyScalar(settings.rimRightPower / 100);
    const u = composite.uniforms;
    u.exposure.value = settings.brightness / 100;
    u.saturation.value = settings.saturation / 100;
    u.grade.value = settings.grade / 100;
    u.grain.value = settings.grain / 100;
    u.vignette.value = settings.vignette / 100;
    u.aspect.value = width / height;
    // tints are used as screen colors, so no color space conversion
    for (const key of ['shadowTint', 'highTint']) {
      const n = parseInt(settings[key].slice(1), 16);
      u[key].value.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    }
    u.edgeWidth.value = (outline.width / 100) * 0.018;
    if (outline.width) {
      traceCharacters();
      u.edgeShadow.value = outline.shadow ? 1 : 0;
      const n = parseInt(outline.color.slice(1), 16);
      u.edgeColor.value.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    }
    draw(composite, null);
  }

  return {
    setLights, setBounds, setSize, accumulate, present, background, view, outline,
    // blur needs more samples to look smooth
    get samples() { return view.blur > 0 ? PREVIEW_SAMPLES * 2 : PREVIEW_SAMPLES; },
    maxSize: renderer.capabilities.maxTextureSize,
  };
}
