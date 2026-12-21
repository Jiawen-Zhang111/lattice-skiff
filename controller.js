// Lattice Skiff · independent battle.training Armor controller
// The only input is the arena's snapshot. World positions use Q16.16.
(() => {
  const Q = 65536, TURN = 4096, RAD = Math.PI * 2 / TURN;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const bearing = (x, y) => (Math.round(Math.atan2(y, x) / RAD) + TURN) % TURN;
  const diff = (a, b) => (a - b + 6144) % TURN - 2048;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / Q;
  let map, rules, W, H, terrain, cost, routes, memory, centre, closeWing, farWing, enemySpawn;
  function cell(x, y) {
    return x >= 0 && x < W && y >= 0 && y < H ? Math.floor(y)*W + Math.floor(x) : -1;
  }
  const tile = u => cell(u.x/Q, u.y/Q);

  // Reverse shortest paths over four-connected tiles. Bucketed integer costs
  // let the whole squad share each field without a priority queue per unit.
  function field(goal) {
    const N = W*H, next = new Int32Array(N), d = new Uint32Array(N);
    next.fill(-1); d.fill(0xffffffff);
    const bins = [];
    const cx = goal.x/Q, cy = goal.y/Q, r = Math.max(0.8,goal.radius/Q-2);
    bins[0]=[];
    for(let j=Math.floor(cy-r);j<=cy+r;j++) for(let i=Math.floor(cx-r);i<=cx+r;i++) {
      const a = cell(i,j);
      if (cost[a] && (i+.5-cx)**2+(j+.5-cy)**2 <= r*r) {
        d[a]=0; next[a]=a; bins[0].push(a);
      }
    }
    const offsets = [-1,1,-W,W];
    for (let score=0;score<bins.length;score++) {
      const bucket=bins[score];
      if (!bucket) continue;
      for (let k=0;k<bucket.length;k++) {
        const a=bucket[k];
        if(d[a]!==score) continue;
        const x=a%W;
        for(let z=0;z<4;z++){
          if ((z===0 && x===0) || (z===1 && x===W-1)) continue;
          const b=a+offsets[z];
          if(!cost[b]) continue;
          const up=Math.max(0,map.heights[a]-map.heights[b]);
          const nd=score+cost[b]+Math.min(9,up>>2);
          if(nd>=d[b]) continue;
          d[b]=nd; next[b]=a;
          if(!bins[nd]) bins[nd]=[];
          bins[nd].push(b);
        }
      }
    }
    return {next,d};
  }

  // A line through two diagonally touching buildings is not a shortcut.
  function clearRoad(x,y,dx,dy) {
    const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*3);
    let a=Math.floor(x),b=Math.floor(y);
    for(let j=1;j<=steps;j++) {
      const c=Math.floor(x+dx*j/steps),e=Math.floor(y+dy*j/steps);
      if(c===a && e===b) continue;
      if(!cost[cell(c,e)] || (c!==a && e!==b && (!cost[cell(c,b)]||!cost[cell(a,e)]))) return false;
      a=c; b=e;
    }
    return true;
  }

  function steerTo(u, o, mem, goalId) {
    const goal=o.objectives[goalId], route=routes[goalId], kind=rules.units[u.kind];
    const x=u.x/Q, y=u.y/Q, a=tile(u);
    const range=dist(u,goal), inside=range<goal.radius/Q-.38;
    const brake=(u.speed/Q)**2/(4*kind.accel/Q);
    if (u.blocked && Math.abs(u.speed)<.03*Q) mem.stuck++; else mem.stuck=Math.max(0,mem.stuck-1);
    if(mem.stuck>=5 && o.tick>=mem.rejoin){
      mem.turn=mem.turn>0?-1:1;
      mem.rejoin=o.tick+23;
      mem.stuck=0;
    }
    if(o.tick<mem.rejoin) return {steer:mem.turn*Q,throttle:-Q};
    let dx=goal.x/Q-x,dy=goal.y/Q-y;
    if (!inside && range>goal.radius/Q) {
      let b=a;
      for(let i=0;i<8;i++) {
        const c=route.next[b];
        if(c<0 || c===b) break;
        const tx=c%W+.5-x, ty=Math.floor(c/W)+.5-y;
        if(i>0 && !clearRoad(x,y,tx,ty)) break;
        dx=tx;dy=ty;b=c;
      }
    }
    let dodge=false;
    for(const shot of o.incoming || []){
      if(shot.ticks>26 || dist(u,shot)>3.8) continue;
      const awayX=x-shot.x/Q,awayY=y-shot.y/Q;
      const head=u.heading*RAD;
      if(awayX*Math.cos(head)+awayY*Math.sin(head)<-.5) return {throttle:-Q,steer:0};
      dx=3*Math.cos(head)+awayX;dy=3*Math.sin(head)+awayY;dodge=true;break;
    }
    const parking=!dodge && (inside || range < goal.radius/Q-1.6+brake);
    // Give right-of-way to a unit which has already reached its point.
    if(!parking){
      const len=Math.max(.1,Math.hypot(dx,dy)), ux=dx/len,uy=dy/len;
      for(const v of o.units) {
        if(v.id===u.id || !v.alive || v.kind==='drone') continue;
        const rx=v.x/Q-x,ry=v.y/Q-y,along=rx*ux+ry*uy,across=rx*uy-ry*ux;
        if(along<0 || along>3.2 || Math.abs(across)>1.45) continue;
        const bias=across>0 ? 1 : -1;
        for(const sign of [bias,-bias]) {
          const tx=ux*1.8-uy*sign*1.65,ty=uy*1.8+ux*sign*1.65;
          if(clearRoad(x,y,tx,ty)){dx=tx;dy=ty;break;}
        }
      }
    }
    let angle=diff(bearing(dx,dy),u.heading);
    if(parking) angle=diff(bearing(enemySpawn.x-u.x,enemySpawn.y-u.y),u.heading);
    const distance=Math.hypot(dx,dy);
    let pace=parking || Math.abs(angle)>720 ? 0 : Math.abs(angle)>360 ? .45 : 1;
    if(distance<1.4 && !inside) pace=Math.min(pace,.54);
    return {throttle:Math.round(Q*pace),steer:Math.round(Q*clamp(angle/kind.turnRate,-1,1))};
  }

  function clearShot(u,p,o){
    const dx=p[0]/Q-u.x/Q,dy=p[1]/Q-u.y/Q,len2=dx*dx+dy*dy;
    if(len2<.1) return false;
    for(const ally of o.units) {
      if(!ally.alive || ally.id===u.id || ally.kind==='drone') continue;
      const x=(ally.x-u.x)/Q,y=(ally.y-u.y)/Q,t=(x*dx+y*dy)/len2;
      if(t>0 && t<1.03 && (dx*t-x)**2+(dy*t-y)**2<1.05) return false;
    }
    const n=Math.ceil(Math.sqrt(len2)*2.6);
    const h0=map.heights[tile(u)]+rules.units[u.kind].eyeHeight;
    const h1=map.heights[cell(p[0]/Q,p[1]/Q)]+3;
    let last=tile(u), trees=0;
    for(let i=1;i<n;i++){
      const t=i/n, a=cell(u.x/Q+t*dx,u.y/Q+t*dy);
      if(a===last) continue;
      last=a;
      if(terrain[a]===6 || terrain[a]===8 || map.heights[a]>h0+(h1-h0)*t+.2) return false;
      if(terrain[a]===1 && ++trees>=rules.forestStopsShellsAfter) return false;
    }
    return true;
  }

  function play(u,o,goal,assigned) {
    const mem=memory[u.id], s=rules.units[u.kind], gun=s.gun;
    const order={id:u.id,...steerTo(u,o,mem,goal)};
    let target=null, best=-1e6;
    for(const v of o.contacts) {
      if(rules.units[v.kind]?.air && !gun.antiAir) continue;
      const r=dist(u,v);
      if(r>gun.maxRange/Q+6) continue;
      const lead=Math.max(1,Math.ceil((r-.9)*Q/gun.shellSpeed));
      const aim=[Math.round(clamp(v.x+lead*v.speed*Math.cos(v.heading*RAD),0,W*Q-1)),
                 Math.round(clamp(v.y+lead*v.speed*Math.sin(v.heading*RAD),0,H*Q-1))];
      const dir=bearing(aim[0]-u.x,aim[1]-u.y);
      const ready=r<=gun.maxRange/Q+.25 && u.ammo!==0 && clearShot(u,aim,o);
      const value=(ready?140:0)+(1-v.hpFrac/Q)*27+(v.kind==='mbt'?13:v.kind==='missile'?18:0)
                    +(mem.focus===v.id?4:0)-r-.002*Math.abs(diff(dir,u.turret));
      const overkill=(assigned[v.id]||0) > rules.units[v.kind].hp*(v.hpFrac/Q+.06);
      const score=value-(overkill?65:0);
      if(score>best){best=score;target={v,r,dir,aim,ready};}
    }
    if(target){
      const {v,r,dir,aim,ready}=target;
      mem.focus=v.id;
      order.aimAt=aim;
      const error=Math.abs(diff(dir,u.turret));
      // Let the arena's acceleration model settle a moving unit before
      // spending a finite round at long range. Close contacts take priority.
      if(ready && u.reload<=6 && error<350 && r>9 && u.kind==='mbt') {
        order.throttle=0;order.steer=0;
      }
      if(ready && u.reload<=1 && error<=s.turretRate-3 &&
         (r<10 || Math.abs(u.speed)<.46*s.maxSpeed || u.kind!=='mbt')){
        order.fire=true;
        assigned[v.id]=(assigned[v.id]||0)+Math.max(1,gun.damage-rules.units[v.kind].armor[1]);
      }
      if(order.throttle===0 && !order.fire && u.reload>6 && u.kind==='mbt')
        order.steer=Math.round(Q*clamp(diff(dir,u.heading)/s.turnRate,-1,1));
    } else {
      const g=o.objectives[goal];
      const look=dist(g,u)>7 ? g:enemySpawn;
      order.aimAt=[look.x,look.y];
    }
    return order;
  }

  globalThis.controller={
    draft(){return ['mbt','mbt','apc'];},
    hello(h) {
      map=h.map; rules=h.rules; W=map.width; H=map.height;
      terrain=map.terrain;cost=new Uint8Array(W*H);
      for(let i=0;i<W*H;i++) {
        const speed=rules.terrainSpeed[terrain[i]];
        if(speed>0) cost[i]=Math.round(10*Q/speed);
      }
      routes=h.objectives.map(field);
      const sp=map.spawns[1-h.side];
      enemySpawn={x:sp[0]*Q,y:sp[1]*Q};
      const sites=h.objectives.map((g,i)=>({i,weight:g.weight,mid:Math.hypot(g.x/Q-W/2,g.y/Q-H/2),d:routes[i].d[tile(h.units[0])]}));
      centre=sites.slice().sort((a,b)=>a.mid-b.mid)[0].i;
      const wings=sites.filter(a=>a.i!==centre).sort((a,b)=>a.d-b.d);
      closeWing=wings[0]?.i??centre;
      farWing=wings[1]?.i??closeWing;
      memory={};
      for(const u of h.units)memory[u.id]={stuck:0,rejoin:-1,turn:u.id%2===0?1:-1,focus:0};
    },
    tick(o) {
      if(!o.canMove) return {units:[]};
      const live=o.units.filter(u=>u.alive);
      const assigned={};
      const units=live.map((u,i)=>{
        let site=centre;
        if(i===live.length-1 && live.length>1) site=closeWing;
        if(i===1 && live.length>=3 && o.tick>850 && o.objectives[centre].owner===o.side &&
           o.objectives[farWing].owner!==o.side && !o.contacts.length) {
          memory[u.id].patrol=true;
        }
        if(i===1 && live.length>=3 && memory[u.id].patrol) {
          if(o.objectives[centre].owner===1-o.side) memory[u.id].patrol=false;
          else site=farWing;
        }
        return play(u,o,site,assigned);
      });
      return {units};
    }
  };
})();
