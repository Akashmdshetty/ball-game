import * as THREE from 'three';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { SceneManager } from './renderer/SceneManager';
import { MarbleManager } from './participants/MarbleManager';
import { CameraSystem } from './camera/CameraSystem';
import { SoundManager } from './audio/SoundManager';
import { RaceController } from './game/RaceController';
import { UIManager } from './ui/UIManager';

async function bootstrap() {
  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;

  // 1. Initialize Scene & Three.js Renderer
  const sceneManager = new SceneManager(canvas);

  // 2. Initialize Rapier 3D Physics
  const physics = new PhysicsWorld();
  await physics.init();

  // 3. Initialize Audio Synthesizer
  const soundManager = new SoundManager();

  // 4. Initialize Marble Participant Manager
  const marbleManager = new MarbleManager(physics, sceneManager.scene, soundManager);

  // 5. Initialize Multi-Mode Camera System
  const cameraSystem = new CameraSystem(sceneManager.camera, canvas);

  // 6. Initialize Central Race Controller
  const raceController = new RaceController(
    physics,
    sceneManager,
    marbleManager,
    cameraSystem,
    soundManager
  );

  // 7. Initialize Game UI Manager
  const uiManager = new UIManager(
    raceController,
    cameraSystem,
    sceneManager,
    soundManager
  );

  // 8. Generate initial track preview behind the main menu
  raceController.prepareRace();

  // 9. Main Game Loop
  let lastTime = performance.now();

  function animate() {
    requestAnimationFrame(animate);

    const now = performance.now();
    // Clamp delta to avoid physics instability on tab switch
    const delta = Math.min((now - lastTime) * 0.001, 0.05);
    lastTime = now;

    // Update race logic, physics, obstacles, camera
    raceController.update(delta);

    // Update UI timer and high-speed visual effects
    if (raceController.state === 'racing') {
      uiManager.updateTimerDisplay();
      uiManager.updateFrame(delta);
    }

    // Render 3D scene
    sceneManager.render(delta);
  }

  requestAnimationFrame(animate);
}

// Start application when DOM is ready
window.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch(err => {
    console.error('Failed to initialize Marble Mayhem:', err);
  });
});
