(() => {
  if (window.top !== window || window.__joePet) return;
  window.__joePet = true;

  // ---------- sprite sheet layout (6 cols x 8 rows, bottom-centre anchored) ----------
  const FW = 143, FH = 152, COLS = 6, ROWS = 8;
  const SCALE = 0.75;
  const W = Math.round(FW * SCALE), H = Math.round(FH * SCALE);

  // row/frames/fps/loop/flip(face travel direction)
  const A = {
    idle:      { row: 0, f: [0,1,2,1,0,3,0,1,2,4,5,4], fps: 4,  loop: true },
    walk:      { row: 1, f: [0,1,2,3,4,5],             fps: 9,  loop: true, flip: true },
    run:       { row: 2, f: [0,1,2,3,4,5],             fps: 14, loop: true, flip: true },
    sit:       { row: 3, f: [1,2,0,2],                 fps: 3,  loop: true, flip: true },
    sitPlay:   { row: 3, f: [3,4,5,4,3,4],             fps: 6,  loop: false, flip: true },
    sleepSit:  { row: 4, f: [0,1],                     fps: 2,  loop: true, flip: true },
    sleep:     { row: 4, f: [2,3,4,5],                 fps: 2.5,loop: true },
    crouch:    { row: 5, f: [2],                       fps: 1,  loop: false, flip: true },
    up:        { row: 5, f: [3],                       fps: 1,  loop: false, flip: true },
    fall:      { row: 5, f: [4],                       fps: 1,  loop: false, flip: true },
    land:      { row: 5, f: [5],                       fps: 1,  loop: false, flip: true },
    play:      { row: 6, f: [0,1,2,3,4,5,4,3,2,1],     fps: 6,  loop: false },
    stretch:   { row: 7, f: [0,1,2,3,4,5],             fps: 3.5,loop: false },
  };

  // ---------- DOM (shadow root: never touches page styles) ----------
  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host{all:initial}
      #pet{position:fixed;left:0;top:0;width:${W}px;height:${H}px;pointer-events:auto;cursor:grab;
        background:url(${chrome.runtime.getURL("sprites.png")}) 0 0/${W*COLS}px ${H*ROWS}px no-repeat;
        will-change:transform;user-select:none;-webkit-user-select:none;touch-action:none}
      #pet.drag{cursor:grabbing}
      .heart{position:fixed;font-size:20px;pointer-events:none;animation:up .95s ease-out forwards}
      @keyframes up{from{opacity:1;transform:translate(0,0) scale(.6)}to{opacity:0;transform:translate(var(--dx),-70px) scale(1.2)}}
    </style><div id="pet"></div>`;
  const pet = root.getElementById("pet");
  document.documentElement.appendChild(host);

  // ---------- state ----------
  const G = 2400;                     // gravity px/s^2
  let x = Math.random() * Math.max(0, innerWidth - W);
  let fy = innerHeight;               // feet y (ground = bottom edge of the page / "shelf")
  let vx = 0, vy = 0, dir = 1;
  let state = "idle", stateT = 0, stateDur = 2;
  let anim = A.idle, animName = "idle", animT = 0;
  let target = x, speed = 0, phase = "";
  let enabled = true;
  const mouse = { x: -1, y: -1, last: 0, interested: false, seen: false };
  let lastActivity = performance.now();
  let sleepAge = 0, reached = 0, chaseCool = 0, clicks = [];

  const ground = () => innerHeight - 1;
  const clampX = v => Math.max(0, Math.min(innerWidth - W, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const onGround = () => fy >= ground() - 0.5;

  function play(name) {
    if (animName === name) return;
    animName = name; anim = A[name]; animT = 0;
  }
  function set(s, dur = 2) { state = s; stateT = 0; stateDur = dur; phase = ""; }

  // ---------- behaviours ----------
  function startIdle() { vx = 0; set("idle", rnd(1.5, 4)); play("idle"); }
  function startWalk() {
    target = clampX(x + rnd(-500, 500));
    if (Math.abs(target - x) < 80) target = clampX(x + (Math.random() < .5 ? -1 : 1) * 200);
    speed = 70; dir = target > x ? 1 : -1; set("walk", 12); play("walk");
  }
  function startRun() {
    target = clampX(x + (Math.random() < .5 ? -1 : 1) * rnd(250, 700));
    speed = 200; dir = target > x ? 1 : -1; set("run", 8); play("run");
  }
  function startPlay() { set("play", 1.9); play(Math.random() < .5 ? "play" : "sitPlay"); }
  function startStretch() { set("stretch", 2.2); play("stretch"); }
  function startSit() { set("sit", rnd(3, 6)); play("sit"); }
  function startSleep() { set("sleepSit", 2.2); play("sleepSit"); sleepAge = 0; }
  function jump(h = rnd(130, 230), after = "idle") {
    if (!onGround()) return;
    phase = "crouch"; state = "jump"; stateT = 0; stateDur = 0.16; play("crouch");
    jump.h = h; jump.after = after;
  }
  function startChase() { set("chase", 999); mouse.interested = true; reached = 0; play("run"); }
  function wake() { set("stretch", 2.2); play("stretch"); vx = 0; }

  function pickNext() {
    const idleFor = (performance.now() - lastActivity) / 1000;
    const w = [["walk", 32], ["run", 12], ["play", 14], ["stretch", 12], ["jump", 12], ["sit", 10]];
    if (idleFor > 40) w.push(["sleep", 80]); else w.push(["sleep", 3]);
    let t = w.reduce((s, a) => s + a[1], 0) * Math.random();
    let pick = "walk";
    for (const [n, v] of w) { if ((t -= v) <= 0) { pick = n; break; } }
    ({ walk: startWalk, run: startRun, play: startPlay, stretch: startStretch,
       jump: () => jump(), sit: startSit, sleep: () => { startSit(); stateDur = 1.2; chain = "sleep"; } }[pick])();
  }
  let chain = "";

  // ---------- per-frame update ----------
  function update(dt) {
    stateT += dt;
    const idleFor = (performance.now() - lastActivity) / 1000;

    // physics (jump / drop)
    if (state === "jump") {
      if (phase === "crouch") {
        if (stateT >= stateDur) {
          phase = "air"; vy = -Math.sqrt(2 * G * jump.h);
          if (!vx) vx = dir * rnd(0, 60);
        }
      } else if (phase === "air") {
        vy += G * dt; fy += vy * dt; x = clampX(x + vx * dt);
        play(vy < -60 ? "up" : "fall");
        if (fy >= ground()) {
          fy = ground(); vy = 0; vx = 0; phase = "land"; stateT = 0; stateDur = 0.15; play("land");
          if (jump.after === "chase" && mouse.interested) { /* fallthrough below */ }
        }
      } else if (phase === "land" && stateT >= stateDur) {
        jump.after === "chase" && mouse.interested && performance.now() - mouse.last < 2500 ? startChase() : startIdle();
      }
      return;
    }
    if (state === "drag") return;
    if (state === "drop") {
      vy += G * dt; fy += vy * dt;
      if (fy >= ground()) { fy = ground(); vy = 0; phase = "land"; set("land", .18); play("land"); }
      return;
    }
    if (state === "land") { if (stateT >= stateDur) startIdle(); return; }

    // mouse interest / chasing (only when not asleep)
    const mouseActive = performance.now() - mouse.last < 2500;
    if (enabled && mouse.interested && mouseActive && !["sleep", "sleepSit", "chase", "stretch"].includes(state)
        && chaseCool <= 0 && mouse.seen) {
      startChase(); return;
    }
    chaseCool -= dt;

    switch (state) {
      case "idle":
        if (stateT >= stateDur) pickNext();
        break;
      case "walk": case "run": {
        const d = target - x;
        if (Math.abs(d) < 4 || stateT > stateDur) { startIdle(); break; }
        dir = d > 0 ? 1 : -1; x = clampX(x + dir * speed * dt);
        break;
      }
      case "sit":
        if (stateT >= stateDur) { chain === "sleep" ? (chain = "", startSleep()) : startIdle(); }
        break;
      case "sleepSit":
        if (stateT >= stateDur) { set("sleep", 999); play("sleep"); sleepAge = 0; }
        break;
      case "sleep": {
        sleepAge += dt;
        const near = mouse.seen && Math.hypot(mouse.x - (x + W / 2), mouse.y - (fy - H / 2)) < 150 && mouseActive;
        if (near || (idleFor < 2 && sleepAge > 8) || sleepAge > rnd(90, 150)) wake();
        break;
      }
      case "play": case "stretch":
        if (stateT >= stateDur) startIdle();
        break;
      case "chase": {
        if (!mouseActive && reached > 1.2) { mouse.interested = false; chaseCool = 6; startPlay(); break; }
        if (!mouseActive && stateT > 6) { mouse.interested = false; chaseCool = 6; startIdle(); break; }
        const cx = x + W / 2, dx = mouse.x - cx;
        const above = (fy - H) - mouse.y;         // how far above her head the cursor is
        const stopAt = 95;                         // stay beside the cursor, never under it
        if (Math.abs(dx) > stopAt) {
          dir = dx > 0 ? 1 : -1;
          const sp = Math.abs(dx) > 380 ? 240 : 120;
          play(sp > 200 ? "run" : "walk");
          x = clampX(x + dir * sp * dt); reached = 0;
        } else {
          dir = dx > 0 ? 1 : -1; reached += dt; play("idle");
        }
        if (above > 30 && Math.abs(dx) < 300 && onGround() && stateT > .4)
          jump(Math.min(260, above + 40), "chase");
        break;
      }
    }
  }

  // ---------- render ----------
  function render(dt) {
    animT += dt;
    const n = anim.f.length;
    let i = Math.floor(animT * anim.fps);
    i = anim.loop ? i % n : Math.min(i, n - 1);
    const col = anim.f[i];
    pet.style.backgroundPosition = `${-col * W}px ${-anim.row * H}px`;
    const flip = anim.flip && dir < 0 ? -1 : 1;
    pet.style.transform = `translate(${Math.round(x)}px,${Math.round(fy - H)}px) scaleX(${flip})`;
  }

  let last = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
    if (enabled) { update(dt); render(dt); }
    requestAnimationFrame(frame);
  }

  // ---------- hearts + click reaction ----------
  function hearts(n = 5) {
    for (let k = 0; k < n; k++) {
      const h = document.createElement("div");
      h.className = "heart"; h.textContent = ["❤️", "💖", "✨", "💛"][k % 4];
      h.style.left = x + W / 2 + rnd(-24, 24) + "px"; h.style.top = fy - H + rnd(-4, 20) + "px";
      h.style.setProperty("--dx", rnd(-30, 30) + "px");
      h.style.animationDelay = k * 70 + "ms";
      root.appendChild(h); setTimeout(() => h.remove(), 1300);
    }
  }
  function react() {
    const now = performance.now();
    clicks = clicks.filter(t => now - t < 1500); clicks.push(now);
    lastActivity = now; mouse.interested = false; chain = "";
    hearts(clicks.length >= 3 ? 9 : 5);
    if (state === "sleep" || state === "sleepSit") { set("stretch", 2.0); play("stretch"); return; }
    if (clicks.length >= 3) { startPlay(); stateDur = 2.4; return; }   // many clicks: she gets excited
    if (onGround() && state !== "jump") jump(rnd(120, 190), "idle");
    else startPlay();
  }

  // ---------- pointer: click vs drag ----------
  let down = null;
  pet.addEventListener("pointerdown", e => {
    pet.setPointerCapture(e.pointerId);
    down = { px: e.clientX, py: e.clientY, ox: e.clientX - x, oy: e.clientY - (fy - H), moved: false };
    e.preventDefault(); e.stopPropagation();
  });
  pet.addEventListener("pointermove", e => {
    if (!down) return;
    if (!down.moved && Math.hypot(e.clientX - down.px, e.clientY - down.py) > 6) {
      down.moved = true; set("drag", 999); play("fall"); pet.classList.add("drag"); vx = vy = 0;
    }
    if (down.moved) {
      x = clampX(e.clientX - down.ox);
      fy = Math.max(H, Math.min(ground(), e.clientY - down.oy + H));
    }
    e.stopPropagation();
  });
  pet.addEventListener("pointerup", e => {
    pet.classList.remove("drag");
    if (down && down.moved) {            // dropped: fall back to the shelf
      state = "drop"; vy = 0; lastActivity = performance.now();
      if (onGround()) startIdle();
    } else if (down) react();
    down = null; e.stopPropagation();
  });
  pet.addEventListener("contextmenu", e => e.stopPropagation());

  // ---------- global listeners (passive, never block the page) ----------
  addEventListener("mousemove", e => {
    const now = performance.now();
    if (now - mouse.last > 3000) mouse.interested = Math.random() < 0.45;   // sometimes she notices, sometimes not
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.last = now; mouse.seen = true; lastActivity = now;
  }, { passive: true, capture: true });
  addEventListener("keydown", () => { lastActivity = performance.now(); }, { passive: true, capture: true });
  addEventListener("resize", () => { x = clampX(x); if (state !== "jump" && state !== "drag") fy = ground(); }, { passive: true });
  document.addEventListener("visibilitychange", () => { last = performance.now(); });

  // ---------- on/off from the toolbar button ----------
  function apply(v) { enabled = v !== false; host.style.display = enabled ? "" : "none"; }
  chrome.storage.local.get("enabled", r => apply(r.enabled));
  chrome.storage.onChanged.addListener(c => { if (c.enabled) apply(c.enabled.newValue); });

  play("idle"); render(0); requestAnimationFrame(frame);
})();
