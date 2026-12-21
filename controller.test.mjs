import test from 'node:test';
import assert from 'node:assert/strict';
import './controller.js';
const ctl = globalThis.controller;
const Q = 65536;
const rulesForTest = {
  terrainSpeed: [Q, Q, Q, Q, Q, Q, 0, Q, 0],
  units: {
    mbt: {turnRate: 45, accel: 1000, maxSpeed: 9000, eyeHeight: 3, turretRate: 36,
          armor: [3, 2], hp: 40, gun: {damage: 10, maxRange: 15*Q, shellSpeed: Q/2}},
    drone: {air: true}
  },
  forestStopsShellsAfter: 3
};

function fixture() {
  const map = {width: 20, height: 14, heights: new Int32Array(280),
               terrain: new Uint8Array(280), spawns: [[2,7],[18,7]]};
  const mbt = {id: 1, kind: 'mbt', alive: true, x: 3*Q, y: 7*Q, speed: 0, turret: 0,
               heading: 0, ammo: 1, reload: 0, blocked: false};
  const target = {id: 10, kind: 'mbt', hpFrac: Q, x: 10*Q, y: 7*Q, speed: 0, heading: 0};
  const obs = {canMove: true, tick: 40, side: 0, units: [mbt], incoming: [], contacts: [target],
      objectives: [[12,7],[4,3],[16,11]].map(([x,y]) => ({x:x*Q,y:y*Q,radius:3*Q,owner:null,weight:1}))};
  const start = () => ctl.hello({...obs, rules: rulesForTest, map});
  const play = () => ctl.tick(obs).units[0];
  return {map, obs, mbt, target, start, play};
}

test('draft, startup, disabled units and resuming', () => {
  assert.deepEqual(ctl.draft(), ['mbt', 'mbt', 'apc']);
  const {obs, mbt, start, play} = fixture();
  start();
  obs.canMove = false;
  assert.deepEqual(ctl.tick(obs), {units:[]});
  obs.canMove = true;
  mbt.alive = false;
  assert.deepEqual(ctl.tick(obs), {units:[]});
  mbt.alive = true;
  assert.equal(play().id, 1);
});

test('line of sight, ammunition and anti-air decisions', () => {
  const {map, target, mbt, start, play} = fixture();
  start();
  assert.equal(play().fire, true);
  mbt.ammo = 0;
  assert.ok(!play().fire);
  mbt.ammo = -1;
  assert.equal(play().fire, true);
  target.kind = 'drone';
  assert.ok(!play().fire);
  target.kind = 'mbt';
  map.terrain[7*20+6] = 8;
  start();
  assert.ok(!play().fire);
});

test('friendly unit blocks a shot until clear', () => {
  const {obs, mbt, start, play} = fixture();
  obs.units.push({...mbt,id:2,x:5*Q});
  start();
  assert.ok(!play().fire);
  obs.units[1].y += Q*2;
  assert.equal(play().fire,true);
});

test('target motion alters aim without putting it outside the map', () => {
  const {target, start, play} = fixture();
  target.heading = 1024;
  target.speed = Q/8;
  start();
  const [x,y] = play().aimAt;
  assert.equal(x, target.x);
  assert.ok(y > target.y && y < 14*Q);
});

test('a new hello clears the previous match’s reverse timer', () => {
  const {obs, mbt, start, play} = fixture();
  obs.contacts = [];
  start();
  const baseline = play();
  mbt.blocked = true;
  for(let k=0;k<5;k++) {obs.tick++; play();}
  assert.equal(play().throttle, -Q);
  mbt.blocked=false;
  start();
  assert.deepEqual(play(), baseline);
});
