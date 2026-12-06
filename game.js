/* Налёт — simulation. World scrolls, bombs fly ahead of the plane. */
(function (root) {
  "use strict";

  const W = 960;
  const H = 540;
  const PLANE_X = 196;
  const GRAV = 172;
  const TOSS = 132;
  const HEAVY_TOSS = 74;
  const SPEED_MIN = 138;
  const SPEED_MAX = 268;
  const LIGHT_R = 50;
  const HEAVY_R = 94;
  const TREE = 88;
  const PERIOD = 3600;
  const WATER_A = 2780;
  const WATER_B = 3480;

  const KIND = {
    barrel: { hp: 1, score: 100, hitR: 16, chain: 74, refill: 0, vx: 0 },
    fuel: { hp: 1, score: 160, hitR: 18, chain: 86, refill: 44, vx: 0 },
    truck: { hp: 1, score: 210, hitR: 22, chain: 0, refill: 0, vx: -34 },
    tank: { hp: 2, score: 380, hitR: 24, chain: 0, refill: 0, vx: -15 },
    aa: { hp: 2, score: 500, hitR: 18, chain: 0, refill: 0, vx: 0 },
    bunker: { hp: 3, score: 680, hitR: 28, chain: 0, refill: 0, vx: 0 },
    train: { hp: 2, score: 300, hitR: 20, chain: 0, refill: 0, vx: -108 },
    ship: { hp: 3, score: 920, hitR: 34, chain: 0, refill: 0, vx: -20 },
  };

  const WAVE_COPY = [
    { name: "Учебный вылет", line: "Пробел — бомба. Дуга показывает точку падения." },
    { name: "Колонна снабжения", line: "Цистерны заправляют бак. Не пропускай их." },
    { name: "Танковый клин", line: "Танку мало одной лёгкой. Shift — тяжёлая бомба." },
    { name: "Позиции ПВО", line: "Зенитка мигает перед выстрелом. Меняй высоту." },
    { name: "Железнодорожный узел", line: "Вагоны быстрые — целься по дуге с упреждением." },
    { name: "Встречный бой", line: "Истребители справа. Низких можно задеть взрывом." },
    { name: "Порт", line: "В бухте корабли. Бей по корпусу." },
    { name: "Глубокий рейд", line: "Плотнее огонь. Береги бак и не цепляй холмы." },
  ];

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function mod(x, n) {
    return ((x % n) + n) % n;
  }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function hash32(n) {
    n = n | 0;
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return (n ^ (n >>> 16)) >>> 0;
  }
  function treeSlot(i) {
    const h = hash32(i + 17);
    return {
      i: i,
      x: i * TREE + (h % 36),
      skip: hash32(i + 3) % 4 === 0,
      h: 18 + (hash32(i + 9) % 28),
      variant: hash32(i + 5) % 3,
    };
  }
  function waterBlend(worldX) {
    const m = mod(worldX, PERIOD);
    if (m < WATER_A || m > WATER_B) return 0;
    const depth = Math.min(m - WATER_A, WATER_B - m);
    return smoothstep(0, 70, depth);
  }
  function landY(x) {
    return (
      436 +
      Math.sin(x * 0.00275) * 24 +
      Math.sin(x * 0.0074 + 1.15) * 13 +
      Math.sin(x * 0.0162 + 0.4) * 5
    );
  }
  function waterLine(x) {
    return 470 + Math.sin(x * 0.02) * 1.3;
  }
  function surfaceY(x) {
    const w = waterBlend(x);
    if (w <= 0) return landY(x);
    if (w >= 1) return waterLine(x);
    return landY(x) * (1 - w) + waterLine(x) * w;
  }

  function createGame(bestScore) {
    const keys = {
      up: false,
      down: false,
      left: false,
      right: false,
      bomb: false,
      aim: false,
      aimY: 180,
    };
    let heavyEdge = false;
    const S = {
      mode: "title",
      best: bestScore || 0,
      newBest: false,
    };

    function planeX() {
      return S.cam + PLANE_X;
    }
    function anchorY(t) {
      return surfaceY(t.x) - (t.kind === "ship" ? 2 : 8);
    }
    function bombSpawn(heavy, o) {
      const p = S.plane;
      const y = o && o.y != null ? o.y : p.y;
      const speed = o && o.speed != null ? o.speed : p.speed;
      const vy = o && o.vy != null ? o.vy : p.vy;
      return {
        x: planeX() - 2,
        y: y + 13,
        vx: speed + (heavy ? HEAVY_TOSS : TOSS),
        vy: 32 + vy * 0.35,
        heavy: !!heavy,
        dead: false,
        life: 5.6,
      };
    }
    function simulateArc(spawn) {
      let x = spawn.x;
      let y = spawn.y;
      let vx = spawn.vx;
      let vy = spawn.vy;
      const pts = [];
      const step = 1 / 60;
      for (let i = 0; i < 260; i++) {
        vy += GRAV * step;
        vx += S.wind * step;
        x += vx * step;
        y += vy * step;
        if (y >= surfaceY(x)) {
          pts.push({ x: x, y: surfaceY(x), hit: true });
          return pts;
        }
        if (i % 3 === 0) pts.push({ x: x, y: y, hit: false });
      }
      return pts;
    }
    function predict(heavy) {
      return simulateArc(bombSpawn(!!heavy));
    }
    function impactOf(y, speed, vy, heavy) {
      const pts = simulateArc(bombSpawn(!!heavy, { y: y, speed: speed, vy: vy }));
      for (let i = pts.length - 1; i >= 0; i--) if (pts[i].hit) return pts[i];
      return null;
    }

    function popup(x, y, text, color) {
      S.popups.push({ x: x, y: y, text: text, color: color, life: 0.95, max: 0.95 });
      if (S.popups.length > 22) S.popups.shift();
    }
    function pushParticle(p) {
      S.particles.push(p);
      if (S.particles.length > 460) S.particles.splice(0, S.particles.length - 460);
    }
    function sparkle(x, y) {
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 30 + Math.random() * 70;
        pushParticle({
          kind: "spark",
          x: x,
          y: y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 20,
          life: 0.18 + Math.random() * 0.16,
          max: 0.34,
          r: 1.4 + Math.random() * 1.6,
          tone: 0.4 + Math.random() * 0.6,
        });
      }
    }
    function puff(x, y, water, big) {
      const sparks = big ? 22 : 14;
      for (let i = 0; i < sparks; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 40 + Math.random() * (big ? 230 : 150);
        pushParticle({
          kind: water ? "splash" : "spark",
          x: x,
          y: y,
          vx: Math.cos(a) * sp * (water ? 0.55 : 1),
          vy: Math.sin(a) * sp * (water ? 0.45 : 1) - (water ? 80 : 40),
          life: 0.28 + Math.random() * 0.32,
          max: 0.6,
          r: water ? 2 + Math.random() * 2 : 1.6 + Math.random() * 2.4,
          tone: Math.random(),
        });
      }
      const smokes = big ? 8 : 5;
      for (let i = 0; i < smokes; i++) {
        pushParticle({
          kind: "smoke",
          x: x + (Math.random() - 0.5) * 16,
          y: y + (Math.random() - 0.5) * 8,
          vx: (Math.random() - 0.5) * 36,
          vy: -16 - Math.random() * 28,
          life: 0.55 + Math.random() * 0.45,
          max: 1,
          r: 7 + Math.random() * (big ? 12 : 8),
          tone: Math.random(),
        });
      }
      if (!water) {
        for (let i = 0; i < (big ? 8 : 5); i++) {
          const a = -Math.PI * (0.15 + Math.random() * 0.7);
          const sp = 60 + Math.random() * 160;
          pushParticle({
            kind: "debris",
            x: x,
            y: y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            life: 0.45 + Math.random() * 0.35,
            max: 0.8,
            r: 2 + Math.random() * 2.2,
            tone: Math.random(),
          });
        }
      }
    }
    function visualBoom(x, y, big) {
      const life = big ? 0.42 : 0.3;
      S.booms.push({
        x: x,
        y: y,
        radius: big ? 78 : 48,
        water: false,
        big: !!big,
        life: life,
        max: life,
      });
      puff(x, y, false, big);
    }
    function addCrater(x, big) {
      S.craters.push({ x: x, r: big ? 26 + Math.random() * 10 : 14 + Math.random() * 8 });
      if (S.craters.length > 48) S.craters.shift();
    }
    function burnAround(x, radius) {
      const i0 = Math.floor((x - radius) / TREE) - 1;
      const i1 = Math.floor((x + radius) / TREE) + 1;
      for (let i = i0; i <= i1; i++) {
        const slot = treeSlot(i);
        if (Math.abs(slot.x - x) <= radius) S.burned.add(i);
      }
    }
    function award(points, x, y) {
      if (S.comboT > 0) S.combo += 1;
      else S.combo = 1;
      S.comboT = 2.55;
      const mult = Math.min(3, 1 + (S.combo - 1) * 0.25);
      const gained = Math.round(points * mult);
      S.score += gained;
      popup(x, y - 34, "+" + gained, "#ffe566");
      if (S.combo === 5) popup(x, y - 60, "СЕРИЯ", "#ff9a3c");
      if (S.combo === 9) popup(x, y - 60, "КОВЁР", "#ff5a3c");
    }
    function affectFighters(x, y, radius, dmg) {
      for (const f of S.fighters) {
        if (f.dead) continue;
        const dx = f.x - x;
        const dy = f.y - y;
        if (dx * dx + dy * dy > (radius + f.hitR) * (radius + f.hitR)) continue;
        f.hp -= dmg;
        f.flash = 0.16;
        if (f.hp <= 0) {
          f.dead = true;
          S.destroyed += 1;
          award(420, f.x, f.y);
          S.events.push({ type: "air" });
          visualBoom(f.x, f.y, false);
        }
      }
    }
    function blast(x, y, radius, dmg) {
      const queue = [{ x: x, y: y, radius: radius, dmg: dmg, gen: 0 }];
      let guard = 0;
      while (queue.length && guard++ < 28) {
        const e = queue.shift();
        affectFighters(e.x, e.y, e.radius, e.dmg);
        for (const t of S.targets) {
          if (t.dead) continue;
          const ty = anchorY(t);
          const dx = t.x - e.x;
          const dy = ty - e.y;
          const reach = e.radius + t.hitR;
          if (dx * dx + dy * dy > reach * reach) continue;
          t.hp -= e.dmg;
          t.flash = 0.2;
          if (t.hp > 0) {
            sparkle(t.x, ty);
            S.events.push({ type: "ping" });
            continue;
          }
          t.dead = true;
          S.destroyed += 1;
          if (t.wave === S.wave && !S.cleared) S.waveKills += 1;
          if (t.refill) {
            const before = S.plane.fuel;
            S.plane.fuel = Math.min(100, S.plane.fuel + t.refill);
            if (S.plane.fuel > before) {
              popup(t.x, ty - 52, "ТОПЛИВО", "#b6ff8a");
              S.events.push({ type: "fuel" });
            }
          }
          award(t.score, t.x, ty);
          S.events.push({ type: "kill", kind: t.kind });
          if (t.chain && e.gen < 3) {
            queue.push({ x: t.x, y: ty, radius: t.chain, dmg: 1, gen: e.gen + 1 });
            visualBoom(t.x, ty, false);
            addCrater(t.x, false);
            burnAround(t.x, t.chain * 0.7);
            S.shake = Math.min(16, S.shake + 3.2);
            S.events.push({ type: "boom", big: false });
          }
        }
      }
    }
    function detonate(b, air) {
      const water = !air && waterBlend(b.x) > 0.62;
      const radius = (b.heavy ? HEAVY_R : LIGHT_R) * (water ? 0.8 : 1);
      const dmg = b.heavy ? 3 : 1;
      const y = air ? b.y : surfaceY(b.x);
      b.dead = true;
      const life = b.heavy ? 0.48 : 0.32;
      S.booms.push({
        x: b.x,
        y: y,
        radius: radius,
        water: water,
        big: !!b.heavy,
        life: life,
        max: life,
      });
      puff(b.x, y, water, !!b.heavy);
      if (!water && !air) addCrater(b.x, !!b.heavy);
      if (!water) burnAround(b.x, radius * 0.65);
      blast(b.x, y, radius, dmg);
      S.shake = Math.min(16, S.shake + (b.heavy ? 8 : 4.4));
      S.events.push({ type: water ? "splash" : "boom", big: !!b.heavy });
    }
    function damagePlayer() {
      if (S.mode !== "playing") return true;
      if (S.plane.invuln > 0) return false;
      const p = S.plane;
      p.lives -= 1;
      S.flash = 0.5;
      S.shake = Math.max(S.shake, 12);
      visualBoom(planeX(), p.y, true);
      S.events.push({ type: "playerHit" });
      if (p.lives <= 0) {
        S.mode = "over";
        if (S.score > S.best) {
          S.best = S.score;
          S.newBest = true;
          S.events.push({ type: "best", score: S.best });
        }
        S.events.push({ type: "gameover" });
        return true;
      }
      p.invuln = 2.2;
      p.fuel = Math.max(p.fuel, 36);
      p.vy = -90;
      p.y = Math.min(p.y, surfaceY(planeX()) - 120);
      if (p.y < 110) p.y = 110;
      popup(planeX() + 10, p.y - 26, "ПОДБИТ", "#ffd2c8");
      return false;
    }
    function tryDrop(heavy) {
      if (S.mode !== "playing") return;
      if (heavy) {
        if (S.heavyCool > 0) return;
        S.heavyCool = 0.92;
        S.cool = Math.max(S.cool, 0.26);
      } else if (S.cool > 0) return;
      else S.cool = 0.2;
      S.bombs.push(bombSpawn(heavy));
      S.events.push({ type: "drop", heavy: !!heavy });
    }
    function makeTarget(kind, x, wave) {
      const spec = KIND[kind];
      let hp = spec.hp;
      if (wave >= 10 && (kind === "bunker" || kind === "ship" || kind === "tank")) hp += 1;
      const vx =
        spec.vx === 0 ? 0 : spec.vx * (kind === "train" ? 1 : 0.86 + Math.random() * 0.28);
      return {
        kind: kind,
        x: x,
        hp: hp,
        maxHp: hp,
        hitR: spec.hitR,
        score: spec.score,
        chain: spec.chain,
        refill: spec.refill,
        vx: vx,
        wave: wave,
        dead: false,
        flash: 0,
        gunT: 0.7 + Math.random() * 1.3,
        telegraph: 0,
        muzzle: 0,
        aim: -1.2,
        loco: false,
      };
    }
    function seekLand(x) {
      let guard = 0;
      while (guard++ < 36) {
        const wet = waterBlend(x);
        const slope = Math.abs(surfaceY(x + 20) - surfaceY(x - 20));
        if (wet < 0.16 && slope < 18) return x;
        x += 46;
      }
      return x;
    }
    function waveMeta(wave) {
      if (wave <= WAVE_COPY.length) return WAVE_COPY[wave - 1];
      return { name: "Заход " + wave, line: "Держи серию и не садись без топлива." };
    }
    function pickKind(wave) {
      const bag = ["barrel", "fuel", "truck"];
      if (wave >= 2) bag.push("truck", "barrel", "fuel");
      if (wave >= 3) bag.push("tank", "tank", "truck");
      if (wave >= 4) bag.push("aa", "aa", "bunker");
      if (wave >= 5) bag.push("train", "train", "tank");
      if (wave >= 6) bag.push("aa", "bunker", "truck");
      if (wave >= 8) bag.push("tank", "aa", "bunker", "train");
      return bag[(Math.random() * bag.length) | 0];
    }
    function planAt(cam) {
      const saved = S.cam;
      S.cam = cam;
      const speed = S.plane.speed;
      const ys = [170, 150, 192, 134, 210, 118, 228];
      let found = null;
      for (let i = 0; i < ys.length; i++) {
        const y = ys[i];
        const hit = impactOf(y, speed, 0, false);
        if (!hit) continue;
        const sx = hit.x - cam;
        if (sx < 370 || sx > 850) continue;
        if (waterBlend(hit.x) > 0.08) continue;
        if (Math.abs(surfaceY(hit.x + 24) - surfaceY(hit.x - 24)) > 15) continue;
        let wet = 0;
        for (let d = 0; d <= 1900; d += 130) if (waterBlend(hit.x + d) > 0.45) wet++;
        if (wet > 1) continue;
        found = { cam: cam, y: y, x: hit.x };
        break;
      }
      S.cam = saved;
      return found;
    }
    function findHome() {
      for (let cam = 160; cam < 28000; cam += 70) {
        const plan = planAt(cam);
        if (plan) return plan;
      }
      S.cam = 160;
      const hit = impactOf(170, S.plane.speed, 0, false);
      return { cam: 160, y: 170, x: hit ? hit.x : 760 };
    }
    function beginWave() {
      S.wave += 1;
      const meta = waveMeta(S.wave);
      S.waveName = meta.name;
      S.waveLine = meta.line;
      S.bannerTitle = "ВОЛНА " + S.wave;
      S.bannerSub = meta.name;
      S.wind = S.wave === 1 ? 0 : (Math.random() * 2 - 1) * (8 + S.wave * 1.4);
      S.waveKills = 0;
      S.cleared = false;
      S.nextIn = 0;
      if (S.wave >= 6) S.fighterT = 2.4;
      const made = [];
      if (S.wave === 1 && S.opening) {
        let x = S.opening.x;
        made.push(makeTarget("barrel", x, 1));
        const script = [
          ["truck", 400],
          ["fuel", 370],
          ["barrel", 350],
          ["barrel", 76],
          ["truck", 430],
          ["fuel", 390],
          ["barrel", 360],
        ];
        for (let i = 0; i < script.length; i++) {
          x += script[i][1];
          const px = seekLand(x);
          made.push(makeTarget(script[i][0], px, 1));
          x = px;
        }
        S.waveEnd = x + 640;
      } else {
        let x = planeX() + 280;
        const end = planeX() + 2000 + S.wave * 340;
        let sinceFuel = 0;
        let guard = 0;
        while (x < end && made.length < 14 && guard++ < 40) {
          if (waterBlend(x) > 0.72) {
            if (S.wave >= 7) {
              const ship = makeTarget("ship", x, S.wave);
              made.push(ship);
              sinceFuel += 420;
            }
            x += 300;
            continue;
          }
          if (waterBlend(x) > 0.22) {
            x += 70;
            continue;
          }
          let kind = pickKind(S.wave);
          if (sinceFuel > 1100) kind = "fuel";
          if (kind === "train") {
            const base = seekLand(x);
            const shared = -96 - Math.min(48, S.wave * 4);
            const cars = S.wave >= 8 ? 4 : 3;
            for (let c = 0; c < cars; c++) {
              const car = makeTarget("train", base + c * 56, S.wave);
              car.vx = shared;
              car.loco = c === 0;
              made.push(car);
            }
            x = base + cars * 56 + 240;
            sinceFuel += 400;
            continue;
          }
          const px = seekLand(x);
          made.push(makeTarget(kind, px, S.wave));
          const gap =
            kind === "bunker" || kind === "ship"
              ? 430 + Math.random() * 80
              : kind === "tank" || kind === "aa"
                ? 360 + Math.random() * 80
                : 280 + Math.random() * 90;
          sinceFuel = kind === "fuel" ? 0 : sinceFuel + gap;
          x = px + gap;
        }
        S.waveEnd = Math.max(end, x);
      }
      if (!made.length) {
        made.push(makeTarget("fuel", seekLand(planeX() + 420), S.wave));
        S.waveEnd = planeX() + 1200;
      }
      for (let i = 0; i < made.length; i++) S.targets.push(made[i]);
      S.quota = Math.max(1, Math.ceil(made.length * 0.6));
      if (S.mode === "playing") S.bannerT = 3.15;
      S.events.push({ type: "wave", wave: S.wave });
    }
    function succeedWave() {
      S.cleared = true;
      const bonus = 480 + S.wave * 130;
      S.score += bonus;
      S.bannerTitle = "ЗАЧИЩЕНО";
      S.bannerSub = "+" + bonus;
      S.bannerT = 2.3;
      S.nextIn = 1.15;
      popup(planeX() + 220, 120, "+" + bonus, "#ffe566");
      S.events.push({ type: "clear" });
    }
    function failWave() {
      S.cleared = true;
      S.bannerTitle = "ДАЛЬШЕ ПО КУРСУ";
      S.bannerSub = S.waveKills + " из " + S.quota;
      S.bannerT = 2.15;
      S.nextIn = 1.05;
      S.events.push({ type: "waveMiss" });
    }
    function spawnFighter() {
      const ahead = planeX() + W + 30;
      const ground = surfaceY(ahead);
      const low = Math.random() < 0.5;
      const originY = low ? ground - 86 : 78 + Math.random() * 170;
      S.fighters.push({
        x: ahead,
        y: originY,
        originY: originY,
        vx: -(158 + Math.min(90, S.wave * 8)),
        phase: Math.random() * 6.2,
        amp: low ? 10 + Math.random() * 14 : 16 + Math.random() * 34,
        hp: 1,
        hitR: 16,
        dead: false,
        flash: 0,
        low: low,
      });
    }
    function fireFlak(t) {
      if (S.flak.length > 14) return;
      const originX = t.x;
      const originY = anchorY(t) - 20;
      const tx = planeX() + S.plane.speed * 0.22;
      const ty = S.plane.y + S.plane.vy * 0.18;
      let ang = Math.atan2(ty - originY, tx - originX);
      ang += (Math.random() - 0.5) * 0.14;
      const sp = 148 + Math.min(78, S.wave * 6);
      S.flak.push({
        x: originX,
        y: originY,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        life: 2.35,
      });
      t.muzzle = 0.12;
      t.aim = ang;
      S.events.push({ type: "flak" });
    }
    function updateBombs(dt) {
      for (const b of S.bombs) {
        if (b.dead) continue;
        b.vy += GRAV * dt;
        b.vx += S.wind * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        let air = false;
        for (const f of S.fighters) {
          if (f.dead) continue;
          const dx = f.x - b.x;
          const dy = f.y - b.y;
          if (dx * dx + dy * dy <= (13 + f.hitR) * (13 + f.hitR)) {
            air = true;
            break;
          }
        }
        if (air) {
          detonate(b, true);
          continue;
        }
        if (b.life <= 0 || b.y >= surfaceY(b.x)) {
          b.y = Math.min(b.y, surfaceY(b.x));
          detonate(b, false);
        }
      }
      S.bombs = S.bombs.filter((b) => !b.dead);
    }
    function updateTargets(dt) {
      for (const t of S.targets) {
        if (t.dead) continue;
        if (t.flash > 0) t.flash -= dt;
        if (t.muzzle > 0) t.muzzle -= dt;
        if (t.vx) {
          const dir = Math.sign(t.vx) || -1;
          const ahead = t.x + dir * 28;
          if (t.kind === "ship") {
            if (waterBlend(ahead) < 0.55) t.vx *= -1;
          } else if (waterBlend(ahead) > 0.42) t.vx *= -1;
          t.x += t.vx * dt;
        }
        if (t.kind === "aa") {
          const dx = planeX() - t.x;
          const dy = S.plane.y - (anchorY(t) - 16);
          t.aim = Math.atan2(dy, dx);
          if (t.telegraph > 0) {
            t.telegraph -= dt;
            if (t.telegraph <= 0) fireFlak(t);
          } else {
            t.gunT -= dt;
            if (t.gunT <= 0 && dx > -20 && dx < 760 && S.plane.y < anchorY(t)) {
              t.telegraph = 0.4;
              t.gunT = Math.max(0.52, 2.15 - S.wave * 0.1);
            }
          }
        }
      }
    }
    function updateFlak(dt) {
      for (const f of S.flak) {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.life -= dt;
        if (f.life <= 0 || f.y >= surfaceY(f.x)) {
          f.life = 0;
          sparkle(f.x, Math.min(f.y, surfaceY(f.x)));
          continue;
        }
        const dx = f.x - planeX();
        const dy = f.y - S.plane.y;
        if (dx * dx + dy * dy < 15 * 15) {
          f.life = 0;
          if (damagePlayer()) return true;
        }
      }
      S.flak = S.flak.filter((f) => f.life > 0 && f.x > S.cam - 80 && f.y > -40 && f.y < H + 40);
      return false;
    }
    function updateFighters(dt) {
      if (S.wave >= 6) {
        S.fighterT -= dt;
        const alive = S.fighters.filter((f) => !f.dead).length;
        if (S.fighterT <= 0 && alive < 3) {
          spawnFighter();
          S.fighterT = Math.max(1.25, 4.6 - S.wave * 0.18);
        }
      }
      for (const f of S.fighters) {
        if (f.dead) continue;
        if (f.flash > 0) f.flash -= dt;
        f.phase += dt * 1.8;
        f.x += f.vx * dt;
        f.y = f.originY + Math.sin(f.phase) * f.amp;
        const ceil = surfaceY(f.x) - 46;
        if (f.y > ceil) f.y = ceil;
        const dx = f.x - planeX();
        const dy = f.y - S.plane.y;
        if (dx * dx + dy * dy < 30 * 30) {
          if (damagePlayer()) return true;
        }
      }
      S.fighters = S.fighters.filter((f) => !f.dead && f.x > S.cam - 120);
      return false;
    }
    function updateWaves(dt) {
      if (S.nextIn > 0) {
        S.nextIn -= dt;
        if (S.nextIn <= 0) beginWave();
        return;
      }
      if (S.cleared) return;
      if (S.waveKills >= S.quota) succeedWave();
      else if (planeX() > S.waveEnd + 160) failWave();
    }
    function tick(dt) {
      const p = S.plane;
      if (keys.left) p.throttle -= dt * 0.62;
      if (keys.right) p.throttle += dt * 0.62;
      p.throttle = clamp(p.throttle, 0, 1);
      const keyV = (keys.up ? -1 : 0) + (keys.down ? 1 : 0);
      if (keyV !== 0) {
        const power = p.fuel > 0 ? 1 : 0.26;
        p.vy += keyV * 860 * power * dt;
        p.vy = clamp(p.vy, -270, 270);
        p.y += p.vy * dt;
      } else if (keys.aim) {
        const floor = surfaceY(planeX()) - 36;
        const target = clamp(keys.aimY, 104, Math.max(106, floor));
        const dy = target - p.y;
        p.y += dy * Math.min(1, dt * 7.2);
        p.vy = dy * 2.5;
      } else {
        p.vy *= Math.exp(-3.1 * dt);
        p.y += p.vy * dt;
      }
      let speed = SPEED_MIN + p.throttle * (SPEED_MAX - SPEED_MIN);
      if (p.fuel <= 0) speed = Math.min(speed, 102);
      p.speed += (speed - p.speed) * Math.min(1, dt * 2.4);
      p.fuel = Math.max(0, p.fuel - (1.28 + p.throttle * 1.22) * dt);
      S.cam += p.speed * dt;
      p.prop += dt * (11 + p.speed * 0.035);
      if (p.invuln > 0) p.invuln -= dt;
      const floor = surfaceY(planeX()) - 26;
      if (p.y < 104) {
        p.y = 104;
        if (p.vy < 0) p.vy = 0;
      }
      if (p.y > floor) {
        if (p.invuln <= 0 && damagePlayer()) return true;
        p.y = Math.min(floor - 72, 160);
        if (p.y > floor - 20) p.y = 120;
        p.vy = -50;
      }
      if (heavyEdge) {
        heavyEdge = false;
        tryDrop(true);
      }
      if (keys.bomb) tryDrop(false);
      if (S.cool > 0) S.cool -= dt;
      if (S.heavyCool > 0) S.heavyCool -= dt;
      updateBombs(dt);
      updateTargets(dt);
      if (updateFlak(dt)) return true;
      if (updateFighters(dt)) return true;
      updateWaves(dt);
      S.exhaust += dt;
      const exhaustEvery = p.fuel > 0 ? 0.07 : 0.12;
      if (S.exhaust >= exhaustEvery) {
        S.exhaust = 0;
        pushParticle({
          kind: p.fuel > 0 ? "smoke" : "spark",
          x: planeX() - 48,
          y: p.y + 6,
          vx: -26 - Math.random() * 20,
          vy: (Math.random() - 0.4) * 16,
          life: p.fuel > 0 ? 0.42 : 0.22,
          max: 0.5,
          r: p.fuel > 0 ? 4.5 : 1.8,
          tone: p.fuel > 0 ? 0.2 : 0.8,
        });
      }
      const left = S.cam - 90;
      S.targets = S.targets.filter((t) => !t.dead && t.x > left);
      return S.mode !== "playing";
    }
    function updateFx(dt) {
      S.shake = Math.max(0, S.shake - dt * 24);
      S.flash = Math.max(0, S.flash - dt * 1.35);
      if (S.bannerT > 0) S.bannerT -= dt;
      if (S.mode === "playing" && S.hintT > 0) S.hintT -= dt;
      if (S.comboT > 0) {
        S.comboT -= dt;
        if (S.comboT <= 0) S.combo = 0;
      }
      for (const b of S.booms) b.life -= dt;
      S.booms = S.booms.filter((b) => b.life > 0);
      for (const p of S.particles) {
        if (p.kind === "debris") p.vy += 640 * dt;
        else if (p.kind === "smoke") {
          p.vy -= 16 * dt;
          p.r += dt * 9;
        } else if (p.kind === "splash") p.vy += 220 * dt;
        else p.vy += 70 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
      }
      S.particles = S.particles.filter((p) => p.life > 0 && p.x > S.cam - 80);
      for (const p of S.popups) {
        p.y -= 30 * dt;
        p.life -= dt;
      }
      S.popups = S.popups.filter((p) => p.life > 0);
    }
    function freshPlane() {
      const throttle = 0.4;
      return {
        y: 170,
        vy: 0,
        throttle: throttle,
        speed: SPEED_MIN + throttle * (SPEED_MAX - SPEED_MIN),
        fuel: 100,
        lives: 3,
        invuln: 0,
        prop: 0,
      };
    }
    function boot(play) {
      heavyEdge = false;
      keys.bomb = false;
      S.mode = play ? "playing" : "title";
      S.score = 0;
      S.destroyed = 0;
      S.combo = 0;
      S.comboT = 0;
      S.wave = 0;
      S.waveKills = 0;
      S.quota = 1;
      S.cleared = false;
      S.nextIn = 0;
      S.bannerT = 0;
      S.bannerTitle = "";
      S.bannerSub = "";
      S.hintT = 0;
      S.flash = 0;
      S.shake = 0;
      S.cool = 0;
      S.heavyCool = 0;
      S.wind = 0;
      S.newBest = false;
      S.bombs = [];
      S.flak = [];
      S.fighters = [];
      S.targets = [];
      S.particles = [];
      S.popups = [];
      S.booms = [];
      S.craters = [];
      S.burned = new Set();
      S.events = [];
      S.acc = 0;
      S.exhaust = 0;
      S.fighterT = 3;
      S.time = 0;
      S.cam = 0;
      S.plane = freshPlane();
      S.opening = findHome();
      S.cam = S.opening.cam;
      S.plane.y = S.opening.y;
      S.wind = 0;
      beginWave();
      if (play) {
        S.bannerT = 3.3;
        S.hintT = 11;
        S.plane.invuln = 0.35;
      } else {
        S.bannerT = 0;
      }
    }
    function start() {
      if (S.mode === "title") {
        S.mode = "playing";
        S.bannerT = 3.5;
        S.hintT = 12;
        S.plane.invuln = 0.28;
        S.events.push({ type: "engine" });
        return;
      }
      boot(true);
      S.events.push({ type: "engine" });
    }
    function update(dt) {
      if (S.mode !== "playing" && S.mode !== "over") return;
      S.time += dt;
      const step = 1 / 60;
      S.acc += dt;
      if (S.acc > 0.18) S.acc = 0.18;
      let steps = 0;
      while (S.acc >= step && steps++ < 6) {
        S.acc -= step;
        if (S.mode === "playing") {
          const dead = tick(step);
          updateFx(step);
          if (dead) break;
        } else updateFx(step);
      }
    }
    function input(i) {
      if (!i) return;
      if (i.up != null) keys.up = !!i.up;
      if (i.down != null) keys.down = !!i.down;
      if (i.left != null) keys.left = !!i.left;
      if (i.right != null) keys.right = !!i.right;
      if (i.bomb != null) keys.bomb = !!i.bomb;
      if (i.aim != null) keys.aim = !!i.aim;
      if (i.aimY != null) keys.aimY = i.aimY;
      if (i.heavyPressed) heavyEdge = true;
    }
    function consumeEvents() {
      const ev = S.events;
      S.events = [];
      return ev;
    }
    function snapshot() {
      return {
        mode: S.mode,
        score: S.score,
        lives: S.plane.lives,
        fuel: S.plane.fuel,
        wave: S.wave,
        destroyed: S.destroyed,
        cam: S.cam,
        planeY: S.plane.y,
        planeX: planeX(),
        speed: S.plane.speed,
        wind: S.wind,
        quota: S.quota,
        waveKills: S.waveKills,
        opening: S.opening,
        targets: S.targets
          .filter((t) => !t.dead)
          .map((t) => ({ kind: t.kind, x: +t.x.toFixed(1), hp: t.hp })),
        bombs: S.bombs.length,
      };
    }

    boot(false);
    return {
      S: S,
      input: input,
      update: update,
      start: start,
      consumeEvents: consumeEvents,
      snapshot: snapshot,
      planeX: planeX,
      surfaceY: surfaceY,
      waterBlend: waterBlend,
      anchorY: anchorY,
      predict: predict,
      treeSlot: treeSlot,
    };
  }

  root.RaidGame = {
    createGame: createGame,
    surfaceY: surfaceY,
    waterBlend: waterBlend,
    treeSlot: treeSlot,
    W: W,
    H: H,
    PLANE_X: PLANE_X,
    TREE: TREE,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
