"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const ui = {
  score: document.getElementById("score"),
  best: document.getElementById("best"),
  health: document.getElementById("health"),
  apples: document.getElementById("apples"),
  status: document.getElementById("status"),
  startPanel: document.getElementById("startPanel"),
  gameOverPanel: document.getElementById("gameOverPanel"),
  finalScore: document.getElementById("finalScore"),
};

let W = 0, H = 0, dpr = 1;
let running = false, lastTime = 0, worldTime = 0;
let score = 0, apples = 0, health = 3;
let best = Number(localStorage.getItem("runDoctorBest") || 0);
let speed = 0.34;
let spawnTimer = 0, decorTimer = 0;
let objects = [], decor = [];
let shake = 0, flash = 0;
let statusTimer = 0;
let turbo = 0, doctorPush = 0;
let audio = null;

const player = {
  lane: 1, targetLane: 1, x: 0, y: 0,
  jumpY: 0, jumpV: 0, sliding: 0,
};

const lanes = [-1, 0, 1];
const palette = {
  wall: "#bdeef4", wallDark: "#72cbd6", floor: "#eef8f5",
  blue: "#45aeca", yellow: "#ffcf4a", red: "#ff626e", green: "#63d6a2"
};

ui.best.textContent = best;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);
resize();

function initAudio() {
  if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === "suspended") audio.resume();
}

function tone(freq, duration = .1, type = "sine", volume = .08, slide = 0) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, audio.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), audio.currentTime + duration);
  g.gain.setValueAtTime(volume, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + duration);
}

function laneX(lane, z) {
  const horizon = H * .39;
  const roadBottom = H * .94;
  const y = horizon + (roadBottom - horizon) * z;
  const roadHalfAtY = W * (.09 + .34 * z);
  return W / 2 + lane * roadHalfAtY * .48;
}

function roadPoint(z) {
  return { x: W / 2, y: H * .39 + (H * .55) * z };
}

function reset() {
  running = true;
  worldTime = 0;
  score = 0; apples = 0; health = 3;
  speed = .34; spawnTimer = .7; decorTimer = 0;
  objects = []; decor = [];
  turbo = 0; doctorPush = 0; shake = 0;
  Object.assign(player, { lane: 1, targetLane: 1, jumpY: 0, jumpV: 0, sliding: 0 });
  ui.startPanel.classList.add("hidden");
  ui.gameOverPanel.classList.add("hidden");
  updateHud();
  initAudio();
  tone(420, .12, "square", .06, 160);
  lastTime = performance.now();
  requestAnimationFrame(loop);
}

function endGame() {
  running = false;
  if (score > best) {
    best = score;
    localStorage.setItem("runDoctorBest", best);
  }
  ui.best.textContent = best;
  ui.finalScore.textContent = `Score ${Math.floor(score)} • Best ${best}`;
  ui.gameOverPanel.classList.remove("hidden");
  tone(180, .35, "sawtooth", .07, -100);
}

function updateHud() {
  ui.score.textContent = Math.floor(score);
  ui.health.textContent = "♥".repeat(health) + "♡".repeat(3 - health);
  ui.apples.textContent = apples;
}

function showStatus(text) {
  ui.status.textContent = text;
  ui.status.classList.add("show");
  statusTimer = 1.4;
}

function move(direction) {
  if (!running) return;
  player.targetLane = Math.max(0, Math.min(2, player.targetLane + direction));
  tone(220, .035, "sine", .025);
}

function jump() {
  if (!running || player.jumpY > 1 || player.sliding > 0) return;
  player.jumpV = 820;
  tone(310, .12, "square", .05, 180);
}

function slide() {
  if (!running || player.jumpY > 5) return;
  player.sliding = .72;
  tone(150, .08, "triangle", .035, -40);
}

function spawn() {
  const r = Math.random();
  let type;
  if (r < .28) type = "apple";
  else if (r < .38) type = "coffee";
  else if (r < .62) type = "cart";
  else if (r < .78) type = "bed";
  else if (r < .91) type = "stretcher";
  else type = "sign";
  objects.push({ type, lane: lanes[Math.floor(Math.random() * 3)], z: .03, hit: false });
}

