/**
 * The provider lane a mission may launch on, as the product composition records
 * it at boot (`kernel-boot.ts`: `isSelectedProvider`), and the same seam the
 * readiness reads obey.
 *
 * A leaf module on purpose: the launch resolver (`account-launch.ts`), the
 * registry's sign-in reads and the boot all read it, and a cycle here costs the
 * daemon its database (`Cannot access 'db' before initialization`).
 *
 * No lane recorded = no product composition booted (the shared library's other
 * mounts, a unit test): the inherited behaviour stands. The product's own boot
 * always records it, so door 4 holds for every door of a real daemon.
 */
type Lane = (backend: string) => boolean;

let lane: Lane | undefined;

export function setLaunchLane(only: Lane | undefined): void {
  lane = typeof only === 'function' ? only : undefined;
}

/** Whether `backend` is one the composition's lane runs (false when none was recorded). */
export function inLaunchLane(backend: string): boolean {
  return lane?.(backend) === true;
}

/** Whether a composition recorded a lane at all: only then does its confinement bind. */
export function launchLaneRecorded(): boolean {
  return lane !== undefined;
}

/**
 * `names` limited to the lane, the way discovery is: a default backend or a
 * one-shot target is picked inside the one provider this build runs, never from
 * every active profile. No lane recorded = every name, as before.
 */
export function confineToLaunchLane<T extends string>(names: readonly T[]): readonly T[] {
  return lane === undefined ? names : names.filter((name) => inLaunchLane(name));
}
