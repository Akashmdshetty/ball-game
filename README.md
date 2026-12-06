# 🌀 MARBLE MAYHEM - 3D RANDOM MARBLE RACE SIMULATOR

A complete, high-performance, visually polished 3D procedural marble racing game built with **Three.js**, **Rapier Physics 3D**, and **TypeScript**.

---

## 🚀 QUICK START: RUNNING LOCALLY

To launch the game locally in your browser:

```bash
# 1. Install dependencies (if not already installed)
npm install

# 2. Launch the local development server
npm run dev
```

Then open your browser at `http://localhost:3000` (or the port displayed in the terminal).

To preview the optimized production build:
```bash
npm run build
npm run preview
```

---

## 🎮 GAMEPLAY & CONTROLS

### Core Race Controls
| Key / Button | Action |
| :--- | :--- |
| **H** | **Toggle UI Visibility** (Clean fullscreen view for OBS video recording) |
| **SPACE** | **Pause / Resume** Simulation |
| **R** | **Replay Race** with the exact same track & marbles |
| **1** | **Cinematic Camera** (Dynamic broadcast sweeping angles) |
| **2** | **Leader Camera** (Tracks 1st place marble with velocity lookahead) |
| **3** | **Action Camera** (Close-up dynamic chase angle on dense clusters) |
| **4** | **Free Camera** (Left-click drag to rotate, mouse wheel to zoom) |
| **Speed Buttons** | **0.5x, 1x, 2x, 4x** Simulation Speed Multipliers |
| **🎲 New Track** | Procedurally generates a new track layout with fresh seed |

---

## ⚙️ FEATURES & ARCHITECTURE

### 1. Realistic Physics Simulation (Rapier 3D)
- **Continuous Collision Detection (CCD)** prevents high-speed marbles from tunneling through surfaces.
- **True Ball-to-Ball Collisions**: Marbles bump, crowd, push, draft, and rebound off one another.
- **Surface Properties**: Realistic restitution, rolling friction, and angular resistance.
- **Starting Gate Barrier**: Mechanical starting gate lowers into the track on "GO!".

### 2. Procedural Track Generator
Every race generates a physically traversable course by snapping modular track pieces seamlessly:
- **Starting Platform** with grid formation for 2 to 300 participants.
- **Straight Downhill Ramps** with side curbs and speed bumps.
- **Steep Ramps** for intense acceleration.
- **Curved Left & Right Turns** with banked outer guard rails.
- **High-Velocity Banked Turns**.
- **Spiral Ramp Helix** descending corkscrews.
- **Jump Ramps** with landing catch basins and turbo launch pads.
- **Narrow Bridges** for thrilling balance challenges.
- **Zigzag Chicanes**.
- **Split Paths** dividing marbles across alternative branches before reuniting.
- **Funnel / Centrifugal Bowls** that swirl marbles into a center drain drop.
- **Bumper Arenas** populated with pinball-style bounce cylinders.
- **Rotating Obstacles** with spinning sweep arms.
- **Falling / Tilting Seesaw Platforms**.
- **Final Acceleration Ramps** lined with neon turbo strips.
- **Checkered Finish Arch** with sensor detection, confetti cannons, and runout cushion zone.

### 3. Participants & Custom Naming System
- **Name Your Marbles Before Starting**: When clicking "START RACE" or "🏷️ Name Marbles", a customization modal appears allowing you to type custom names for every marble participant.
- **Themed Presets**: Quick-fill buttons for:
  - ⚡ **Heroes & Elements** (Flash, Blaze, Vortex, Titan, Shadow, Thunder, Frost, Nova...)
  - 🌍 **Countries** (USA, UK, Canada, Japan, Germany, France, Brazil, India...)
  - 🦁 **Animals** (Tiger, Falcon, Panther, Cheetah, Wolf, Eagle, Shark, Bear...)
  - 🍬 **Sweets** (Marshmallow, Gummy Bear, Caramel, Lollipop, Skittles...)
  - 🔄 **Reset to Default** (`Marble #1`, `Marble #2`, ...)
- Configurable from **2 up to 300 participants** (default: 100). Quick selection chips: **25, 50, 100, 150, 200, 300**.
- **InstancedMesh GPU Rendering**: Maintains 60+ FPS even with hundreds of active rigid bodies.
- Each marble features a **unique golden-ratio hue** and high-gloss metallic sheen.
- Floating billboard badges display participant numbers and names.
- Enclosed starting grid with a rear back-wall prevents balls from falling backwards into the void.

### 4. Finish Detection & Leaderboard Presentation
- **Finish Line Sensor**: Detects when participants cross under the checkered finish arch.
- **Winner Alert Banner**: Displays the winner prominently in the HUD as soon as 1st place finishes, with a "🏆 View Full Leaderboard" shortcut button.
- **Auto-Finish Grace Period**: A 15-second countdown finishes the remaining pack automatically without making the user wait indefinitely.
- **Post-Race Podium & Full Rankings**: 1st (Gold 👑), 2nd (Silver 🥈), and 3rd (Bronze 🥉) podium with marble avatars, finish times, and a full scrollable rankings table showing rank, custom marble name, status, finish time, and top speed!

### 4. Game Modes
1. **Classic Race**: Pure gravity race to the finish line.
2. **Elimination**: Marbles that fall off or get stuck are eliminated.
3. **Last Marble Standing**: High-stakes survival course; last surviving marble wins.
4. **Speed Race**: Shorter course featuring turbo boosts, big jumps, and fast ramps.
5. **Chaos Mode**: Hyper-bouncy marbles (0.75 restitution) with intense obstacle layouts.

### 5. Multi-Mode Camera System
- **Cinematic Mode**: Rotates between 4 distinct broadcast camera angles every few seconds.
- **Leader Mode**: Smoothly follows 1st place with predictive lookahead and velocity-based distance.
- **Action Mode**: Finds dense marble clusters or jump scenes for close-up chase footage.
- **Free Camera**: Orbit controls with smooth spherical damping.

### 6. Procedural Web Audio API Sound
- Procedural countdown beeps (low tones for 3, 2, 1, high pitch for GO!).
- Gate opening clank.
- Springy pinball bumper bounces.
- Futuristic boost pad chimes.
- Finish fanfare and celebration chords.
- Built-in mute button.
- Zero external audio files required.

### 7. Seed System & Video Recording
- Every track is deterministic and tied to a **Random Seed** (e.g. `MM-839201`).
- Copy, save, or paste seeds to recreate exact tracks.
- Press **H** to hide the UI for YouTube, TikTok, or Twitch live streams.

---

## 🧪 VERIFIED & TESTED
- Automated test suite verified Rapier 3D physics stepping, gravity acceleration, and procedural track generation.
- Stress-tested with 300 simultaneous rigid bodies.
- Zero TypeScript compiler errors.
