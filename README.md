<p align="center">
  <img src="https://img.shields.io/badge/WebGL-Fluid%20Simulation-00ffff?style=for-the-badge&logo=webgl&logoColor=white" alt="WebGL Fluid Simulation">
  <img src="https://img.shields.io/badge/Zero-Dependencies-ff00ff?style=for-the-badge" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/60-FPS-00ff88?style=for-the-badge" alt="60 FPS">
</p>

<h1 align="center">Fluid Simulation</h1>
<p align="center"><em>by dredondo</em></p>

<p align="center">
  <strong>A real-time GPU-accelerated fluid dynamics simulator running entirely in the browser.</strong>
</p>

<p align="center">
  Navier-Stokes equations solved on the GPU via WebGL shaders.<br>
  No frameworks. No build tools. No dependencies. Just math and pixels.
</p>

---

## Features

- **Real-time Navier-Stokes** — Full velocity, pressure, and advection pipeline running at 60fps
- **Vorticity confinement** — Preserves small-scale turbulent structures for realistic swirling
- **Bloom post-processing** — Multi-pass bloom shader for vibrant, glowing visuals
- **Interactive** — Click and drag to inject dye and force into the fluid
- **Ambient mode** — Automatic random splats create a living, breathing canvas
- **Customizable** — Adjust color, radius, viscosity, and diffusion in real-time
- **Screenshot export** — Save your creations as PNG with one click
- **Zero dependencies** — Pure HTML/CSS/JS + WebGL, under 20KB total

## How It Works

The simulation solves the **incompressible Navier-Stokes equations** on a 2D grid:

```
∂u/∂t + (u · ∇)u = -∇p + ν∇²u + f
∇ · u = 0
```

Each frame runs this pipeline entirely on the GPU:

1. **Advection** — Move velocity and dye fields along the flow
2. **Diffusion** — Apply viscous forces (implicit Jacobi iteration)
3. **Force application** — Inject external forces from user interaction
4. **Pressure projection** — Enforce incompressibility via pressure solve
5. **Vorticity confinement** — Amplify rotational structures
6. **Bloom** — Multi-pass Gaussian blur for the glow effect

## Quick Start

```bash
# Clone the repo
git clone https://github.com/dredondo/fluid-sim.git
cd fluid-sim

# Open in browser — no build step needed
open index.html
# or on Windows:
start index.html
# or use any local server:
npx serve .
```

## Controls

| Action | Effect |
|--------|--------|
| **Click + Drag** | Inject dye and force |
| **Color picker** | Change dye color |
| **Radius slider** | Adjust splat size |
| **Viscosity slider** | Control flow resistance |
| **Diffusion slider** | Control dye spread rate |
| **H key** | Toggle UI visibility |
| **Screenshot** | Export current frame as PNG |

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Rendering | WebGL 1.0 |
| Shading | GLSL ES 1.0 |
| Physics | Navier-Stokes (Jacobi pressure solver) |
| Post-processing | Multi-pass bloom |
| UI | Vanilla CSS with backdrop-filter |

## Browser Support

Works in all modern browsers with WebGL support. Best experienced on desktop with a GPU. Mobile touch is supported.

## Author

**dredondo**

## License

MIT
