import {
  entityExists,
  hasComponent,
  observe,
  onAdd,
  onRemove,
  query,
} from "bitecs";
import type { Scene } from "phaser";
import {
  Position,
  SpellEffect,
  Sprite,
  SpriteTexture,
  UnitName,
  type SpellName,
  type World,
} from "@necro-crown/shared";
import {
  audio,
  attackCues,
  deathCues,
  footstepCues,
  FootstepTracker,
  playCue,
  projectileLaunchCues,
  spellCastCues,
  spellReleaseCues,
  UNIT_AUDIO,
  type SoundHandle,
} from "../../audio";
import { onSceneEnd } from "$game/sceneLifecycle";

/** SpriteTexture -> UnitName, for the textures that are units. */
const UNIT_BY_TEXTURE = new Map<number, UnitName>();
for (const unit of Object.values(UnitName)) {
  const texture = SpriteTexture[unit as keyof typeof SpriteTexture];
  if (texture !== undefined) UNIT_BY_TEXTURE.set(texture, unit);
}

/** Frames to wait for a networked spell's name to arrive before giving up on its sound. */
const MAX_SPELL_NAME_WAIT_FRAMES = 30;

const positionOf = (eid: number) => ({
  x: Position.x[eid],
  y: Position.y[eid],
});

/**
 * Plays the game's sounds. Works the same in solo and versus: it only reads
 * what the client has (entities, their positions, and the world's events),
 * which in versus is the state received from the server.
 *
 * - attack$ / death$ events -> impacts, misses, deaths
 * - movement -> footsteps
 * - spell effects appearing / disappearing -> cast loops and releases
 * - arrows appearing -> launch sounds
 *
 * Run `system` once per rendered frame, after positions are final.
 */
export const createSoundSystem = (world: World, scene: Scene) => {
  const footsteps = new FootstepTracker();
  const castLoops = new Map<number, SoundHandle | null>();

  const subscriptions = [
    world.gameEvents.attack$.subscribe((event) => {
      for (const layer of attackCues(event)) {
        playCue(layer, { position: event.position });
      }
    }),
    world.gameEvents.death$.subscribe((event) => {
      playCue(deathCues(event), { position: event.position });
    }),
  ];

  // spells: SpellEffect sits on the caster while the spell charges
  const castStarted: { eid: number; waited: number }[] = [];
  observe(world, onAdd(SpellEffect), (eid) =>
    castStarted.push({ eid, waited: 0 }),
  );
  const castEnded: { eid: number; spell: number }[] = [];
  observe(world, onRemove(SpellEffect), (eid) =>
    castEnded.push({ eid, spell: SpellEffect.name[eid] }),
  );

  // values are set right after the components are added, so read them later
  let spawned: number[] = [];
  observe(world, onAdd(Sprite), (eid) => spawned.push(eid));
  observe(world, onRemove(Position), (eid) => footsteps.forget(eid));

  const updateListener = () => {
    const view = scene.cameras.main?.worldView;
    if (!view || view.width === 0) return;
    audio.setListener({
      x: view.centerX,
      y: view.centerY,
      halfWidth: view.width / 2,
      halfHeight: view.height / 2,
    });
  };

  const stopCast = (eid: number) => {
    castLoops.get(eid)?.stop(150);
    castLoops.delete(eid);
  };

  const system = (world: World) => {
    updateListener();

    // spells that started charging
    for (let i = castStarted.length - 1; i >= 0; i--) {
      const entry = castStarted[i];
      const stillCasting =
        entityExists(world, entry.eid) &&
        hasComponent(world, entry.eid, SpellEffect);
      const spell = SpellEffect.name[entry.eid] as SpellName;

      if (!stillCasting) {
        castStarted.splice(i, 1);
      } else if (spell) {
        castStarted.splice(i, 1);
        stopCast(entry.eid);
        castLoops.set(
          entry.eid,
          playCue(spellCastCues(spell), { position: positionOf(entry.eid) }),
        );
      } else if (++entry.waited > MAX_SPELL_NAME_WAIT_FRAMES) {
        castStarted.splice(i, 1);
      }
    }

    // spells that went off (or were interrupted by the caster dying)
    for (const { eid, spell } of castEnded.splice(0)) {
      stopCast(eid);
      if (spell && entityExists(world, eid)) {
        playCue(spellReleaseCues(spell as SpellName), {
          position: positionOf(eid),
        });
      }
    }

    // casting sounds follow their caster
    for (const [eid, handle] of castLoops) {
      if (entityExists(world, eid)) handle?.setPosition(positionOf(eid));
      else stopCast(eid);
    }

    // arrows that were just fired
    for (const eid of spawned.splice(0)) {
      if (!entityExists(world, eid)) continue;
      if (Sprite.texture[eid] === SpriteTexture.Arrow) {
        playCue(projectileLaunchCues(), { position: positionOf(eid) });
      }
    }

    // footsteps
    for (const eid of query(world, [Position, Sprite])) {
      const unit = UNIT_BY_TEXTURE.get(Sprite.texture[eid]);
      if (!unit) continue;
      const position = positionOf(eid);
      if (footsteps.update(eid, position, UNIT_AUDIO[unit].stride)) {
        playCue(footstepCues(unit), { position });
      }
    }

    return world;
  };

  /**
   * Call right after a full state snapshot is applied (versus join or
   * rejoin), so the entities it creates don't all play their spawn sounds.
   */
  const onSnapshot = () => {
    spawned = [];
    footsteps.clear();
  };

  onSceneEnd(scene, () => {
    for (const subscription of subscriptions) subscription.unsubscribe();
    for (const eid of [...castLoops.keys()]) stopCast(eid);
    audio.setListener(null);
  });

  return { system, onSnapshot };
};
