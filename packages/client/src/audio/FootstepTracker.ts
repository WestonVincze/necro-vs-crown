import type { Point } from "./types";

/** Anything moving further than this in one frame was moved, not walked (respawn, resync). */
const TELEPORT_DISTANCE = 150;

/**
 * Turns movement into footsteps: an entity takes a step each time it has
 * walked one stride, so steps match its speed and the frame rate does not
 * matter.
 */
export class FootstepTracker {
  private tracks = new Map<number, { x: number; y: number; walked: number }>();

  /**
   * Records where `eid` is now.
   * @returns true when it has just taken a step
   */
  update(eid: number, position: Point, stride: number): boolean {
    const track = this.tracks.get(eid);
    if (!track) {
      // start half a stride in, so a group setting off doesn't step in unison
      this.tracks.set(eid, {
        x: position.x,
        y: position.y,
        walked: stride * ((eid * 0.618) % 1),
      });
      return false;
    }

    const moved = Math.hypot(position.x - track.x, position.y - track.y);
    track.x = position.x;
    track.y = position.y;

    if (moved > TELEPORT_DISTANCE) {
      track.walked = 0;
      return false;
    }

    track.walked += moved;
    if (track.walked < stride) return false;

    track.walked %= stride;
    return true;
  }

  forget(eid: number) {
    this.tracks.delete(eid);
  }

  clear() {
    this.tracks.clear();
  }
}
