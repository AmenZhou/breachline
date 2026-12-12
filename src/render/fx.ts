// Shot visuals (BL-113): muzzle flashes for every shooter, tracers, impact particles by surface, brass casings and the layered explosion. Presentation only,
// from the events (H2): it reads state and events and writes none; its randomness is `hash` of the tick and the actor (H2), never the sim's. No THREE.Light, no
// post pass; every program is in the scene at the precompile. `FX.enabled` false is today's look (CSS flash, per-hole meshes, one growing sphere): the module is
// then empty. The bullet holes are in decals.ts (one InstancedMesh), the sphere in effects.ts.
import * as THREE from 'three'
import type { Vec3 } from '../map/map'
import type { RayBox } from '../sim/raycast'
import type { Actor, SimEvent, SimState } from '../sim/state'
import { BODY, FEEDBACK } from '../sim/tuning'
import { cellUv, FX_ATLAS, sharedFxAtlas } from './gentex'
import { gunClassOf } from './guns'
import { FX } from './fxflag'
import { hash } from './look'

export { FX }

export type ParticleKind = 'dust' | 'chip' | 'spark' | 'splinter' | 'cloth' | 'smoke' | 'ember'
export interface Particle {
  kind: ParticleKind
  pos: Vec3
  vel: Vec3
  age: number
  life: number
  size: number
}

/** Where the zone's middle is above the feet (BL-113 tracers and the cloth-dust puff): the middle of each band of `zoneAtHeight`. */
export function zoneMiddle(stance: Actor['stance'], zone: 'head' | 'body' | 'limb' | undefined): number {
  const h = stance === 'crouch' || stance === 'slide' ? BODY.crouchHeight : BODY.standHeight
  if (zone === undefined) return h / 2 // an explosion hit: the box centre, 0.9 standing and 0.6 crouched
  const limb = h === BODY.standHeight ? BODY.limbZoneStand : h / 2
  if (zone === 'head') return h - BODY.headZone / 2
  if (zone === 'limb') return limb / 2
  return (limb + (h - BODY.headZone)) / 2
}

const aimDir = (a: Actor): Vec3 => [-Math.sin(a.aimYaw) * Math.cos(a.aimPitch), Math.sin(a.aimPitch), -Math.cos(a.aimYaw) * Math.cos(a.aimPitch)]
const rr = (k: number, [lo, hi]: [number, number]): number => lo + (hi - lo) * hash(k)

/** What the module needs from the drawing: the muzzle of an actor's gun, the map's boxes (for the material of a hit). */
export interface FxDeps {
  muzzle(id: number, out: THREE.Vector3): THREE.Vector3 | null
  boxes?: RayBox[]
}

export interface Fx {
  group: THREE.Group
  /** Called each frame after the events are drained: new effects from the events, then everything ages by `dtSec`. */
  update(state: SimState, events: SimEvent[], dtSec: number): void
  /** The effects atlas, uploaded with the other generated textures before the precompile. */
  uploads: THREE.Texture[]
  /** Read-outs of the live effects, for the tests. */
  stats(): { flashes: { pos: Vec3; age: number; life: number }[]; tracers: { a: Vec3; b: Vec3; age: number }[]; particles: Particle[]; blasts: number; casings: { pos: Vec3; age: number }[] }
  /** The player's muzzle flash anchor: add it to the first-person gun group, at the muzzle. */
  playerFlash: THREE.Mesh
  /** Sets the viewport height in pixels (the point size of the particles scales with it). */
  resize(heightPx: number): void
}

const BILLBOARD_VS = /* glsl */ `
attribute vec4 aColor; attribute vec4 aMisc; attribute vec4 aCell;
varying vec2 vUv; varying vec4 vCol; varying float vAdd;
void main() {
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float cr = cos(aMisc.y); float sr = sin(aMisc.y);
  vec2 p = position.xy * aMisc.x;
  c.xy += vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);
  gl_Position = projectionMatrix * c;
  vUv = aCell.xy + (position.xy + 0.5) * aCell.zw;
  vCol = aColor; vCol.a *= smoothstep(0.4, 3.0, -c.z); // faded near the camera (a big sprite can fill the screen)
  vAdd = aMisc.z;
}`
const BILLBOARD_FS = /* glsl */ `
uniform sampler2D tAtlas; varying vec2 vUv; varying vec4 vCol; varying float vAdd;
void main() { float a = texture2D(tAtlas, vUv).a * vCol.a; gl_FragColor = vec4(vCol.rgb * a, a * (1.0 - vAdd)); }` // premultiplied: alpha 0 adds, alpha > 0 blends

