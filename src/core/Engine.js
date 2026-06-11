// Engine — renderer, scene, dynamic camera rig, post-processing stack
// (bloom + chromatic aberration + scanlines + vignette + hit-flash) and the
// fixed render loop. Supports a global timeScale for fail slow-motion.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const CyberScreenShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAberration: { value: 0.0016 },
    uScanline: { value: 0.12 },
    uVignette: { value: 0.9 },
    uFlash: { value: 0 },
    uGlitch: { value: 0 }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uAberration, uScanline, uVignette, uFlash, uGlitch;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;

      // glitch: horizontal slice displacement
      if (uGlitch > 0.001) {
        float band = floor(uv.y * 24.0 + uTime * 60.0);
        float n = hash(vec2(band, floor(uTime * 90.0)));
        if (n > 1.0 - uGlitch * 0.6) {
          uv.x += (n - 0.5) * 0.08 * uGlitch;
        }
      }

      // chromatic aberration, stronger at borders
      vec2 fromC = uv - 0.5;
      float r2 = dot(fromC, fromC);
      vec2 off = fromC * (uAberration * (1.0 + r2 * 9.0)) * 9.0;
      float cr = texture2D(tDiffuse, uv + off).r;
      vec2 gb = vec2(texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
      vec3 col = vec3(cr, gb.x, gb.y);

      // scanlines
      float sl = sin((vUv.y + uTime * 0.06) * 800.0) * 0.5 + 0.5;
      col *= 1.0 - uScanline * sl * 0.55;
      // subtle rolling band
      float roll = smoothstep(0.0, 0.35, abs(fract(vUv.y - uTime * 0.04) - 0.5));
      col *= 0.97 + roll * 0.03;

      // vignette
      float vig = smoothstep(1.25, 0.35, length(fromC) * uVignette * 1.6);
      col *= mix(0.55, 1.0, vig);

      // hit flash (additive white pop)
      col += uFlash * vec3(0.9, 0.95, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }`
};

export class Engine {
  constructor(container) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04020a);
    this.scene.fog = new THREE.Fog(0x04020a, 30, 110);

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 300);

    // camera rig state
    this.camBase = new THREE.Vector3(0, 3.3, 7.6);
    this.camLook = new THREE.Vector3(0, 0.6, -14);
    this.camDrop = 0;        // combo-driven lowering 0..1
    this.shake = 0;          // impulse decays
    this.timeScale = 1;      // fail slow-mo
    this.mode = 'menu';      // menu | game
    this._menuT = 0;

    // post stack
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight), 0.8, 0.5, 0.3
    );
    this.composer.addPass(this.bloom);
    this.screenFx = new ShaderPass(CyberScreenShader);
    this.composer.addPass(this.screenFx);
    this.composer.addPass(new OutputPass());

    this._clock = new THREE.Clock();
    this._elapsed = 0;
    this._onResize = () => {
      const w = window.innerWidth, h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);
  }

  /** raw frame delta (unscaled), capped to avoid spiral after tab-out */
  tickRaw() {
    const dt = Math.min(this._clock.getDelta(), 0.05);
    this._elapsed += dt;
    return dt;
  }

  addShake(amount) { this.shake = Math.min(1.2, this.shake + amount); }
  flash(amount) {
    this.screenFx.uniforms.uFlash.value = Math.min(0.35, this.screenFx.uniforms.uFlash.value + amount);
  }
  glitchPulse(amount) {
    this.screenFx.uniforms.uGlitch.value = Math.min(1, this.screenFx.uniforms.uGlitch.value + amount);
  }

  /** combo01 0..1, level audio loudness, beat 0..1 beat envelope */
  updateCamera(dt, combo01, level, beat) {
    const t = this._elapsed;
    if (this.mode === 'menu') {
      this._menuT += dt;
      const mt = this._menuT * 0.18;
      this.camera.position.set(Math.sin(mt) * 6, 4.2 + Math.sin(mt * 0.7) * 1.2, 9 + Math.cos(mt * 0.5) * 2);
      this.camera.lookAt(0, 1.5, -30);
    } else {
      // drop lower + push in as combo builds → speed/adrenaline
      this.camDrop += ((combo01) - this.camDrop) * Math.min(1, dt * 1.5);
      const drop = this.camDrop;
      const sway = Math.sin(t * 0.6) * 0.18 + Math.sin(t * 1.7) * 0.06;
      const bob = Math.sin(t * 1.1) * 0.07 + beat * 0.09 * (0.4 + drop);
      const px = sway * (0.5 + drop * 0.8);
      const py = this.camBase.y - drop * 1.25 + bob;
      const pz = this.camBase.z - drop * 1.1;
      // shake impulse
      this.shake = Math.max(0, this.shake - dt * 4.5);
      const s = this.shake * this.shake;
      this.camera.position.set(
        px + (Math.random() - 0.5) * 0.3 * s,
        py + (Math.random() - 0.5) * 0.22 * s,
        pz + (Math.random() - 0.5) * 0.12 * s
      );
      this.camera.lookAt(
        this.camLook.x + sway * 0.4,
        this.camLook.y - drop * 0.5,
        this.camLook.z
      );
      this.camera.rotation.z += sway * 0.04 + (Math.random() - 0.5) * 0.02 * s;
    }

    // post uniforms
    const fx = this.screenFx.uniforms;
    fx.uTime.value = t;
    fx.uFlash.value = Math.max(0, fx.uFlash.value - dt * 3.2);
    fx.uGlitch.value = Math.max(0, fx.uGlitch.value - dt * 2.4);
    fx.uAberration.value = 0.0012 + level * 0.0014 + this.shake * 0.002;
    // restrained bloom: enough neon to glow, never enough to wash out notes
    this.bloom.strength = 0.6 + level * 0.45 + beat * 0.18 + combo01 * 0.22;
  }

  render() { this.composer.render(); }

  setMode(m) { this.mode = m; this.camDrop = 0; }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.composer.dispose();
    this.renderer.dispose();
  }
}
