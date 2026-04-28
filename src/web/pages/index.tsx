import { useState, useEffect, useRef, useCallback } from "react";

// ============================================================
// 🦠 Cell Division RTS — 細胞を分裂させて陣地を広げる
// ============================================================

interface Cell {
  id: number;
  x: number;
  y: number;
  radius: number;
  energy: number;
  maxEnergy: number;
  owner: "player" | "enemy" | "neutral";
  color: string;
  producing: boolean;
  selected: boolean;
  targetId: number | null;
  units: number;
  maxUnits: number;
}

interface Unit {
  id: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  targetCellId: number;
  owner: "player" | "enemy";
  speed: number;
  hp: number;
}

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; color: string; size: number;
}

const W = 800;
const H = 550;

let nextCellId = 0;
let nextUnitId = 0;

function dist(x1: number, y1: number, x2: number, y2: number) { return Math.hypot(x2 - x1, y2 - y1); }

function createCell(x: number, y: number, owner: Cell["owner"], radius = 30, units = 10): Cell {
  const color = owner === "player" ? "#0af" : owner === "enemy" ? "#f44" : "#888";
  return {
    id: nextCellId++,
    x, y, radius,
    energy: 50, maxEnergy: 100,
    owner, color,
    producing: true,
    selected: false,
    targetId: null,
    units,
    maxUnits: Math.floor(radius * 3),
  };
}

// Maps
function makeMap(level: number): Cell[] {
  nextCellId = 0;
  const maps: Cell[][] = [
    // Level 1 — Easy
    [
      createCell(100, 275, "player", 35, 20),
      createCell(300, 150, "neutral", 25, 5),
      createCell(300, 400, "neutral", 25, 5),
      createCell(500, 275, "neutral", 30, 10),
      createCell(700, 275, "enemy", 35, 20),
    ],
    // Level 2
    [
      createCell(80, 275, "player", 30, 15),
      createCell(250, 100, "neutral", 20, 8),
      createCell(250, 450, "neutral", 20, 8),
      createCell(400, 275, "neutral", 35, 15),
      createCell(550, 100, "neutral", 20, 8),
      createCell(550, 450, "neutral", 20, 8),
      createCell(720, 275, "enemy", 30, 15),
    ],
    // Level 3
    [
      createCell(80, 150, "player", 28, 12),
      createCell(80, 400, "player", 28, 12),
      createCell(250, 275, "neutral", 25, 10),
      createCell(400, 100, "neutral", 30, 15),
      createCell(400, 450, "neutral", 30, 15),
      createCell(550, 275, "neutral", 25, 10),
      createCell(720, 150, "enemy", 28, 12),
      createCell(720, 400, "enemy", 28, 12),
    ],
    // Level 4
    [
      createCell(100, 275, "player", 25, 10),
      createCell(250, 150, "enemy", 20, 8),
      createCell(250, 400, "neutral", 25, 12),
      createCell(400, 275, "neutral", 40, 20),
      createCell(550, 150, "neutral", 25, 12),
      createCell(550, 400, "enemy", 20, 8),
      createCell(700, 275, "enemy", 30, 15),
    ],
    // Level 5
    [
      createCell(100, 275, "player", 30, 15),
      createCell(200, 100, "neutral", 20, 5),
      createCell(200, 450, "neutral", 20, 5),
      createCell(350, 200, "enemy", 25, 10),
      createCell(350, 350, "neutral", 20, 8),
      createCell(500, 275, "enemy", 30, 15),
      createCell(650, 100, "enemy", 25, 10),
      createCell(650, 450, "enemy", 25, 10),
      createCell(400, 50, "neutral", 15, 3),
      createCell(400, 500, "neutral", 15, 3),
    ],
  ];
  return maps[Math.min(level, maps.length - 1)] || maps[0];
}

// Audio
const audioCtxRef = { current: null as AudioContext | null };
function getAudio(): AudioContext { if (!audioCtxRef.current) audioCtxRef.current = new AudioContext(); return audioCtxRef.current; }
function playSound(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.08) {
  try { const ctx = getAudio(); const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur); o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + dur); } catch {}
}

