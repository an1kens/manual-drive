# Manual Drive — Learn Stick Shift

A 3D driving simulator built to teach **manual (stick-shift) driving** with a realistic
engine + clutch + gearbox model. You have to work the **clutch**, **gas**, **brake** and
**gears** correctly or you'll stall — just like a real car.

**▶ Play it: https://an1kens.github.io/manual-drive/**

Drive the lesson route — speedbreakers, a roundabout with traffic, a U-turn and
back to the start — and get graded on your time, stalls and how gently you took
the speedbreakers. Turn the anti-stall assist off (`G`) to go for an **S**.

## Run it locally

```bash
npm install
npm run dev
```

Then open the printed local URL (usually http://localhost:5173).

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Accelerator |
| `S` / `↓` | Brake |
| `A` `D` / `←` `→` | Steer |
| `Shift` | Clutch — hold to disengage, release to ease it out gently |
| `[` / `]` | Feather the clutch out / in (holds at the bite point) |
| `Space` | Handbrake |
| `E` / `Q` | Shift up / down |
| `1`–`6` | Select gear directly |
| `R` | Reverse |
| `0` | Neutral |
| `Z` / `X` | Left / right indicator |
| `L` | Headlights |
| `H` | Horn |
| `V` | Change camera (chase / cockpit / top) |
| `Enter` | Start engine (after a stall) |
| `P` | Reset to start |

## How to pull away without stalling

1. Hold the **Clutch** (`Shift`).
2. Shift into **1st** (`1` or `E`).
3. Give a little **throttle** (`W`) up to ~1500 rpm.
4. **Slowly** release the clutch until you feel the bite point and the car moves.

Release the clutch too fast at low revs and the engine stalls (press `Enter` to restart).

### Doing it "slowly" on a keyboard

A key is on/off, so the clutch is analog under the hood. Three ways to feather it:

1. **Let go of `Shift`** — the clutch eases out gently by itself; tap `Shift` again to pause.
2. **Hold `[`** — lets the clutch out bit by bit and **holds wherever you stop**, so you can sit right on the bite point (`]` presses it back in).
3. **Drag the `CLU` bar** on the dashboard up/down with your mouse for exact control.

## The lesson route

- **Speedbreakers** — slow down before the humps, feel the suspension.
- **Roundabout** — give way to circulating traffic, pick your exit.
- **U-turn** — tight low-speed clutch control.
- **Return road** — watch for oncoming traffic.

## What's realistic here

- **Engine model** with a torque curve, idle governor, redline limiter and engine braking.
- **Clutch** that slips through a real bite point and transmits partial torque.
- **Gearbox** with 6 forward ratios + reverse and a final drive; wrong gear = lugging or over-rev.
- **Stalling** when you dump the clutch at low rpm.
- **Vehicle dynamics** via a raycast vehicle: suspension, weight transfer over speedbreakers,
  tyre grip and collisions with traffic and curbs.

## Tech

- [Three.js](https://threejs.org/) for rendering
- [cannon-es](https://github.com/pmndrs/cannon-es) for physics
- [Vite](https://vitejs.dev/) for dev/build