function update(dt) {
  worldTime += dt;
  speed = Math.min(.62, .34 + worldTime * .0045);
  if (turbo > 0) turbo -= dt;
  if (doctorPush > 0) doctorPush -= dt;
  if (statusTimer > 0 && (statusTimer -= dt) <= 0) ui.status.classList.remove("show");

  player.lane += (player.targetLane - player.lane) * Math.min(1, dt * 12);
  if (player.jumpV || player.jumpY > 0) {
    player.jumpY += player.jumpV * dt;
    player.jumpV -= 1900 * dt;
    if (player.jumpY < 0) { player.jumpY = 0; player.jumpV = 0; }
  }
  if (player.sliding > 0) player.sliding -= dt;

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawn();
    spawnTimer = Math.max(.62, 1.12 - worldTime * .006) * (.82 + Math.random() * .38);
  }

  const effectiveSpeed = speed * (turbo > 0 ? 1.42 : 1);
  for (const o of objects) o.z += effectiveSpeed * dt;

  for (const o of objects) {
    if (o.hit || o.z < .68 || o.z > .88) continue;
    if (Math.abs(o.lane - (player.lane - 1)) > .43) continue;
    const obstacle = ["cart","bed","stretcher","sign"].includes(o.type);
    let avoided = false;
    if (o.type === "sign") avoided = player.sliding <= 0;
    if (o.type === "bed" || o.type === "cart" || o.type === "stretcher") avoided = player.jumpY > (o.type === "cart" ? 48 : 25);
    if (!obstacle) avoided = false;
    if (!avoided) {
      o.hit = true;
      if (o.type === "apple") {
        apples++; doctorPush = 4;
        showStatus("DOCTOR REPELLED!");
        tone(660, .1, "sine", .07, 300);
      } else if (o.type === "coffee") {
        turbo = 4; score += 25;
        showStatus("TURBO COFFEE!");
        tone(520, .08, "square", .05, 220);
      } else {
        health--;
        shake = .35; flash = .18;
        tone(90, .22, "sawtooth", .09, -30);
        if (health <= 0) { updateHud(); endGame(); return; }
      }
      updateHud();
    }
  }
  objects = objects.filter(o => o.z < 1.12);

  score += dt * (turbo > 0 ? 20 : 12);
  if (shake > 0) shake -= dt;
  if (flash > 0) flash -= dt;
  updateHud();
}

function roundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawHospital() {
  const horizon = H * .39;
  const grad = ctx.createLinearGradient(0, 0, 0, horizon);
  grad.addColorStop(0, "#64cde2");
  grad.addColorStop(1, "#d8f5f6");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, horizon);

  ctx.fillStyle = palette.wall;
  ctx.fillRect(0, horizon * .55, W, horizon * .45);
  ctx.fillStyle = palette.wallDark;
  ctx.fillRect(0, horizon * .91, W, horizon * .09);

  // corridor ceiling lights
  for (let i = 0; i < 7; i++) {
    const z = i / 6;
    const y = horizon * (.62 + z * .29);
    const w = 18 + z * 80;
    ctx.fillStyle = "rgba(255,255,220,.9)";
    ctx.fillRect(W / 2 - w / 2, y, w, 3 + z * 8);
  }

  // side walls and perspective stripes
  ctx.fillStyle = "#79cad6";
  ctx.beginPath(); ctx.moveTo(0, horizon*.55); ctx.lineTo(W*.5, horizon); ctx.lineTo(W*.5,horizon*.76); ctx.lineTo(0,horizon*.38); ctx.fill();
  ctx.beginPath(); ctx.moveTo(W,horizon*.55); ctx.lineTo(W*.5,horizon); ctx.lineTo(W*.5,horizon*.76); ctx.lineTo(W,horizon*.38); ctx.fill();

  ctx.fillStyle = "#eef8f5";
  ctx.beginPath();
  ctx.moveTo(W*.5,horizon); ctx.lineTo(W*.5,horizon*.76);
  ctx.lineTo(W*.5,horizon); ctx.closePath();
  ctx.fill();

  const floor = ctx.createLinearGradient(0, horizon, 0, H);
  floor.addColorStop(0, "#d8eeee");
  floor.addColorStop(1, "#91bdc1");
  ctx.fillStyle = floor;
  ctx.beginPath();
  ctx.moveTo(W*.5 - W*.025,horizon); ctx.lineTo(W*.5+W*.025,horizon);
  ctx.lineTo(W*.86,H); ctx.lineTo(W*.14,H); ctx.closePath(); ctx.fill();

  ctx.strokeStyle = "rgba(78,145,153,.28)";
  ctx.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath(); ctx.moveTo(W/2+i*W*.008,horizon);
    ctx.lineTo(W/2+i*W*.17,H); ctx.stroke();
  }
  for (let i=0;i<9;i++) {
    const z=(i/8+(worldTime*.18)% .125);
    const y=horizon+(H-horizon)*z*z;
    ctx.beginPath(); ctx.moveTo(W*.14+(W*.36*z),y); ctx.lineTo(W*.86-(W*.36*z),y); ctx.stroke();
  }

  // doors
  [-1,1].forEach(side => {
    const x = side < 0 ? W*.08 : W*.92;
    ctx.fillStyle = "#45aeca";
    ctx.fillRect(x-W*.038,H*.31,W*.076,H*.14);
    ctx.fillStyle="#dff8ff";
    ctx.fillRect(x-W*.025,H*.34,W*.05,H*.09);
    ctx.fillStyle="#ff626e";
    ctx.fillRect(x-W*.012,H*.29,W*.024,.025*H);
  });
}

