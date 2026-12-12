import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { saltworks } from '../map/saltworks'
import { createState, equip, type SimEvent } from '../sim/state'
import { FEEDBACK, GUNS, TICK_RATE } from '../sim/tuning'
import { createActor } from '../sim/state'
import { arena } from '../testing/helpers'
import { createActorViews } from './actors'
import { applyCamera, cameraPose, fovOf, makeFeel, onKickEvents } from './camera'
import { MOTION, stride } from './motion'
import { createViewGun, restPos, restScale } from './viewgun'
import { DEFAULT_SETTINGS, verticalFov } from '../settings'

afterEach(() => void (MOTION.enabled = true))

describe('MOTION.enabled false is today (BL-114 to BL-116, H6)', () => {
  it("with MOTION.enabled false the first-person group is at BL-100's rest pose while aiming, sprinting, after a shot and in a reload; the camera pose is today's (yaw and pitch the sim's aim plus the 0.6 degree kick, eye 1.65 m standing and 1.05 m crouched, roll 0, FOV by the gun zoom only); the figure's swing phase advances by speed / 1.5 and no blob shadow, aim pose or bounce exists", () => {
    MOTION.enabled = false
    // the gun: the rest pose in every state the motion layer would move it
    for (const id of ['kestrel', 'p10', 'longwatch', 'petrel']) {
      const state = createState(arena(), { mode: 'tdm', difficulty: 'regular', seed: 1 })
      equip(state.player, id, 'p10')
      const view = createViewGun(null, null, { boxes: [{ min: [-5, -5, -0.6], max: [5, 5, -0.5] }], settings: { reducedShake: false } })
      const shot: SimEvent = { type: 'shot', tick: 1, actorId: 1, weapon: id, suppressed: false }
      const states: ((s: typeof state) => void)[] = [
        (s) => ((s.player.ads = true), (s.player.adsT = 1)),
        (s) => ((s.player.ads = false), (s.player.adsT = 0), (s.player.sprinting = true)),
        (s) => ((s.player.sprinting = false), (s.player.reloading = true), (s.player.reloadTicks = (GUNS[id]!.reload * TICK_RATE) / 2)),
        (s) => ((s.player.reloading = false), (s.player.switchLock = 12)),
      ]
      for (const set of states) {
        set(state)
        for (let i = 0; i < 20; i++) view.update(state, 1 / 60, i === 0 ? [shot] : [])
        expect(view.object.position.toArray(), id).toEqual(restPos(gunClassOfId(id)))
        expect(view.object.scale.x, id).toBe(restScale(gunClassOfId(id)))
        expect(view.object.rotation.x).toBe(0.04)
        expect(view.object.rotation.y).toBe(0.08)
        expect(view.object.rotation.z).toBe(0)
      }
    }
    // the camera
    expect(makeFeel({ reducedShake: false })).toBeNull()
    const player = { pos: [3, 2, 4] as [number, number, number], stance: 'stand' as const, aimYaw: 0.3, aimPitch: 0.2 }
    const kick = { pitch: 0 }
    onKickEvents(kick, [{ type: 'shot', tick: 1, actorId: 1 }], 1, false)
    expect(kick.pitch).toBeCloseTo((FEEDBACK.kickPitchDeg * Math.PI) / 180, 12) // the 0.6 degree kick
    const pose = cameraPose(player, kick.pitch)
    expect(pose.yaw).toBe(0.3)
    expect(pose.pitch).toBeCloseTo(0.2 + (0.6 * Math.PI) / 180, 12)
    expect(pose.roll).toBe(0)
    expect(pose.position).toEqual([3, 2 + 1.65, 4]) // the number of the spec, not the constant of the code
    expect(cameraPose({ ...player, stance: 'crouch' }).position[1]).toBe(2 + 1.05)
    const cam = new THREE.PerspectiveCamera()
    applyCamera(cam, pose)
    expect(cam.rotation.z).toBe(0)
    // the renderer's FOV path (code review 1 F7): with no feel it is the setting divided by the gun zoom, nothing else, whatever the player does
    expect(fovOf(DEFAULT_SETTINGS.fov, 16 / 9, 3, makeFeel({ reducedShake: false }))).toBe(verticalFov(DEFAULT_SETTINGS.fov, 16 / 9, 3))
    MOTION.enabled = true // the positive control: a feel that is sprinting widens it
    const sprinting = makeFeel({ reducedShake: false })!
    sprinting.fovRiseDeg = 4
    expect(fovOf(DEFAULT_SETTINGS.fov, 16 / 9, 1, sprinting)).toBeGreaterThan(verticalFov(DEFAULT_SETTINGS.fov, 16 / 9, 1))
    MOTION.enabled = false
    // the figures
    expect(stride(6.5)).toBe(1.5)
    const state = createState(saltworks, { mode: 'tdm', difficulty: 'regular', seed: 1 })
    const bot = createActor(2, 'B', [10, 0, 10], 0)
    equip(bot, 'kestrel', 'p10')
    state.bots.push(bot)
    const views = createActorViews()
    expect(views.group.getObjectByName('blobs')).toBeUndefined() // no blob shadow
    expect(views.uploads).toEqual([])
    bot.vel = [4, 0, 0]
    bot.sprinting = true
    bot.reloading = true
    bot.yaw = 0
    for (let i = 0; i < 60; i++) views.update(state, 1 / 60)
    expect(views.swingPhase(2)).toBeCloseTo(4 / 1.5, 9) // speed / 1.5
    expect(views.weaponPivot(2)!.matrix.equals(new THREE.Matrix4())).toBe(true) // no aim pose, reload or sprint pose
    const rig = views.group.getObjectByName('rig')!
    expect(rig.position.y).toBe(0) // no bounce
    expect(views.group.getObjectByName('hipL')!.rotation.y).toBe(0) // no strafe turn
    // no flinch and today's fall (about z)
    const upper = views.group.getObjectByName('upper')!.rotation.x
    views.update(state, 1 / 60, [{ type: 'hit', tick: 2, actorId: 1, targetId: 2, zone: 'body', damage: 10, pos: [10, 1, 10] }])
    expect(views.group.getObjectByName('upper')!.rotation.x).toBe(upper)
    bot.alive = false
    bot.deathTick = state.tick
    state.tick += 21
    views.update(state, 0, [{ type: 'kill', tick: 1, actorId: 1, targetId: 2, weapon: 'kestrel' }])
    const tilt = rig.parent!
    expect(tilt.rotation.z).toBeCloseTo(Math.PI / 2, 9)
    expect(tilt.rotation.x).toBe(0)
    expect(tilt.rotation.y).toBe(0)
  })
})

const gunClassOfId = (id: string): 'rifle' | 'pistol' | 'sniper' | 'launcher' => ({ kestrel: 'rifle', p10: 'pistol', longwatch: 'sniper', petrel: 'launcher' }[id] as 'rifle' | 'pistol' | 'sniper' | 'launcher')
