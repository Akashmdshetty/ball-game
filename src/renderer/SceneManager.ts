import * as THREE from 'three';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export class SceneManager {
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public sunLight: THREE.DirectionalLight;
  public ambientLight: THREE.AmbientLight;
  public hemiLight: THREE.HemisphereLight;
  private canvas: HTMLCanvasElement;
  private quality: GraphicsQuality = 'high';
  private skyMesh!: THREE.Mesh;
  private cloudGroup: THREE.Group = new THREE.Group();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();

    const { width, height } = this.getViewportSize();

    // Perspective Camera with wide field of view for dynamic race framing
    this.camera = new THREE.PerspectiveCamera(
      60,
      width / height,
      0.1,
      2000
    );
    this.camera.position.set(0, 30, 45);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Atmospheric lighting
    this.hemiLight = new THREE.HemisphereLight(0x709fff, 0x1b2838, 0.7);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
    this.scene.add(this.ambientLight);

    // Sun light with shadow casting
    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.4);
    this.sunLight.position.set(60, 120, 80);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 400;
    const d = 120;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0003;
    this.scene.add(this.sunLight);

    // Build stylized Sky & Environment
    this.buildSky();
    this.buildAtmosphericClouds();

    // Window & container resize handler (supports 9:16 mobile frame toggling)
    window.addEventListener('resize', () => this.onWindowResize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      const ro = new ResizeObserver(() => this.onWindowResize());
      ro.observe(this.canvas.parentElement);
    }
  }

  private getViewportSize(): { width: number; height: number } {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth || window.innerWidth);
    const height = Math.max(1, parent?.clientHeight || window.innerHeight);
    return { width, height };
  }

  private buildSky() {
    // Gradient sky dome with procedural shader
    const vertexShader = `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;

    const fragmentShader = `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition + offset).y;
        gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0);
      }
    `;

    const uniforms = {
      topColor: { value: new THREE.Color(0x0a1931) }, // deep vibrant navy
      bottomColor: { value: new THREE.Color(0x185adb) }, // bright electric sapphire
      offset: { value: 33 },
      exponent: { value: 0.6 }
    };

    const skyGeo = new THREE.SphereGeometry(1200, 32, 16);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      side: THREE.BackSide,
      depthWrite: false
    });

    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    // Distant floating decorative halo rings & stars
    const ringGeo = new THREE.TorusGeometry(350, 4, 16, 100);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.25,
      wireframe: true
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 3;
    ringMesh.position.set(0, -50, 0);
    this.scene.add(ringMesh);
  }

  private buildAtmosphericClouds() {
    // Stylized low-poly clouds floating in the distance
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.1,
      transparent: true,
      opacity: 0.55
    });

    const boxGeo = new THREE.DodecahedronGeometry(25, 1);

    for (let i = 0; i < 28; i++) {
      const cloud = new THREE.Mesh(boxGeo, cloudMat);
      const angle = (i / 28) * Math.PI * 2;
      const radius = 250 + Math.random() * 200;
      cloud.position.set(
        Math.cos(angle) * radius,
        -20 + (Math.random() - 0.5) * 80,
        Math.sin(angle) * radius
      );
      const scale = 0.8 + Math.random() * 1.5;
      cloud.scale.set(scale * 1.8, scale * 0.6, scale);
      this.cloudGroup.add(cloud);
    }
    this.scene.add(this.cloudGroup);
  }

  public setQuality(quality: GraphicsQuality) {
    this.quality = quality;
    if (quality === 'low') {
      this.renderer.shadowMap.enabled = false;
      this.renderer.setPixelRatio(1.0);
      this.sunLight.castShadow = false;
    } else if (quality === 'medium') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.BasicShadowMap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.width = 1024;
      this.sunLight.shadow.mapSize.height = 1024;
    } else {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.0));
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.width = 2048;
      this.sunLight.shadow.mapSize.height = 2048;
    }
  }

  public updateSunPosition(targetPosition: THREE.Vector3) {
    // Keep sun shadow frustum centered near the marbles
    this.sunLight.position.set(
      targetPosition.x + 60,
      targetPosition.y + 110,
      targetPosition.z + 80
    );
    this.sunLight.target.position.copy(targetPosition);
    this.sunLight.target.updateMatrixWorld();
  }

  public render(delta: number) {
    // Gently rotate distant cloud group
    this.cloudGroup.rotation.y += delta * 0.015;
    this.renderer.render(this.scene, this.camera);
  }

  public onWindowResize() {
    const { width, height } = this.getViewportSize();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }
}