const premultiplied = (m: THREE.ShaderMaterial): THREE.ShaderMaterial => {
  m.transparent = true
  m.depthWrite = false
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.OneMinusSrcAlphaFactor
  m.blendEquation = THREE.AddEquation
  return m
}

interface Sprites {
  mesh: THREE.InstancedMesh
  begin(): void
  add(p: Vec3, size: number, rot: number, rgb: [number, number, number], alpha: number, additive: boolean, cell: [number, number, number, number]): void
  end(): void
  count(): number
}

/** One instanced mesh of camera-facing quads that draws a cell of the effects atlas, each with a colour, an alpha and an add / blend flag. */
function createSprites(atlas: THREE.Texture, capacity: number, name: string): Sprites {
  const geometry = new THREE.PlaneGeometry(1, 1)
  const attr = (n: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(capacity * n), n)
  const [aColor, aMisc, aCell] = [attr(4), attr(4), attr(4)]
  geometry.setAttribute('aColor', aColor)
  geometry.setAttribute('aMisc', aMisc)
  geometry.setAttribute('aCell', aCell)
  const material = premultiplied(new THREE.ShaderMaterial({ uniforms: { tAtlas: { value: atlas } }, vertexShader: BILLBOARD_VS, fragmentShader: BILLBOARD_FS }))
  const mesh = new THREE.InstancedMesh(geometry, material, capacity)
  mesh.name = name
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.renderOrder = 60
  const m = new THREE.Matrix4()
  let n = 0
  return {
    mesh,
    begin: () => void (n = 0),
    add(p, size, rot, rgb, alpha, additive, cell) {
      if (n >= capacity) return
      mesh.setMatrixAt(n, m.makeTranslation(p[0], p[1], p[2]))
      aColor.setXYZW(n, rgb[0], rgb[1], rgb[2], alpha)
      aMisc.setXYZW(n, size, rot, additive ? 1 : 0, 0)
      aCell.setXYZW(n, cell[0], cell[1], cell[2], cell[3])
      n++
    },
    end() {
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = aColor.needsUpdate = aMisc.needsUpdate = aCell.needsUpdate = true
    },
    count: () => n,
  }
}

const TRACER_VS = /* glsl */ `
attribute vec3 aA; attribute vec3 aB; attribute vec2 aSeg; // start, end, and the visible part [tail, head] along it (0..1)
varying vec2 vUv;
void main() {
  vec3 a = mix(aA, aB, aSeg.x); vec3 b = mix(aA, aB, aSeg.y);
  vec3 mid = (a + b) * 0.5;
  vec3 dir = normalize(b - a + vec3(1e-6));
  vec3 toCam = normalize(cameraPosition - mid);
  vec3 side = normalize(cross(dir, toCam));
  vec3 p = mix(a, b, position.x + 0.5) + side * position.y * 0.06;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`
const TRACER_FS = /* glsl */ `
varying vec2 vUv;
void main() { float e = 1.0 - abs(vUv.y - 0.5) * 2.0; float a = e * (0.35 + 0.65 * vUv.x); gl_FragColor = vec4(vec3(1.0, 0.85, 0.5) * a, 0.0); }`

const POINT_VS = /* glsl */ `
attribute vec4 aColor; attribute vec2 aMisc; uniform float uPx; varying vec4 vCol; varying float vAdd;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aMisc.x * uPx / max(-mv.z, 0.2), 1.0, 160.0);
  vCol = aColor; vAdd = aMisc.y;
}`
const POINT_FS = /* glsl */ `
varying vec4 vCol; varying float vAdd;
void main() { vec2 d = gl_PointCoord - 0.5; float a = vCol.a * smoothstep(0.5, 0.2, length(d)); gl_FragColor = vec4(vCol.rgb * a, a * (1.0 - vAdd)); }`