function drawObject(o) {
  const z = o.z;
  const p = roadPoint(z);
  const x = laneX(o.lane, z);
  const scale = .25 + z * 1.15;
  const y = p.y;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(0, -25);

  if (o.type === "apple") {
    ctx.fillStyle="#c93446"; ctx.beginPath(); ctx.arc(0,-18,24,0,Math.PI*2); ctx.fill();
    ctx.fillStyle="#72d17c"; ctx.beginPath(); ctx.ellipse(10,-43,13,6,-.5,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle="#65412d"; ctx.lineWidth=5; ctx.beginPath(); ctx.moveTo(0,-38);ctx.quadraticCurveTo(3,-50,-2,-55);ctx.stroke();
  } else if (o.type === "coffee") {
    ctx.fillStyle="#f4e8cf"; roundedRect(-19,-50,38,58,7); ctx.fill();
    ctx.fillStyle="#78b9c7"; ctx.fillRect(-19,-50,38,12);
    ctx.fillStyle="#7b4d35"; ctx.beginPath(); ctx.arc(0,-23,13,0,Math.PI*2);ctx.fill();
  } else if (o.type === "cart") {
    ctx.fillStyle="#dfe9e9"; roundedRect(-48,-55,96,48,9);ctx.fill();
    ctx.fillStyle="#64c2d1";ctx.fillRect(-48,-55,96,12);
    ctx.fillStyle="#596773";[-30,30].forEach(v=>{ctx.beginPath();ctx.arc(v,-5,9,0,Math.PI*2);ctx.fill();});
  } else if (o.type === "bed") {
    ctx.fillStyle="#fff"; roundedRect(-62,-48,124,43,8);ctx.fill();
    ctx.fillStyle="#70b9cb"; roundedRect(-58,-70,45,25,7);ctx.fill();
    ctx.fillStyle="#596773";[-43,43].forEach(v=>{ctx.beginPath();ctx.arc(v,-2,9,0,Math.PI*2);ctx.fill();});
  } else if (o.type === "stretcher") {
    ctx.fillStyle="#f8fbff"; roundedRect(-65,-37,130,28,8);ctx.fill();
    ctx.strokeStyle="#657885";ctx.lineWidth=8;ctx.beginPath();ctx.moveTo(-55,-9);ctx.lineTo(-35,18);ctx.moveTo(55,-9);ctx.lineTo(35,18);ctx.stroke();
  } else if (o.type === "sign") {
    ctx.fillStyle="#ffcf4a"; roundedRect(-45,-92,90,45,8);ctx.fill();
    ctx.fillStyle="#7a5532";ctx.font="900 21px Arial";ctx.textAlign="center";ctx.fillText("WET",0,-63);
    ctx.fillStyle="#657885";ctx.fillRect(-5,-47,10,55);
  }
  ctx.restore();
}

function drawPatient() {
  const baseY = H * .91 - player.jumpY * (.75 - 0.0004*H);
  const x = laneX(player.lane - 1, .86);
  const slide = player.sliding > 0;
  ctx.save();
  ctx.translate(x, baseY);
  const run = Math.sin(worldTime * (turbo > 0 ? 22 : 15));
  ctx.rotate(slide ? -.12 : run * .025);

  ctx.fillStyle="rgba(4,29,50,.22)";
  ctx.beginPath();ctx.ellipse(0,4,55,12,0,0,Math.PI*2);ctx.fill();
  ctx.translate(0, slide ? -20 : 0);

  if (slide) {
    ctx.fillStyle="#68b8ca";ctx.beginPath();ctx.ellipse(0,-23,48,22,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#efb39b";ctx.beginPath();ctx.arc(-38,-28,18,0,Math.PI*2);ctx.fill();
  } else {
    ctx.strokeStyle="#354866";ctx.lineWidth=16;ctx.lineCap="round";
    ctx.beginPath();ctx.moveTo(-18,-70);ctx.lineTo(-35+run*9,-25);ctx.moveTo(18,-70);ctx.lineTo(35-run*9,-25);ctx.stroke();
    ctx.fillStyle="#68b8ca";ctx.beginPath();ctx.moveTo(-30,-115);ctx.quadraticCurveTo(0,-135,30,-115);ctx.lineTo(25,-65);ctx.quadraticCurveTo(0,-48,-25,-65);ctx.fill();
    ctx.fillStyle="#efb39b";ctx.beginPath();ctx.arc(0,-145,30,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#4b3029";ctx.beginPath();ctx.arc(-3,-153,31,Math.PI,Math.PI*2);ctx.fill();
    ctx.fillStyle="#efb39b";ctx.fillRect(-20,-75,40,22);
  }
  ctx.restore();
}

function drawDoctor() {
  const push = doctorPush > 0 ? -50 : 0;
  const x = W*.5 - (W*.24);
  const y = H*.91 + push*.15;
  ctx.save();ctx.translate(x,y);ctx.scale(.72,.72);
  const wave=Math.sin(worldTime*8)*12;
  ctx.fillStyle="rgba(4,29,50,.2)";ctx.beginPath();ctx.ellipse(0,8,55,12,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#f1f1f1";ctx.beginPath();ctx.moveTo(-30,-110);ctx.lineTo(30,-110);ctx.lineTo(42,-25);ctx.lineTo(-42,-25);ctx.closePath();ctx.fill();
  ctx.fillStyle="#efb39b";ctx.beginPath();ctx.arc(0,-145,32,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#7b4d32";ctx.beginPath();ctx.arc(0,-155,33,Math.PI,Math.PI*2);ctx.fill();
  ctx.fillStyle="#e84b58";ctx.fillRect(-8,-115,16,18);
  ctx.strokeStyle="#efb39b";ctx.lineWidth=13;ctx.lineCap="round";
  ctx.beginPath();ctx.moveTo(26,-105);ctx.lineTo(48,-75-wave*.2);ctx.moveTo(-26,-105);ctx.lineTo(-48,-78);ctx.stroke();
  ctx.fillStyle="#fff";ctx.fillRect(42,-110+wave*.05,48,62);
  ctx.fillStyle="#ffcf4a";ctx.fillRect(48,-103+wave*.05,36,8);
  ctx.restore();
}

function draw() {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random()-.5)*14*shake*3,(Math.random()-.5)*10*shake*3);
  drawHospital();

  [...objects].sort((a,b)=>a.z-b.z).forEach(drawObject);
  drawDoctor();
  drawPatient();
  ctx.restore();

  if (turbo > 0) {
    ctx.strokeStyle=`rgba(255,242,105,${.25+.15*Math.sin(worldTime*30)})`;
    ctx.lineWidth=5;
    ctx.strokeRect(3,3,W-6,H-6);
  }
  if (flash > 0) { ctx.fillStyle=`rgba(255,50,70,${flash*.8})`;ctx.fillRect(0,0,W,H); }
}

let accumulator = 0;
function loop(now) {
  if (!running) { draw(); return; }
  const dt = Math.min(.033, (now-lastTime)/1000 || 0);
  lastTime = now;
  update(dt);
  draw();
  if (running) requestAnimationFrame(loop);
  else draw();
}

document.getElementById("startButton").addEventListener("click", reset);
document.getElementById("restartButton").addEventListener("click", reset);

window.addEventListener("keydown", e => {
  if (["ArrowLeft","a","A"].includes(e.key)) move(-1);
  if (["ArrowRight","d","D"].includes(e.key)) move(1);
  if (["ArrowUp","w","W"," "].includes(e.key)) { e.preventDefault(); jump(); }
  if (["ArrowDown","s","S"].includes(e.key)) slide();
  if (!running && (e.key === "Enter" || e.key === " ")) reset();
});

let touchStart = null;
canvas.addEventListener("pointerdown", e => { touchStart={x:e.clientX,y:e.clientY}; });
canvas.addEventListener("pointerup", e => {
  if (!touchStart) return;
  const dx=e.clientX-touchStart.x, dy=e.clientY-touchStart.y;
  if (Math.max(Math.abs(dx),Math.abs(dy)) < 24) jump();
  else if (Math.abs(dx)>Math.abs(dy)) move(dx>0?1:-1);
  else dy>0?slide():jump();
  touchStart=null;
});

draw();
