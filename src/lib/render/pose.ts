import { Matrix4, Quaternion, Vector3, type BufferGeometry } from "three";

export type Pose = "relaxed" | "ready" | "original";

const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);
function limb(root: Vector3, toward: Vector3, target: Vector3, anchor = root) {
  const rot = new Quaternion().setFromUnitVectors(
    toward.clone().sub(root).normalize(),
    target.normalize(),
  );
  return new Matrix4()
    .makeTranslation(anchor)
    .multiply(new Matrix4().makeRotationFromQuaternion(rot))
    .multiply(new Matrix4().makeTranslation(-root.x, -root.y, -root.z));
}

// Mobile gear is pre-skinned in a shared +X forward, +Z up bind space.
// Joint pivots are approximate, measured from shoulder/elbow/wrist seams.
// Rotate the complete forearm about the moved elbow. Rigid plates and
// fingers inherit the nearest arm transform. Spine, legs and cloth stay fixed.
export function poseTransforms(pose: Pose, female = false) {
  const transforms = new Map<number, Matrix4>();
  if (pose === "original") return transforms;
  const ready = pose === "ready";
  for (const sign of [1, -1]) {
    const left = sign === 1;
    // Forearms share the same bind positions on both body variants.
    const shoulder = vec(-0.023, (female ? 0.18 : 0.204) * sign, 1.489);
    const elbow = vec(0.065, 0.326 * sign, 1.262);
    const wrist = vec(0.299, 0.397 * sign, 1.147);
    const upper = limb(
      shoulder,
      elbow,
      vec(ready ? 0.006 : -0.046, 0.093 * sign, -0.251),
    );
    const forearm = limb(
      elbow,
      wrist,
      ready && left
        ? vec(0.199, -0.16, 0.064)
        : vec(left ? 0.101 : 0.071, sign * (ready ? 0.034 : 0.01), -0.25),
      elbow.clone().applyMatrix4(upper),
    );
    for (const i of left ? [15, 27] : [17, 28]) transforms.set(i, upper);
    for (const i of left
      ? [
          19, 21, 29, 30, 31, 32, 33, 34, 40, 41, 42, 43, 44, 45, 52, 53, 54,
          55, 56, 62, 63, 64, 65, 66,
        ]
      : [
          20, 22, 35, 36, 37, 38, 39, 46, 47, 48, 49, 50, 51, 57, 58, 59, 60,
          61, 67, 68, 69, 70, 71,
        ])
      transforms.set(i, forearm);
  }
  const head = new Matrix4().makeRotationZ(ready ? -0.21 : 0.12);
  transforms.set(18, head);
  return transforms;
}

// Bake the selected static pose once, always from a pristine bind pose. No
// per-frame skinning or repeated network work when the player changes stance.
export function rigGeometry(geometry: BufferGeometry, skin: Uint8Array) {
  const pos = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const bind = pos.array.slice();
  const normals = normal.array.slice();
  const point = new Vector3(),
    direction = new Vector3(),
    p = new Vector3(),
    n = new Vector3();
  return (joints: Map<number, Matrix4>) => {
    for (let v = 0; v < pos.count; v++) {
      p.setScalar(0);
      n.setScalar(0);
      let sum = 0;
      const off = v * 8;
      for (let i = 0; i < 4; i++) {
        const weight = skin[off + 4 + i];
        if (!weight) continue;
        point.fromArray(bind, v * 3);
        direction.fromArray(normals, v * 3);
        const mat = joints.get(skin[off + i]);
        if (mat) {
          point.applyMatrix4(mat);
          direction.transformDirection(mat);
        }
        p.addScaledVector(point, weight);
        n.addScaledVector(direction, weight);
        sum += weight;
      }
      if (sum) {
        p.divideScalar(sum);
        n.normalize();
        pos.setXYZ(v, p.x, p.y, p.z);
        normal.setXYZ(v, n.x, n.y, n.z);
      }
    }
    pos.needsUpdate = true;
    normal.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  };
}
