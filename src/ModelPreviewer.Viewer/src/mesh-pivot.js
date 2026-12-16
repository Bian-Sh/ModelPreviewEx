import { Box3, Matrix4, Raycaster, Sphere, Vector2, Vector3 } from 'three';

function pickMeshIntersection(root, camera, point) {
  root.updateWorldMatrix(true, true);
  const meshes = [];
  root.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    if (mesh.isSkinnedMesh) {
      mesh.computeBoundingBox();
      mesh.boundingSphere ??= new Sphere();
      mesh.boundingBox.getBoundingSphere(mesh.boundingSphere);
    }
    meshes.push(mesh);
  });
  const ray = new Raycaster();
  ray.setFromCamera(point, camera);
  const projection = new Vector3();
  return ray.intersectObjects(meshes, false).find((hit) => {
    const { z } = projection.copy(hit.point).project(camera);
    const material = hit.object.material;
    const surface = Array.isArray(material) ? material[hit.face?.materialIndex ?? 0] : material;
    return z >= -1 && z <= 1 && surface?.visible;
  });
}

export function pickMeshPoint(root, camera, point) {
  return pickMeshIntersection(root, camera, point)?.point ?? null;
}

export function pickMeshFocus(root, camera, point, sceneBounds) {
  const hit = pickMeshIntersection(root, camera, point);
  if (!hit) return null;
  const mesh = hit.object;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bounds = new Box3().copy(mesh.isSkinnedMesh ? mesh.boundingBox : mesh.geometry.boundingBox);
  const transform = mesh.matrixWorld.clone();
  if (hit.instanceId !== undefined) {
    const instance = new Matrix4();
    mesh.getMatrixAt(hit.instanceId, instance);
    transform.multiply(instance);
  }
  bounds.applyMatrix4(transform);
  const size = new Vector3();
  const local = bounds.getSize(size).length();
  // 获得接近全场的边界时，无法确定网格里的局部物体。
  return { point: hit.point, bounds: local > 0 && local < sceneBounds.getSize(size).length() * 0.9 ? bounds : null };
}

export function meshCentroid(root, box) {
  root.updateWorldMatrix(true, true);
  const origin = box.getCenter(new Vector3());
  const tolerance = (box.getSize(new Vector3()).length() || 1) * 1e-7;
  const vertices = new Map();
  const edges = new Map();
  const faces = [];
  const parent = [];
  const areaMoment = new Vector3();
  let area = 0;
  let closed = true;

  function vertexKey(point) {
    const key = point.toArray().map((value) => Math.round(value / tolerance)).join(':');
    if (!vertices.has(key)) vertices.set(key, vertices.size);
    return vertices.get(key);
  }

  function find(index) {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }

  function connect(start, end, face) {
    if (start === end) return false;
    const forward = start < end;
    const key = forward ? `${start}:${end}` : `${end}:${start}`;
    if (!edges.has(key)) { edges.set(key, { face, forward, paired: false }); return true; }
    const edge = edges.get(key);
    if (edge.paired || edge.forward === forward) return false;
    edge.paired = true;
    parent[find(face)] = find(edge.face);
    return true;
  }

  const first = new Vector3();
  const second = new Vector3();
  const third = new Vector3();
  const normal = new Vector3();
  const edge = new Vector3();
  const sum = new Vector3();
  const transform = new Matrix4();
  const instanceMatrix = new Matrix4();
  root.traverseVisible((mesh) => {
    const geometry = mesh.geometry;
    if (!mesh.isMesh || !geometry?.attributes.position) return;
    const indices = geometry.index;
    const start = geometry.drawRange.start;
    const end = Math.min(indices ? indices.count : geometry.attributes.position.count, start + geometry.drawRange.count);
    const at = (index) => indices ? indices.getX(index) : index;
    for (let instance = 0; instance < (mesh.isInstancedMesh ? mesh.count : 1); instance++) {
      transform.copy(mesh.matrixWorld);
      if (mesh.isInstancedMesh) { mesh.getMatrixAt(instance, instanceMatrix); transform.multiply(instanceMatrix); }
      for (let vertex = start; vertex + 2 < end; vertex += 3) {
        mesh.getVertexPosition(at(vertex), first).applyMatrix4(transform).sub(origin);
        mesh.getVertexPosition(at(vertex + 1), second).applyMatrix4(transform).sub(origin);
        mesh.getVertexPosition(at(vertex + 2), third).applyMatrix4(transform).sub(origin);
        normal.subVectors(second, first).cross(edge.subVectors(third, first));
        const weight = normal.length();
        if (!(weight > 0) || !Number.isFinite(weight)) continue;
        area += weight;
        sum.copy(first).add(second).add(third);
        areaMoment.addScaledVector(sum, weight / 3);
        if (!closed) continue;
        const firstKey = vertexKey(first);
        const secondKey = vertexKey(second);
        const thirdKey = vertexKey(third);
        const index = faces.length;
        const volume = first.dot(normal);
        parent.push(index);
        faces.push({ volume, moment: sum.clone().multiplyScalar(volume / 4) });
        closed = connect(firstKey, secondKey, index) && connect(secondKey, thirdKey, index) && connect(thirdKey, firstKey, index);
        if (!closed) { faces.length = 0; edges.clear(); vertices.clear(); parent.length = 0; }
      }
    }
  });

  if (!(area > 0) || !Number.isFinite(area)) return null;
  if (closed && [...edges.values()].every(({ paired }) => paired)) {
    const shells = new Map();
    for (const [index, face] of faces.entries()) {
      const key = find(index);
      if (!shells.has(key)) shells.set(key, { volume: 0, magnitude: 0, moment: new Vector3() });
      const shell = shells.get(key);
      shell.volume += face.volume;
      shell.magnitude += Math.abs(face.volume);
      shell.moment.add(face.moment);
    }
    const moment = new Vector3();
    let total = 0;
    for (const shell of shells.values()) {
      if (Math.abs(shell.volume) <= shell.magnitude * 1e-10) { total = 0; break; }
      total += Math.abs(shell.volume);
      moment.addScaledVector(shell.moment, Math.sign(shell.volume));
    }
    if (total > 0 && Number.isFinite(total)) return moment.multiplyScalar(1 / total).add(origin);
  }
  return areaMoment.multiplyScalar(1 / area).add(origin);
}

export function canvasPoint(canvas, event) {
  const bounds = canvas.getBoundingClientRect();
  return new Vector2(2 * (event.clientX - bounds.left) / bounds.width - 1,
    1 - 2 * (event.clientY - bounds.top) / bounds.height);
}
