// offline: the parked spaceship's hull collision (src/arenaship.js) -- shots and fighters
import * as THREE from 'three';
const { updateShip, rayShip, pushShip } = await import(process.cwd() + '/src/arenaship.js');
const ship = new THREE.Group(); ship.scale.setScalar(2.9); new THREE.Scene().add(ship);
const S = { ship, base: new THREE.Vector3(0, 9, 0), yaw: 0.4, t: 0, box: new THREE.Box3(new THREE.Vector3(-2.9, -0.42, -3.1), new THREE.Vector3(2.9, 0.42, 3.1)), inv: new THREE.Matrix4() };
updateShip(S, 0);
const top = rayShip(S, new THREE.Vector3(0, 20, 0), new THREE.Vector3(0, 0, 0));
console.log('shot straight down onto it: hits at height', (20 - 20 * top.fraction).toFixed(2), 'm, normal', top.normal.map((v) => v.toFixed(2)).join(','));
console.log('shot passing beside it:', rayShip(S, new THREE.Vector3(30, 9, 0), new THREE.Vector3(30, 9, 10)));
const f = { pos: new THREE.Vector3(1, 10.0, 1), walkState: { vz: -200 } }; pushShip(S, f);
console.log('fighter dropping onto it lands at height', f.pos.y.toFixed(2), 'm, vz', f.walkState.vz, 'onGround', f.onGround);
const g = { pos: new THREE.Vector3(0.5, 8.6, 0.5), walkState: { vz: 0 } }; pushShip(S, g);
console.log('fighter inside its side pushed out to', g.pos.toArray().map((v) => v.toFixed(2)).join(','), '-> still inside?', !!rayShip(S, g.pos.clone().add(new THREE.Vector3(0, 0.01, 0)), g.pos)?.startsolid);