export const PALETTE: Record<ParticleKind, [number, number, number]> = {
  dust: [0.62, 0.6, 0.56],
  chip: [0.5, 0.49, 0.46],
  spark: [1.0, 0.75, 0.3],
  splinter: [0.72, 0.55, 0.34],
  cloth: [0.7, 0.62, 0.48], // a small tan puff: no blood, no red (BL-40)
  smoke: [0.32, 0.32, 0.33],
  ember: [1.0, 0.5, 0.15],
}
const GRAVITY: Record<ParticleKind, number> = { dust: 0, chip: 14, spark: 12, splinter: 10, cloth: 0, smoke: -0.4, ember: 8 }

const materialOf = (boxes: RayBox[] | undefined, pos: Vec3): string => {
  for (const b of boxes ?? []) {
    const near = (i: number): boolean => pos[i]! >= b.min[i]! - 0.05 && pos[i]! <= b.max[i]! + 0.05
    if (near(0) && near(1) && near(2)) return b.material ?? 'concrete'
  }
  return 'ground'
}

export function createFx(deps: FxDeps): Fx {
  const group = new THREE.Group()
  group.name = 'fx'
  const noop: Fx = {
    group,
    update() {},
    uploads: [],
    stats: () => ({ flashes: [], tracers: [], particles: [], blasts: 0, casings: [] }),
    playerFlash: new THREE.Mesh(),
    resize() {},
  }
  if (!FX.enabled) return noop

  const atlas = sharedFxAtlas()
  const star = cellUv(FX_ATLAS.star)
  const puff = cellUv(FX_ATLAS.puff)
  const flashes: { pos: Vec3; age: number; life: number; size: number; rot: number }[] = []
  const botFlashes = createSprites(atlas, 16, 'flashes')
  const blasts: { pos: Vec3; age: number; seed: number }[] = []
  const bills = createSprites(atlas, FX.billboards, 'blasts')

  // tracers: 32 quads from the muzzle to the impact, each a streak of 0.3 to 1.5 m in flight for 40 to 80 ms
  const tracers: { a: Vec3; b: Vec3; age: number; life: number; len: number }[] = []
  const tGeo = new THREE.PlaneGeometry(1, 1)
  const [tA, tB, tS] = [3, 3, 2].map((n) => new THREE.InstancedBufferAttribute(new Float32Array(FX.tracer.max * n), n))
  tGeo.setAttribute('aA', tA!)
  tGeo.setAttribute('aB', tB!)
  tGeo.setAttribute('aSeg', tS!)
  const tracerMat = premultiplied(new THREE.ShaderMaterial({ vertexShader: TRACER_VS, fragmentShader: TRACER_FS }))
  const tracerMesh = new THREE.InstancedMesh(tGeo, tracerMat, FX.tracer.max)
  tracerMesh.name = 'tracers'
  tracerMesh.frustumCulled = false
  tracerMesh.count = 0
  tracerMesh.renderOrder = 61

  // particles: one THREE.Points pool of 256, CPU update
  const pool: Particle[] = []
  let ring = 0
  const pGeo = new THREE.BufferGeometry()
  const pPos = new THREE.BufferAttribute(new Float32Array(FX.particles * 3), 3)
  const pCol = new THREE.BufferAttribute(new Float32Array(FX.particles * 4), 4)
  const pMisc = new THREE.BufferAttribute(new Float32Array(FX.particles * 2), 2)
  pGeo.setAttribute('position', pPos)
  pGeo.setAttribute('aColor', pCol)
  pGeo.setAttribute('aMisc', pMisc)
  pGeo.setDrawRange(0, 0)
  const pointMat = premultiplied(new THREE.ShaderMaterial({ uniforms: { uPx: { value: 400 } }, vertexShader: POINT_VS, fragmentShader: POINT_FS }))
  const points = new THREE.Points(pGeo, pointMat)
  points.name = 'particles'
  points.frustumCulled = false
  points.renderOrder = 62

  // casings: 16 small brass boxes, a hand-written ballistic update, one bounce, at rest about 3 s
  const casings: { pos: Vec3; vel: Vec3; age: number; floor: number; bounced: boolean; rot: number }[] = []
  const cMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.012, 0.04), new THREE.MeshBasicMaterial({ color: 0xc8a24a }), FX.casings.max)
  cMesh.name = 'casings'
  cMesh.frustumCulled = false
  cMesh.count = 0

  // the player's flash: two crossed additive quads at the muzzle, on the first-person gun
  const flashMat = premultiplied(new THREE.ShaderMaterial({ uniforms: { tAtlas: { value: atlas } }, vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform sampler2D tAtlas; varying vec2 vUv; void main() { float a = texture2D(tAtlas, vUv * 0.5 + vec2(0.0, 0.5)).a; gl_FragColor = vec4(vec3(1.0, 0.82, 0.45) * a, 0.0); }' }))
  flashMat.depthTest = false
  const playerFlash = new THREE.Mesh(new THREE.BufferGeometry(), flashMat)
  {
    const a = new THREE.PlaneGeometry(0.34, 0.34)
    const b = new THREE.PlaneGeometry(0.34, 0.34)
    b.rotateY(Math.PI / 2)
    const merged = new THREE.BufferGeometry()
    const pos = [...(a.getAttribute('position').array as Float32Array), ...(b.getAttribute('position').array as Float32Array)]
    const uv = [...(a.getAttribute('uv').array as Float32Array), ...(b.getAttribute('uv').array as Float32Array)]
    const idx = [...Array.from(a.index!.array), ...Array.from(b.index!.array).map((i) => i + 4)]
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    merged.setIndex(idx)
    playerFlash.geometry = merged
  }
  playerFlash.name = 'playerFlash'
  playerFlash.visible = false
  playerFlash.frustumCulled = false
  playerFlash.renderOrder = 63
  let playerFlashLeft = 0

  group.add(botFlashes.mesh, bills.mesh, tracerMesh, points, cMesh)

  const spawn = (kind: ParticleKind, pos: Vec3, vel: Vec3, life: number, size: number): void => {
    const p: Particle = { kind, pos: [...pos], vel, age: 0, life, size }
    if (pool.length < FX.particles) pool.push(p)
    else pool[ring++ % FX.particles] = p // a slot is overwritten in turn (not always the oldest once the pool has been spliced): never more than 256
  }
  const burst = (kind: ParticleKind, pos: Vec3, n: number, speed: number, up: number, life: number, size: number, seed: number): void => {
    for (let i = 0; i < n; i++) {
      const th = hash(seed + i * 3.1) * Math.PI * 2
      const sp = speed * (0.4 + 0.6 * hash(seed + i * 7.7))
      spawn(kind, pos, [Math.cos(th) * sp, up * (0.3 + hash(seed + i * 5.3)), Math.sin(th) * sp], life * (0.6 + 0.4 * hash(seed + i * 2.9)), size)
    }
  }
  const impact = (material: string, pos: Vec3, normal: Vec3 | undefined, seed: number): void => {
    const p: Vec3 = normal ? [pos[0] + normal[0] * 0.03, pos[1] + normal[1] * 0.03, pos[2] + normal[2] * 0.03] : pos
    if (material === 'metal' || material === 'container') {
      burst('spark', p, 4 + Math.floor(hash(seed) * 3), 3.5, 2.5, 0.35, 0.05, seed)
      spawn('ember', p, [0, 0, 0], 0.08, 0.35) // a short flash
    } else if (material === 'wood') burst('splinter', p, 5, 3, 2, 0.5, 0.045, seed)
    else if (material === 'concrete') {
      spawn('dust', p, [0, 0.4, 0], 0.7, 0.55)
      burst('chip', p, 3 + Math.floor(hash(seed) * 3), 3, 2, 0.6, 0.04, seed)
    } else spawn('dust', p, [0, 0.5, 0], 1.0, 0.9) // the ground: a dust cloud
  }

  const actorById = (s: SimState, id: number | undefined): Actor | undefined => (id === undefined ? undefined : s.player.id === id ? s.player : s.bots.find((b) => b.id === id))
  const tmp = new THREE.Vector3()
  const shotCount = new Map<number, number>()
  const trailAcc = new Map<number, number>() // seconds of trail owed per missile id
  const cm = new THREE.Matrix4()

  const addTracer = (a: Vec3, b: Vec3, seed: number): void => {
    if (tracers.length >= FX.tracer.max) tracers.shift()
    tracers.push({ a, b, age: 0, life: rr(seed, FX.tracer.sec), len: rr(seed + 1, FX.tracer.length) })
  }

  return {
    group,
    uploads: [atlas],
    playerFlash,
    resize: (h) => void (pointMat.uniforms.uPx!.value = 0.5 * h),
    stats: () => ({ flashes: flashes.map((f) => ({ pos: f.pos, age: f.age, life: f.life })), tracers: tracers.map((t) => ({ a: t.a, b: t.b, age: t.age })), particles: pool.slice(), blasts: blasts.length, casings: casings.map((c) => ({ pos: c.pos, age: c.age })) }),
    update(state, events, dt) {
      const me = state.player
      // the player's flash decays from the update AFTER the shot: the frame of the shot always draws it, whatever dt is
      playerFlashLeft = Math.max(0, playerFlashLeft - dt)
      playerFlash.visible = playerFlashLeft > 0
      const byActorTick = new Map<string, SimEvent[]>()
      for (const ev of events) {
        if (ev.type !== 'hit' || ev.actorId === undefined) continue
        const key = `${ev.tick}:${ev.actorId}`
        byActorTick.set(key, [...(byActorTick.get(key) ?? []), ev])
      }
      for (const ev of events) {
        const seed = ev.tick * 977 + (ev.actorId ?? 0) * 31
        if (ev.type === 'shot' && ev.actorId !== undefined) {
          const shooter = actorById(state, ev.actorId)
          if (!shooter) continue
          const cls = gunClassOf(ev.weapon ?? null)
          const mine = shooter.id === me.id
          if (!ev.suppressed) {
            if (mine) {
              playerFlashLeft = FEEDBACK.muzzleFlash
              playerFlash.visible = true
              playerFlash.rotation.z = hash(seed) * Math.PI
              playerFlash.userData.size = rr(seed + 2, [0.8, 1.2]) // the scale is set by `fitPlayerFlash` each frame (it follows the ADS zoom)
              playerFlash.scale.setScalar(playerFlash.userData.size)
            } else if (deps.muzzle(shooter.id, tmp)) {
              const f = { pos: tmp.toArray() as Vec3, age: 0, life: rr(seed, FX.flash.sec), size: rr(seed + 1, FX.flash.size), rot: hash(seed + 2) * Math.PI * 2 }
              if (flashes.length >= 16) flashes.shift()
              flashes.push(f)
            }
          }
          // the tracer: not for a suppressed shot, none for the launcher, every shot or every third by class
          const every = FX.tracer.every[cls] ?? 1
          const n = (shotCount.get(shooter.id) ?? 0) + 1
          shotCount.set(shooter.id, n)
          if (!ev.suppressed && !FX.tracer.none.includes(cls) && (n - 1) % every === 0) {
            const start: Vec3 | null = mine ? [me.pos[0] - Math.sin(me.aimYaw) * 0.9, me.pos[1] + (me.stance === 'crouch' || me.stance === 'slide' ? BODY.eyeCrouch : BODY.eyeStand) - 0.1, me.pos[2] - Math.cos(me.aimYaw) * 0.9] : deps.muzzle(shooter.id, tmp) ? (tmp.toArray() as Vec3) : null
            if (start) {
              const hits = (byActorTick.get(`${ev.tick}:${ev.actorId}`) ?? []).slice(0, 8)
              if (hits.length === 0) {
                const d = aimDir(shooter)
                addTracer(start, [start[0] + d[0] * FX.tracer.miss, start[1] + d[1] * FX.tracer.miss, start[2] + d[2] * FX.tracer.miss], seed)
              } else hits.forEach((h, i) => addTracer(start, endpoint(state, h) ?? start, seed + i * 11))
            }
          }
          // a casing: the player's, a bot's within 15 m
          const near = Math.hypot(shooter.pos[0] - me.pos[0], shooter.pos[2] - me.pos[2]) <= FX.casings.botRange
          if ((mine || near) && cls !== 'launcher') {
            if (casings.length >= FX.casings.max) casings.shift()
            const side = [Math.cos(shooter.aimYaw), -Math.sin(shooter.aimYaw)]
            casings.push({ pos: [shooter.pos[0] + side[0]! * 0.2, shooter.pos[1] + 1.4, shooter.pos[2] + side[1]! * 0.2], vel: [side[0]! * (1.5 + hash(seed)), 1.5 + hash(seed + 1), side[1]! * (1.5 + hash(seed))], age: 0, floor: shooter.pos[1] + 0.01, bounced: false, rot: hash(seed + 3) * 6 })
          }
        } else if (ev.type === 'hit' && ev.pos) {
          if (ev.targetId === undefined) impact(materialOf(deps.boxes, ev.pos), ev.pos, ev.normal, seed)
          else if (ev.zone) {
            const t = actorById(state, ev.targetId)
            if (t) spawn('cloth', [t.pos[0], t.pos[1] + zoneMiddle(t.stance, ev.zone), t.pos[2]], [0, 0.2, 0], 0.5, 0.45) // a small tan puff, no blood
          }
        } else if (ev.type === 'explosion' && ev.pos) {
          if (blasts.length >= FX.blast.max) blasts.shift()
          blasts.push({ pos: ev.pos, age: 0, seed })
          burst('spark', ev.pos, Math.round(rr(seed, FX.blast.sparks)), 9, 7, 0.9, 0.07, seed)
        }
      }
      // missile smoke trail (B3): FX.blast.trail points per second per missile, whatever the frame rate (a render-local time accumulator per projectile id), each living 1 s
      const live = new Set<number>()
      for (const pr of state.projectiles) {
        if (pr.kind !== 'missile') continue
        live.add(pr.id)
        const acc = trailAcc.get(pr.id) ?? 1 / FX.blast.trail // the first frame of a missile gives its first point
        const n = Math.floor(acc * FX.blast.trail + 1e-9)
        for (let i = 0; i < n; i++) spawn('smoke', pr.pos, [0, 0.1, 0], 1, 0.5)
        trailAcc.set(pr.id, acc - n / FX.blast.trail + dt)
      }
      for (const id of trailAcc.keys()) if (!live.has(id)) trailAcc.delete(id)

      // ---- ageing and drawing ----
      botFlashes.begin()
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i]!
        if (f.age >= f.life) {
          flashes.splice(i, 1)
          continue
        }
        botFlashes.add(f.pos, f.size, f.rot, [1, 0.85, 0.5], 1 - f.age / f.life, true, star)
        f.age += dt
      }
      botFlashes.end()
      bills.begin()
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i]!
        if (b.age >= FX.blast.life) {
          blasts.splice(i, 1)
          continue
        }
        const k = b.age / FX.blast.life
        const [x, y, z] = b.pos
        if (b.age < 0.12) bills.add(b.pos, 5.5 * (0.4 + b.age / 0.12), hash(b.seed) * 6, [1, 0.9, 0.7], 1 - b.age / 0.12, true, star) // white-orange flash
        if (b.age < 0.5) bills.add(b.pos, 3.2 * (0.3 + 0.7 * (b.age / 0.5)), hash(b.seed + 1) * 6, [1, 0.5, 0.15], 0.9 * (1 - b.age / 0.5), true, puff) // fireball
        for (let r = 0; r < 8; r++) {
          const th = (r / 8) * Math.PI * 2 + hash(b.seed + r) * 0.5
          const rad = 0.5 + 3.5 * Math.min(1, b.age / 0.8)
          if (b.age < 1.4) bills.add([x + Math.cos(th) * rad, y - 0.3, z + Math.sin(th) * rad], 1.2 + b.age, th, PALETTE.dust, 0.5 * (1 - b.age / 1.4), false, puff) // the ring of dust
        }
        for (let s = 0; s < 5; s++) bills.add([x + (hash(b.seed + 20 + s) - 0.5) * 0.8, y + 0.6 + b.age * (0.9 + 0.3 * s), z + (hash(b.seed + 30 + s) - 0.5) * 0.8], 1.4 + 1.6 * k + s * 0.2, hash(b.seed + 40 + s) * 6, PALETTE.smoke, 0.55 * (1 - k), false, puff) // the grey column rising
        b.age += dt
      }
      bills.end()
      // tracers
      let nt = 0
      for (let i = tracers.length - 1; i >= 0; i--) {
        if (tracers[i]!.age >= tracers[i]!.life) tracers.splice(i, 1)
      }
      for (const t of tracers) {
        const dist = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]) || 1
        const head = Math.min(1, Math.max(t.age / t.life, t.len / dist)) // a tracer shows a segment in its first frame; it is dropped only after it was drawn
        tA.setXYZ(nt, ...t.a)
        tB.setXYZ(nt, ...t.b)
        tS.setXY(nt, Math.max(0, head - t.len / dist), head)
        tracerMesh.setMatrixAt(nt, cm.identity())
        nt++
        t.age += dt
      }
      tracerMesh.count = nt
      tA.needsUpdate = tB.needsUpdate = tS.needsUpdate = tracerMesh.instanceMatrix.needsUpdate = true
      // particles
      let np = 0
      for (let i = pool.length - 1; i >= 0; i--) if (pool[i]!.age >= pool[i]!.life) pool.splice(i, 1)
      for (const p of pool) {
        p.vel[1] -= GRAVITY[p.kind] * dt
        p.pos[0] += p.vel[0] * dt
        p.pos[1] += p.vel[1] * dt
        p.pos[2] += p.vel[2] * dt
        const k = p.age / p.life
        const c = PALETTE[p.kind]
        pPos.setXYZ(np, ...p.pos)
        pCol.setXYZW(np, c[0], c[1], c[2], p.kind === 'ember' || p.kind === 'spark' ? 1 - k : 0.55 * (1 - k))
        pMisc.setXY(np, p.size * (p.kind === 'dust' || p.kind === 'smoke' || p.kind === 'cloth' ? 1 + k : 1), p.kind === 'spark' || p.kind === 'ember' ? 1 : 0)
        np++
        p.age += dt
      }
      pGeo.setDrawRange(0, np)
      pPos.needsUpdate = pCol.needsUpdate = pMisc.needsUpdate = true
      // casings
      let nc = 0
      for (let i = casings.length - 1; i >= 0; i--) if (casings[i]!.age >= FX.casings.life) casings.splice(i, 1)
      for (const c of casings) {
        const resting = c.age >= FX.casings.rest
        if (!resting) {
          c.vel[1] -= 12 * dt
          c.pos[0] += c.vel[0] * dt
          c.pos[1] += c.vel[1] * dt
          c.pos[2] += c.vel[2] * dt
          if (c.pos[1] <= c.floor) {
            c.pos[1] = c.floor
            if (!c.bounced) {
              c.bounced = true
              c.vel = [c.vel[0] * 0.4, -c.vel[1] * 0.3, c.vel[2] * 0.4]
            } else c.vel = [0, 0, 0]
          }
        }
        cMesh.setMatrixAt(nc++, cm.makeRotationY(c.rot).setPosition(c.pos[0], c.pos[1], c.pos[2]))
        c.age += dt
      }
      cMesh.count = nc
      cMesh.instanceMatrix.needsUpdate = true
    },
  }
}

/** Code review 1 B1: the first-person flash is a camera-space quad, so it is divided by the ADS zoom (the narrower field of view gives it back its hip size, as the gun) and hidden with the gun (the scope, a dead player). */
export function fitPlayerFlash(flash: THREE.Mesh, gunVisible: boolean, zoom: number): void {
  flash.visible &&= gunVisible
  flash.scale.setScalar(((flash.userData.size as number | undefined) ?? 1) / zoom)
}

/** The endpoint of a tracer for a `hit` event (BL-113): a box hit is its `pos`; a soldier hit is the target's feet x and z at the height of the zone's middle. */
export function endpoint(state: SimState, hit: SimEvent): Vec3 | null {
  if (hit.targetId === undefined) return hit.pos ?? null
  const t = hit.targetId === state.player.id ? state.player : state.bots.find((b) => b.id === hit.targetId)
  return t ? [t.pos[0], t.pos[1] + zoneMiddle(t.stance, hit.zone), t.pos[2]] : (hit.pos ?? null)
}