export default function CellDivision() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cellsRef = useRef<Cell[]>(makeMap(0));
  const unitsRef = useRef<Unit[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const [gameState, setGameState] = useState<"menu" | "playing" | "win" | "lose">("menu");
  const [level, setLevel] = useState(0);
  const [dragStart, setDragStart] = useState<{ cellId: number } | null>(null);
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const levelRef = useRef(level);
  levelRef.current = level;
  const frameRef = useRef(0);
  const tickRef = useRef(0);
  const selectedCellsRef = useRef<Set<number>>(new Set());

  const spawnParticles = (x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.5 + Math.random() * 2;
      particlesRef.current.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 20 + Math.random() * 20, maxLife: 40, color, size: 1 + Math.random() * 2 });
    }
  };

  const sendUnits = useCallback((fromId: number, toId: number, owner: "player" | "enemy") => {
    const from = cellsRef.current.find(c => c.id === fromId);
    const to = cellsRef.current.find(c => c.id === toId);
    if (!from || !to || from.owner !== owner || from.units <= 1) return;
    const count = Math.ceil(from.units / 2);
    from.units -= count;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const r = from.radius + 5;
      unitsRef.current.push({
        id: nextUnitId++,
        x: from.x + Math.cos(angle) * r,
        y: from.y + Math.sin(angle) * r,
        tx: to.x, ty: to.y,
        targetCellId: toId,
        owner,
        speed: 1.5 + Math.random() * 0.5,
        hp: 1,
      });
    }
    if (owner === "player") playSound(500, 0.1, "sine", 0.05);
  }, []);

  // AI
  const aiTick = useCallback(() => {
    const cells = cellsRef.current;
    const enemyCells = cells.filter(c => c.owner === "enemy");
    if (enemyCells.length === 0) return;

    for (const ec of enemyCells) {
      if (ec.units < 8 || Math.random() > 0.02) continue;
      // Find best target
      const targets = cells.filter(c => c.id !== ec.id).sort((a, b) => {
        const scoreA = (a.owner === "player" ? 2 : a.owner === "neutral" ? 1 : 0) * 100 - a.units - dist(ec.x, ec.y, a.x, a.y) * 0.1;
        const scoreB = (b.owner === "player" ? 2 : b.owner === "neutral" ? 1 : 0) * 100 - b.units - dist(ec.x, ec.y, b.x, b.y) * 0.1;
        return scoreB - scoreA;
      });
      if (targets.length > 0 && ec.units > targets[0].units + 3) {
        sendUnits(ec.id, targets[0].id, "enemy");
      }
    }
  }, [sendUnits]);

  const tick = useCallback(() => {
    if (stateRef.current !== "playing") return;
    const cells = cellsRef.current;
    const units = unitsRef.current;
    const particles = particlesRef.current;
    tickRef.current++;

    // Cell production
    for (const c of cells) {
      if (c.owner !== "neutral" && c.units < c.maxUnits) {
        c.energy += 0.3 + c.radius * 0.01;
        if (c.energy >= 10) {
          c.energy -= 10;
          c.units++;
        }
      }
    }

    // Units movement & combat
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i];
      const target = cells.find(c => c.id === u.targetCellId);
      if (!target) { units.splice(i, 1); continue; }

      // Update target position
      u.tx = target.x;
      u.ty = target.y;

      const dx = u.tx - u.x;
      const dy = u.ty - u.y;
      const d = Math.hypot(dx, dy);

      if (d < target.radius + 5) {
        // Arrived
        if (target.owner === u.owner) {
          target.units++;
        } else {
          target.units--;
          if (target.units <= 0) {
            target.owner = u.owner;
            target.color = u.owner === "player" ? "#0af" : "#f44";
            target.units = 1;
            spawnParticles(target.x, target.y, target.color, 15);
            playSound(u.owner === "player" ? 800 : 200, 0.15, "sine", 0.06);
          }
        }
        spawnParticles(u.x, u.y, u.owner === "player" ? "#0af" : "#f44", 2);
        units.splice(i, 1);
        continue;
      }

      u.x += (dx / d) * u.speed;
      u.y += (dy / d) * u.speed;
    }

    // AI
    aiTick();

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx; p.y += p.vy; p.life--;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Win/Lose check
    const playerCells = cells.filter(c => c.owner === "player").length;
    const enemyCells = cells.filter(c => c.owner === "enemy").length;
    const playerUnits = units.filter(u => u.owner === "player").length;
    const enemyUnits = units.filter(u => u.owner === "enemy").length;

    if (enemyCells === 0 && enemyUnits === 0) {
      playSound(600, 0.1); setTimeout(() => playSound(800, 0.15), 100); setTimeout(() => playSound(1000, 0.2), 200);
      if (levelRef.current < 4) {
        const next = levelRef.current + 1;
        setLevel(next);
        levelRef.current = next;
        cellsRef.current = makeMap(next);
        unitsRef.current = [];
        selectedCellsRef.current.clear();
      } else {
        setGameState("win");
        stateRef.current = "win";
      }
    }
    if (playerCells === 0 && playerUnits === 0) {
      playSound(100, 0.3, "sawtooth", 0.1);
      setGameState("lose");
      stateRef.current = "lose";
    }
  }, [aiTick, sendUnits]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const cells = cellsRef.current;
    const units = unitsRef.current;
    const particles = particlesRef.current;
    frameRef.current++;

    // BG
    ctx.fillStyle = "#080c18";
    ctx.fillRect(0, 0, W, H);

    // Grid
    ctx.strokeStyle = "rgba(30,40,80,0.2)";
    ctx.lineWidth = 0.5;
    for (let x = 0; x < W; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Connection lines from selected
    for (const sid of selectedCellsRef.current) {
      const sc = cells.find(c => c.id === sid);
      if (!sc) continue;
      ctx.strokeStyle = "rgba(0,170,255,0.2)";
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      for (const c of cells) {
        if (c.id === sid) continue;
        ctx.beginPath();
        ctx.moveTo(sc.x, sc.y);
        ctx.lineTo(c.x, c.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Cells
    for (const c of cells) {
      const pulse = Math.sin(frameRef.current * 0.03 + c.id) * 2;

      // Glow
      const gradient = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.radius + 15 + pulse);
      gradient.addColorStop(0, c.color + "40");
      gradient.addColorStop(1, "transparent");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + 15 + pulse, 0, Math.PI * 2);
      ctx.fill();

      // Body
      ctx.fillStyle = c.color + "80";
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + pulse * 0.5, 0, Math.PI * 2);
      ctx.fill();

      // Membrane
      ctx.strokeStyle = c.color;
      ctx.lineWidth = selectedCellsRef.current.has(c.id) ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius + pulse * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // Nucleus
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius * 0.3, 0, Math.PI * 2);
      ctx.fill();

      // Unit count
      ctx.fillStyle = "#fff";
      ctx.font = "bold 14px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(c.units), c.x, c.y);

      // Selected indicator
      if (selectedCellsRef.current.has(c.id)) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.radius + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Units
    for (const u of units) {
      ctx.fillStyle = u.owner === "player" ? "#0af" : "#f44";
      ctx.beginPath();
      ctx.arc(u.x, u.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // HUD
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, 0, W, 30);
    ctx.font = "13px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#0af";
    const playerCells = cells.filter(c => c.owner === "player").length;
    const playerUnits = cells.filter(c => c.owner === "player").reduce((s, c) => s + c.units, 0);
    ctx.fillText(`🦠 Your Cells: ${playerCells} | Units: ${playerUnits}`, 10, 8);
    ctx.fillStyle = "#f44";
    const enemyCells2 = cells.filter(c => c.owner === "enemy").length;
    const enemyUnits2 = cells.filter(c => c.owner === "enemy").reduce((s, c) => s + c.units, 0);
    ctx.fillText(`👾 Enemy: ${enemyCells2} | Units: ${enemyUnits2}`, 350, 8);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "right";
    ctx.fillText(`Level ${levelRef.current + 1}/5`, W - 10, 8);
  }, []);

  // Game loop
  useEffect(() => {
    if (gameState !== "playing") return;
    let raf: number;
    const loop = () => {
      if (stateRef.current !== "playing") return;
      tick();
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [gameState, tick, draw]);

  // Menu/End draw
  useEffect(() => {
    if (gameState === "playing") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#080c18";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (gameState === "menu") {
      ctx.font = "bold 36px monospace";
      ctx.fillStyle = "#0af";
      ctx.fillText("🦠 Cell Division RTS", W / 2, H / 2 - 50);
      ctx.font = "14px monospace";
      ctx.fillStyle = "#aaa";
      ctx.fillText("Click your cells, then click enemy/neutral to send units", W / 2, H / 2 + 10);
      ctx.fillText("Conquer all enemy cells to win!", W / 2, H / 2 + 35);
      ctx.font = "18px monospace";
      ctx.fillStyle = "#0f0";
      ctx.fillText("Click to Start", W / 2, H / 2 + 80);
    } else if (gameState === "win") {
      ctx.font = "bold 36px monospace";
      ctx.fillStyle = "#0f0";
      ctx.fillText("🎉 Victory!", W / 2, H / 2 - 30);
      ctx.font = "16px monospace";
      ctx.fillStyle = "#0af";
      ctx.fillText("All levels complete!", W / 2, H / 2 + 10);
      ctx.fillText("Click to Play Again", W / 2, H / 2 + 50);
    } else if (gameState === "lose") {
      ctx.font = "bold 36px monospace";
      ctx.fillStyle = "#f44";
      ctx.fillText("💀 Defeated!", W / 2, H / 2 - 30);
      ctx.font = "16px monospace";
      ctx.fillStyle = "#aaa";
      ctx.fillText("Click to Retry", W / 2, H / 2 + 20);
    }
  }, [gameState]);

  const startGame = useCallback((lvl = 0) => {
    setLevel(lvl);
    levelRef.current = lvl;
    cellsRef.current = makeMap(lvl);
    unitsRef.current = [];
    particlesRef.current = [];
    selectedCellsRef.current.clear();
    nextUnitId = 0;
    setGameState("playing");
    stateRef.current = "playing";
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (audioCtxRef.current?.state === "suspended") audioCtxRef.current.resume();
    if (gameState !== "playing") { startGame(gameState === "lose" ? levelRef.current : 0); return; }
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = (e.clientX - rect.left) * (W / rect.width);
    const my = (e.clientY - rect.top) * (H / rect.height);

    // Find clicked cell
    let clicked: Cell | null = null;
    for (const c of cellsRef.current) {
      if (dist(mx, my, c.x, c.y) < c.radius + 10) {
        clicked = c;
        break;
      }
    }

    if (!clicked) {
      // Deselect all
      selectedCellsRef.current.clear();
      playSound(200, 0.05, "sine", 0.03);
      return;
    }

    if (clicked.owner === "player") {
      // Toggle selection
      if (selectedCellsRef.current.has(clicked.id)) {
        selectedCellsRef.current.delete(clicked.id);
      } else {
        selectedCellsRef.current.add(clicked.id);
      }
      playSound(400, 0.05, "sine", 0.04);
    } else if (selectedCellsRef.current.size > 0) {
      // Send units from all selected to this target
      for (const sid of selectedCellsRef.current) {
        sendUnits(sid, clicked.id, "player");
      }
      selectedCellsRef.current.clear();
    }
  };

  return (
    <div style={{ background: "#050810", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: "monospace", color: "#eee" }}>
      <h1 style={{ margin: "0 0 8px", fontSize: 24, color: "#0af" }}>🦠 Cell Division RTS</h1>
      <canvas ref={canvasRef} width={W} height={H}
        onClick={handleClick}
        style={{ border: "2px solid #1a2a4a", borderRadius: 8, cursor: "pointer", maxWidth: "100%", touchAction: "none" }}
      />
      <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 12, color: "#666" }}>
        <span>Click your cells to select, then click target to attack</span>
      </div>
    </div>
  );
}
