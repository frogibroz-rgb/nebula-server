const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json({ limit: "32kb" }));

const BIN_ID = process.env.JSONBIN_BIN_ID || "6b26c0021b791d55a1ff4483";
const API_KEY = process.env.JSONBIN_API_KEY || "";
const PORT = process.env.PORT || 3000;
const BASE = "https://api.jsonbin.io/v3/b/";

function dayKey(d = new Date()) {
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}
function weekKey(d = new Date()) {
  const onejan = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
  return d.getFullYear() + "-W" + week;
}

function cleanName(name) {
  return String(name || "Player")
    .trim()
    .slice(0, 16)
    .replace(/[<>&"'`]/g, "");
}

async function readPlayers() {
  if (!API_KEY) throw new Error("JSONBIN_API_KEY not set");
  const res = await fetch(BASE + BIN_ID + "/latest", {
    headers: { "X-Master-Key": API_KEY },
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error("JSONBin read " + res.status + ": " + t);
  }
  const json = await res.json();
  const record = json.record || json;
  return Array.isArray(record.players) ? record.players : [];
}

async function writePlayers(players) {
  if (!API_KEY) throw new Error("JSONBIN_API_KEY not set");
  const res = await fetch(BASE + BIN_ID, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Master-Key": API_KEY,
    },
    body: JSON.stringify({ players }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error("JSONBin write " + res.status + ": " + t);
  }
  return true;
}

app.get("/", (req, res) => {
  res.json({
    ok: true,
    service: "Nebula Idle Leaderboard",
    hasKey: Boolean(API_KEY),
  });
});

// Проверка ника: занят ли
app.get("/api/check-name", async (req, res) => {
  try {
    const name = cleanName(req.query.name || "");
    if (!name || name.length < 2) {
      return res.json({ ok: false, taken: true, error: "name too short" });
    }
    const players = await readPlayers();
    const taken = players.some(
      (p) => (p.name || "").toLowerCase() === name.toLowerCase()
    );
    res.json({ ok: true, name, taken });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get("/api/leaderboard", async (req, res) => {
  try {
    const period = req.query.period || "all";
    let players = await readPlayers();
    const day = dayKey();
    const week = weekKey();

    if (period === "day") players = players.filter((p) => p.day === day);
    else if (period === "week") players = players.filter((p) => p.week === week);

    players.sort((a, b) => (b.score || 0) - (a.score || 0));
    res.json({ players: players.slice(0, 50) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.post("/api/score", async (req, res) => {
  try {
    let { name, score, prevName } = req.body || {};
    name = cleanName(name);
    prevName = cleanName(prevName || "");
    score = Math.floor(Number(score) || 0);

    if (!name || name.length < 2) {
      return res.status(400).json({ error: "bad name" });
    }
    if (score < 0) score = 0;
    if (score > 1e18) score = 1e18;

    let players = await readPlayers();
    const now = Date.now();
    const entry = {
      name,
      score,
      updated: now,
      day: dayKey(),
      week: weekKey(),
    };

    // Если ник уже занят другим игроком — отказ
    const occupied = players.find(
      (p) =>
        (p.name || "").toLowerCase() === name.toLowerCase() &&
        (p.name || "").toLowerCase() !== (prevName || "").toLowerCase()
    );
    if (occupied) {
      return res.status(409).json({ error: "name taken", taken: true });
    }

    // Обновляем свою запись (по старому нику или текущему)
    const idx = players.findIndex(
      (p) =>
        (p.name || "").toLowerCase() === name.toLowerCase() ||
        (prevName && (p.name || "").toLowerCase() === prevName.toLowerCase())
    );
    if (idx >= 0) {
      if (score >= (players[idx].score || 0)) {
        players[idx] = entry;
      } else {
        // ник сменили, счёт не выше — просто переименовываем
        players[idx].name = name;
        players[idx].updated = now;
      }
    } else {
      players.push(entry);
    }

    players.sort((a, b) => (b.score || 0) - (a.score || 0));
    players = players.slice(0, 100);
    await writePlayers(players);

    res.json({
      ok: true,
      score,
      rank: players.findIndex((p) => (p.name || "").toLowerCase() === name.toLowerCase()) + 1,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.listen(PORT, () => {
  console.log("Nebula server on port", PORT);
  console.log("JSONBin key set:", Boolean(API_KEY));
});
