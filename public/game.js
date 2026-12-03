const socket = io();
const BOARD_SIZE = 40;

let displayedDice = ["🎲", "🎲"];
let isRollingDice = false;
let previousRollId = 0;
/* --- WEB AUDIO SOUND ENGINE (NO EXTERNAL FILES NEEDED) --- */
let audioCtx = null;
let soundMuted = localStorage.getItem("cynopoly_muted") === "true";
let lastSoundLogKey = "";

function getAudioCtx() {
    if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) audioCtx = new AudioContextClass();
    }
    if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
    }
    return audioCtx;
}

function playTone(freq, duration = 0.12, type = "sine", volume = 0.14, delay = 0) {
    if (soundMuted) return;
    const ctx = getAudioCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
}

const sfx = {
    diceTick() {
        const pitch = 220 + Math.random() * 140;
        playTone(pitch, 0.045, "triangle", 0.12);
    },
    step() {
        playTone(320, 0.055, "sine", 0.11);
    },
    coin() {
        playTone(987.77, 0.11, "sine", 0.14, 0);     // B5
        playTone(1318.51, 0.24, "sine", 0.14, 0.09); // E6
    },
    build() {
        playTone(260, 0.08, "triangle", 0.16, 0);
        playTone(390, 0.08, "triangle", 0.16, 0.08);
        playTone(523.25, 0.16, "triangle", 0.16, 0.16);
    },
    bid() {
        playTone(440, 0.07, "square", 0.08, 0);
        playTone(587.33, 0.12, "square", 0.08, 0.06);
    },
    alert() {
        playTone(220, 0.18, "sawtooth", 0.1, 0);
        playTone(164.81, 0.28, "sawtooth", 0.1, 0.15);
    },
    win() {
        [523.25, 659.25, 783.99, 1046.5].forEach((note, i) => {
            playTone(note, 0.28, "triangle", 0.16, i * 0.11);
        });
    }
};

function toggleSoundMute() {
    soundMuted = !soundMuted;
    localStorage.setItem("cynopoly_muted", soundMuted);
    if (!soundMuted) sfx.coin();
    if (gameState) renderBoard(gameState);
}

function checkEventSounds(room) {
    if (!room || !room.logs || room.logs.length === 0) return;
    const latest = room.logs[0];
    const key = `${room.logs.length}:${latest}`;
    if (key === lastSoundLogKey) return;
    const isFirstLoad = lastSoundLogKey === "";
    lastSoundLogKey = key;
    if (isFirstLoad) return;

    if (latest.includes("GAME OVER") || latest.includes("wins the game")) {
        sfx.win();
    } else if (latest.includes("Sent to JAIL") || latest.includes("bankruptcy") || latest.includes("Paid $") || latest.includes("fine")) {
        sfx.alert();
    } else if (latest.includes("built") || latest.includes("broke a building")) {
        sfx.build();
    } else if (latest.includes("AUCTION") || latest.includes("bid $")) {
        sfx.bid();
    } else if (latest.includes("bought") || latest.includes("SOLD!") || latest.includes("TRADE COMPLETE") || latest.includes("passed GO") || latest.includes("+$400") || latest.includes("Vacation Jackpot") || latest.includes("mortgaged") || latest.includes("unmortgaged")) {
        sfx.coin();
    }
}
let gameState = null;
let currentRoom = null;
function getPlayerToken() {
    let token = localStorage.getItem("cynopoly_playerToken");
    if (!token) {
        token = (window.crypto && crypto.randomUUID)
            ? crypto.randomUUID()
            : "tok_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem("cynopoly_playerToken", token);
    }
    return token;
}

const playerToken = getPlayerToken();

socket.on("connect", () => {
    const savedRoom = localStorage.getItem("cynopoly_activeRoom");
    if (savedRoom) {
        socket.emit("reconnectSession", {
            roomCode: savedRoom,
            playerToken
        });
    }
});

socket.on("sessionExpired", () => {
    localStorage.removeItem("cynopoly_activeRoom");
    currentRoom = null;
});
let selectedTileId = null;
let activeRollTimer = null;
let myPlayerName = "";

const boardTiles = [];
for (let i = 0; i < BOARD_SIZE; i++) {
    let name = `Tile ${i}`;
    if (i === 0) name = "GO";
    if (i === 10) name = "JAIL";
    if (i === 20) name = "VACATION";
    if (i === 30) name = "GO TO JAIL";
    boardTiles.push({ id: i, name });
}

/* --- LOBBY & SOCKET EVENTS --- */

function createRoom() {
    myPlayerName = document.getElementById("name").value.trim() || "Player 1";
    socket.emit("createRoom", { playerName: myPlayerName, playerToken });
}

function joinRoom() {
    myPlayerName = document.getElementById("name").value.trim() || "Player";
    const roomCode = document.getElementById("roomCode").value.trim().toUpperCase();
    socket.emit("joinRoom", { roomCode, playerName: myPlayerName, playerToken });
}

function leaveRoom() {
    if (currentRoom) {
        socket.emit("leaveRoom", currentRoom);
    }
    localStorage.removeItem("cynopoly_activeRoom");
    currentRoom = null;
    gameState = null;
    location.reload();
}

function updateStartingMoney(amount) {
    if (!currentRoom) return;
    socket.emit("setStartingMoney", {
        roomCode: currentRoom,
        amount: Number(amount) || 1500
    });
}

function startGame() {
    socket.emit("startGame", currentRoom);
}

socket.on("roomJoined", (data) => {
    const roomCode = typeof data === "string" ? data : data.roomCode;
    currentRoom = roomCode;
    localStorage.setItem("cynopoly_activeRoom", roomCode);
    document.getElementById("game").innerHTML = `<h2>Room ${roomCode}</h2>`;
});
socket.on("roomUpdate", (room) => {
    const startCash = room.startingMoney || 1500;
    const isHost = room.host === socket.id;

    let html = `<h2>Room ${currentRoom}</h2><h3>Players</h3>`;
    room.players.forEach(player => {
        html += `<div>${player.name} - $${startCash}</div>`;
    });

    if (isHost) {
        html += `
            <div style="margin:14px 0; padding:12px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:12px; text-align:left;">
                <label style="display:block; font-size:12px; font-weight:800; color:#475569; margin-bottom:6px; text-transform:uppercase;">
                    💵 Starting Cash (All Players)
                </label>
                <div style="display:flex; gap:6px; margin-bottom:8px;">
                    ${[1000, 1500, 2000, 3000].map(preset => `
                        <button type="button" onclick="updateStartingMoney(${preset})"
                            style="flex:1; padding:6px 4px; font-size:12px; font-weight:700; background:${startCash === preset ? "#2563eb" : "#ffffff"}; color:${startCash === preset ? "#ffffff" : "#0f172a"}; border-color:${startCash === preset ? "#2563eb" : "#cbd5e1"};">
                            $${preset}
                        </button>
                    `).join("")}
                </div>
                <input type="number" min="100" max="50000" step="50" value="${startCash}"
                    onchange="updateStartingMoney(this.value)"
                    style="padding:8px 10px; font-size:14px; font-weight:700;" />
            </div>
            <button onclick="startGame()" class="btn-primary">🚀 Start Game</button>
            <button onclick="leaveRoom()" style="margin-top:8px;">🚪 Leave Room</button>
        `;
    } else {
        html += `
            <div style="margin:12px 0; padding:10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:10px; font-size:13px; color:#1e40af;">
                💵 Starting Cash: <strong>$${startCash}</strong>
            </div>
            <p>Waiting for host to start the game...</p>
            <button onclick="leaveRoom()">🚪 Leave Room</button>
        `;
    }

    document.getElementById("game").innerHTML = html;
});

socket.on("gameState", (room) => {
    const lobby = document.getElementById("lobby");
    if (lobby) lobby.style.display = "none";

    if (activeRollTimer) {
        clearInterval(activeRollTimer);
        activeRollTimer = null;
    }

    if (room.rollId && room.rollId !== previousRollId) {
        previousRollId = room.rollId;
        isRollingDice = true;
        let ticks = 0;

        sfx.diceTick();

        activeRollTimer = setInterval(() => {
            ticks++;
            if (ticks >= 6) {
                clearInterval(activeRollTimer);
                activeRollTimer = null;
                isRollingDice = false;
                displayedDice = [
                    getDiceFace(room.lastDice[0]),
                    getDiceFace(room.lastDice[1])
                ];
                renderGame(room);
            } else {
                sfx.diceTick();
                displayedDice = [
                    getDiceFace(Math.floor(Math.random() * 6) + 1),
                    getDiceFace(Math.floor(Math.random() * 6) + 1)
                ];
                renderGame(room);
            }
        }, 80);
    } else {
        isRollingDice = false;
        if (room.lastDice && room.lastDice[0] > 0) {
            displayedDice = [
                getDiceFace(room.lastDice[0]),
                getDiceFace(room.lastDice[1])
            ];
        }
        renderGame(room);
    }
});
socket.on("winner", (player) => {
    document.getElementById("game").innerHTML = `
        <div style="text-align:center; padding:50px;">
            <h1 style="font-size:60px; color:gold;">🏆</h1>
            <h1>WINNER</h1>
            <h2>${player.name}</h2>
            <p style="font-size:20px;">Congratulations!</p>
            <button onclick="location.reload()" style="padding:12px 24px; font-size:18px; cursor:pointer;">
                Play Again
            </button>
        </div>
    `;
});

socket.on("errorMessage", (msg) => {
    alert(msg);
});

/* --- RENT & BOARD HELPERS --- */

function formatBuildings(houses) {
    if (!houses) return "";
    if (houses === 5) return "🏨";
    return "🏠".repeat(houses);
}

function getDisplayRent(boardData, tile, players = []) {
    if (tile.type !== "property") return "";
    if (tile.mortgaged) return "🏦 Mortgaged";

    if (tile.owner) {
        const owner = players.find(p => p.id === tile.owner);
        if (owner && owner.inJail) {
            return "🔒 $0 (Jail)";
        }
    }

    if (tile.color === "rail") {
        if (!tile.owner) return "💰 $25-$200";
        const ownedRails = boardData.filter(t => t.color === "rail" && t.owner === tile.owner && !t.mortgaged).length;
        return `💰 $${ownedRails > 0 ? 25 * Math.pow(2, ownedRails - 1) : 0}`;
    }

    if (tile.color === "utility") {
        if (!tile.owner) return "💰 4x-20x";
        const ownedUtils = boardData.filter(t => t.color === "utility" && t.owner === tile.owner && !t.mortgaged).length;
        const mult = ownedUtils === 1 ? 4 : ownedUtils === 2 ? 10 : 20;
        return `💰 ${mult}x 🎲`;
    }

    return `💰 $${tile.rent * Math.pow(2, tile.houses || 0)}`;
}

function getPlayerIcon(color) {
    const icons = {
        red: "🔴",
        blue: "🔵",
        green: "🟢",
        orange: "🟠",
        purple: "🟣",
        gold: "🟡"
    };
    return icons[color] || "⚪";
}

/* --- TILE-BY-TILE PAWN MOVEMENT & TRAIL --- */
const visualPositions = {};
const pathTrails = {};      // tileId -> expiry timestamp
const landedHighlights = {}; // tileId -> expiry timestamp
let pawnAnimTimer = null;

function syncVisualPositions(room) {
    const players = room.players || [];
    const activeIds = new Set(players.map(p => p.id));

    // Clean up disconnected/eliminated players
    Object.keys(visualPositions).forEach(id => {
        if (!activeIds.has(id)) delete visualPositions[id];
    });

    let needsStep = false;
    const now = Date.now();

    players.forEach(p => {
        if (visualPositions[p.id] === undefined) {
            visualPositions[p.id] = p.position;
            return;
        }
        if (visualPositions[p.id] !== p.position) {
            const forwardDist = (p.position - visualPositions[p.id] + 40) % 40;
            // Normal dice roll (1..12 steps) -> hop tile-by-tile; teleport/jail (>12) -> jump + highlight
            if (forwardDist > 0 && forwardDist <= 12) {
                needsStep = true;
            } else {
                visualPositions[p.id] = p.position;
                landedHighlights[p.position] = now + 2200;
            }
        }
    });

    if (needsStep && !pawnAnimTimer) {
        pawnAnimTimer = setInterval(() => {
            if (!gameState || !gameState.players) {
                clearInterval(pawnAnimTimer);
                pawnAnimTimer = null;
                return;
            }
            let stillMoving = false;
            let steppedThisTick = false;
            const tickNow = Date.now();

            gameState.players.forEach(p => {
                const cur = visualPositions[p.id];
                if (cur !== undefined && cur !== p.position) {
                    pathTrails[cur] = tickNow + 900;
                    const next = (cur + 1) % 40;
                    visualPositions[p.id] = next;
                    steppedThisTick = true;
                    if (next === p.position) {
                        landedHighlights[next] = tickNow + 2200;
                    } else {
                        stillMoving = true;
                    }
                }
            });

            if (steppedThisTick) {
                sfx.step();
            }

            renderBoard(gameState);

            if (!stillMoving) {
                clearInterval(pawnAnimTimer);
                pawnAnimTimer = null;
                // Clean up fading trail glow after animation settles
                setTimeout(() => {
                    if (gameState) renderBoard(gameState);
                }, 1000);
            }
        }, 115);
    }
}

/* --- TILE CENTER ICONS & COUNTRY FLAGS --- */
function getTileCenterIcon(tile) {
    // 1. Corners
    if (tile.id === 0) return `<div class="tile-emblem">🏁</div>`;
    if (tile.id === 10) return `<div class="tile-emblem">⛓️</div>`;
    if (tile.id === 20) return `<div class="tile-emblem">🏖️</div>`;
    if (tile.id === 30) return `<div class="tile-emblem">🚓</div>`;

    // 2. Special & Utility / Transport Tiles
    if (tile.type === "bonus") return `<div class="tile-emblem">🎁</div>`;
    if (tile.type === "tax") return `<div class="tile-emblem">💸</div>`;
    if (tile.name === "Airport") return `<div class="tile-emblem">✈️</div>`;
    if (tile.name === "Seaport") return `<div class="tile-emblem">🚢</div>`;
    if (tile.name === "Metro Hub") return `<div class="tile-emblem">🚆</div>`;
    if (tile.name === "International Terminal") return `<div class="tile-emblem">🛫</div>`;
    if (tile.name === "Power Grid") return `<div class="tile-emblem">⚡</div>`;
    if (tile.name === "Water Supply") return `<div class="tile-emblem">💧</div>`;
    if (tile.name === "Internet Backbone") return `<div class="tile-emblem">🌐</div>`;

    // 3. City -> ISO Country Code Map (renders crisp SVG flags on Windows/Mac/Mobile)
    const cityCountry = {
        "Dhaka": "bd", "Rangpur": "bd",
        "Bangkok": "th", "Pattaya": "th", "Phuket": "th",
        "Tokyo": "jp", "Osaka": "jp", "Kyoto": "jp",
        "Seoul": "kr", "Busan": "kr", "Incheon": "kr",
        "London": "gb", "Manchester": "gb", "Liverpool": "gb",
        "Paris": "fr", "Lyon": "fr", "Marseille": "fr",
        "New York": "us", "Chicago": "us", "Boston": "us",
        "Singapore": "sg",
        "Dubai": "ae",
        "Hong Kong": "hk"
    };

    const code = cityCountry[tile.name];
    if (code) {
        return `<img class="tile-flag" src="https://flagcdn.com/w80/${code}.png" alt="${tile.name}" loading="lazy" />`;
    }

    return "";
}

function renderBoard(room) {
    const players = room.players || [];
    const boardData = room.board || boardTiles;
    const board = document.getElementById("board");
    syncVisualPositions(room);
    const now = Date.now();

    const myPlayer = players.find(p => p.id === socket.id);
    const currentPlayer = players[room.currentTurn];
    const isMyTurn = currentPlayer && currentPlayer.id === socket.id;

    const isEliminated = (room.eliminated || []).some(p => p.id === socket.id);

    let actionButtons = "";
    if (room.winner) {
        const iWon = myPlayer && myPlayer.name === room.winner;
        actionButtons = iWon ? `
            <div style="text-align:center; padding:12px; background:#fff8e1; border:2px solid #ffb300; border-radius:10px; margin-top:8px;">
                <h2 style="margin:0 0 6px 0; color:#e65100;">🏆 ${room.winner} WINS!</h2>
                <p style="margin:0 0 10px 0;">All other players are bankrupt.</p>
                <button onclick="leaveRoom()" style="padding:8px 18px; font-size:15px; font-weight:bold; cursor:pointer; background:#2e7d32; color:white; border:none; border-radius:6px;">
                    🏠 Back to Main Menu
                </button>
            </div>
        ` : `
            <div style="text-align:center; padding:12px; background:#ffebee; border:2px solid #e53935; border-radius:10px; margin-top:8px;">
                <h2 style="margin:0 0 6px 0; color:#b71c1c;">💀 YOU WENT BANKRUPT!</h2>
                <p style="margin:0 0 10px 0;">Game Over — <strong>🏆 ${room.winner}</strong> won the match.</p>
                <button onclick="leaveRoom()" style="padding:8px 18px; font-size:15px; font-weight:bold; cursor:pointer; background:#c62828; color:white; border:none; border-radius:6px;">
                    🏠 Back to Main Menu
                </button>
            </div>
        `;
    } else if (isEliminated) {
        actionButtons = `
            <div style="text-align:center; padding:10px; background:#ffebee; border:1px solid #ef9a9a; border-radius:8px; margin-top:6px;">
                <div style="color:#b71c1c; font-weight:bold; margin-bottom:6px;">💀 You declared bankruptcy and are out!</div>
                <button onclick="leaveRoom()" style="padding:6px 14px; font-size:13px; font-weight:bold; cursor:pointer; background:#c62828; color:white; border:none; border-radius:6px;">
                    🏠 Back to Main Menu
                </button>
            </div>
        `;
    } else if (isMyTurn && myPlayer) {
        if (myPlayer.money <= 0) {
            actionButtons = `
                <div style="color:#b71c1c; font-weight:bold; margin-bottom:6px;">
                    ⚠️ You are in debt ($${myPlayer.money})! Break houses, mortgage properties, or declare bankruptcy.
                </div>
            `;
        } else if (!room.hasRolled) {
            if (myPlayer.inJail) {
                actionButtons = `
                    <button onclick="rollDice()">🎲 Roll Doubles (Escape Jail)</button>
                    ${myPlayer.jailCards > 0 ? `<button onclick="useJailCard()" style="background:#e8f5e9; font-weight:bold;">🎟️ Use Jail Free Card (${myPlayer.jailCards})</button>` : ""}
                    ${myPlayer.money >= 50 ? `<button onclick="payBail()">🔓 Pay $50 Bail</button>` : ""}
                `;
            } else {
                const label = room.doublesCount > 0 ? "🎲 Roll Again (Doubles!)" : "🎲 Roll Dice";
                actionButtons = `<button onclick="rollDice()">${label}</button>`;
            }
        } else {
            actionButtons = `<button onclick="endTurn()">✅ End Turn</button>`;
        }

        if (room.players.length > 1) {
            if (room.pendingTrade) {
                actionButtons += `<button disabled style="opacity:0.55; cursor:not-allowed;" title="Wait for the current trade to finish">⏳ Trade in Progress...</button>`;
            } else if (!room.pendingAuction) {
                actionButtons += `<button onclick="openTradeModal()">🤝 Propose Trade</button>`;
            }
        }
    } else if (currentPlayer) {
        actionButtons = `<p>Waiting for <strong>${currentPlayer.name}</strong>...</p>`;
    }

    const centerHtml = (currentPlayer || room.winner) ? `
        <div class="center-arena">
            <div class="center-top">
                <div style="display:flex; align-items:center; justify-content:center; gap:10px;">
                    <h2>CYNOPOLY • Room ${currentRoom || ""}</h2>
                    <button onclick="toggleSoundMute()" title="Toggle Sound" style="padding:3px 9px; font-size:13px; border-radius:8px; background:#1e293b; color:#f8fafc; border:1px solid #475569;">
                        ${soundMuted ? "🔇" : "🔊"}
                    </button>
                </div>
                ${room.winner ? `
                    <div style="font-size:18px; font-weight:bold; color:white; background:#f57c00; padding:6px 16px; border-radius:8px; display:inline-block; margin-top:6px;">
                        👑 GAME OVER
                    </div>
                ` : `
                    <div style="font-size:18px; font-weight:bold; color:white; background:${currentPlayer.color}; padding:6px 16px; border-radius:8px; display:inline-block; margin-top:6px;">
                        ${isMyTurn ? "👉 YOUR TURN" : `⏳ ${currentPlayer.name}'S TURN`}
                    </div>
                `}
            </div>

            <div class="center-middle">
                ${!room.winner ? `
                    <div class="dice-box ${isRollingDice ? "rolling" : ""}">
                        <span>${displayedDice[0]}</span>
                        <span>${displayedDice[1]}</span>
                    </div>
                ` : ""}
                <div class="center-event-msg">
                    ${room.eventMessage || ""}
                </div>
                <div class="action-bar">
                    ${actionButtons}
                </div>
            </div>

            <div class="activity-log">
                <strong>📜 Game Log</strong>
                ${(room.logs || []).map(entry => `<div>${entry}</div>`).join("")}
            </div>
        </div>
    ` : "";

    const layout = [
        20,21,22,23,24,25,26,27,28,29,30,
        19,null,null,null,null,null,null,null,null,null,31,
        18,null,null,null,null,null,null,null,null,null,32,
        17,null,null,null,null,null,null,null,null,null,33,
        16,null,null,null,null,null,null,null,null,null,34,
        15,null,null,null,null,null,null,null,null,null,35,
        14,null,null,null,null,null,null,null,null,null,36,
        13,null,null,null,null,null,null,null,null,null,37,
        12,null,null,null,null,null,null,null,null,null,38,
        11,null,null,null,null,null,null,null,null,null,39,
        10,9,8,7,6,5,4,3,2,1,0
    ];

    let html = `<div class="board-grid">`;
    let centerInserted = false;

    layout.forEach(index => {
        if (index === null) {
            if (!centerInserted) {
                html += centerHtml;
                centerInserted = true;
            }
            return;
        }

        const tile = boardData[index];
        const playersHere = players.filter(p => (visualPositions[p.id] ?? p.position) === tile.id);
        const owner = tile.owner ? players.find(p => p.id === tile.owner) : null;
        const isCorner = [0, 10, 20, 30].includes(tile.id);
        const tileType = tile.type || (isCorner ? "corner" : "");
        const isTrail = (pathTrails[tile.id] || 0) > now;
        const isLanded = (landedHighlights[tile.id] || 0) > now;

        html += `
        <div class="tile ${tile.color || ""} ${tileType} ${isCorner ? "corner-tile" : ""} ${tile.mortgaged ? "mortgaged" : ""} ${isTrail ? "tile-trail" : ""} ${isLanded ? "tile-landed" : ""}" onclick="showProperty(${tile.id})">
            <div class="tile-header">
                <span class="tile-num">${tile.id}</span>
                <span class="tile-name">${tile.name}</span>
            </div>

            <div class="tile-body">
                ${getTileCenterIcon(tile)}
                ${tile.color && tile.color !== "rail" && tile.color !== "utility" && tile.houses > 0 ? `
                    <div class="houses-line">${formatBuildings(tile.houses)}</div>
                ` : ""}
                ${playersHere.length > 0 ? `
                    <div class="tokens-row ${playersHere.length > 1 ? "multi-pawns" : ""}">
                        ${playersHere.map(p => {
                            const isMovingTurn = currentPlayer && currentPlayer.id === p.id;
                            const label = playersHere.length > 1 ? p.name.slice(0, 2).toUpperCase() : p.name.slice(0, 3).toUpperCase();
                            return `
                                <span class="player-pawn ${isMovingTurn ? "active-pawn" : ""}" style="background:${p.color};" title="${p.name}">
                                    ${label}${p.inJail ? "🔒" : ""}
                                </span>
                            `;
                        }).join("")}
                    </div>
                ` : ""}
            </div>

            <div class="tile-footer">
                ${owner ? `<div class="owner-tag" style="background:${owner.color};">👑 ${owner.name}</div>` : ""}
                ${tile.id === 20 && (room.vacationJackpot || 0) > 0 ? `
                    <div class="rent-line" style="color:#15803d; font-weight:800;">💰 $${room.vacationJackpot}</div>
                ` : `
                    <div class="rent-line">${getDisplayRent(boardData, tile, players)}</div>
                `}
            </div>
        </div>
        `;
    });

    html += `</div>`;
    board.innerHTML = html;
}
function renderGame(room) {
    gameState = room;
    const myPlayer = room.players.find(p => p.id === socket.id);
    const eliminatedMe = (room.eliminated || []).find(p => p.id === socket.id);
    if (myPlayer) myPlayerName = myPlayer.name;
    else if (eliminatedMe) myPlayerName = eliminatedMe.name;

    const currentPlayer = room.players[room.currentTurn];
    if ((!myPlayer && !eliminatedMe) || !currentPlayer) return;

    // Clear top lobby container since controls now live inside the board center
    document.getElementById("game").innerHTML = "";

    let playerHtml = "";
    room.players.forEach(player => {
        const ownedProperties = room.board.filter(tile => tile.owner === player.id);
        const isCurrentTurn = !room.winner && player.id === currentPlayer.id;

        playerHtml += `
        <div class="player-card-compact ${isCurrentTurn ? "is-turn" : ""}" style="border-left-color:${player.color};">
            <div class="player-card-top">
                <span>
                    ${player.name}
                    ${player.disconnected ? `<span style="color:#fb923c; font-size:11px;">(📡)</span>` : ""}
                    ${player.inJail ? `<span style="color:#f87171; font-size:11px;">🔒</span>` : ""}
                </span>
                <span style="color:${player.money <= 0 ? "#f87171" : "#4ade80"};">
                    $${player.money}
                </span>
            </div>
            <div style="font-size:11.5px; color:#94a3b8;">
                📍 ${room.board[player.position]?.name || "Tile " + player.position}
                ${player.jailCards > 0 ? ` • 🎟️ ×${player.jailCards}` : ""}
            </div>
            ${ownedProperties.length > 0 ? `
                <div class="player-prop-chips">
                    ${ownedProperties.map(tile => `
                        <span class="prop-chip" onclick="showProperty(${tile.id})" title="${tile.name}">
                            <span class="prop-chip-dot" style="background:${tile.color || "#64748b"};"></span>
                            ${tile.name}${tile.houses ? ` ${formatBuildings(tile.houses)}` : ""}${tile.mortgaged ? " 🏦" : ""}
                        </span>
                    `).join("")}
                </div>
            ` : ""}
            ${player.id === socket.id && !room.winner ? `
                <div style="margin-top:8px; padding-top:6px; border-top:1px dashed #334155;">
                    <button onclick="declareBankruptcy()" style="background:#450a0a; color:#fca5a5; border:1px solid #991b1b; font-size:11px; padding:3px 8px; border-radius:6px; cursor:pointer; width:100%;">
                        🏳️ Declare Bankruptcy
                    </button>
                </div>
            ` : ""}
        </div>
        `;
    });

    if (room.eliminated && room.eliminated.length > 0) {
        playerHtml += `<div style="margin-top:10px; padding:8px; border-top:1px solid #ddd; color:#777; font-size:13px;">
            <strong>💀 Bankrupt:</strong> ${room.eliminated.map(p => p.name).join(", ")}
        </div>`;
    }

    document.getElementById("playerPanel").innerHTML = `<h3>Players</h3>${playerHtml}`;

    renderBoard(room);
    showProperty(selectedTileId !== null ? selectedTileId : (myPlayer ? myPlayer.position : 0));
    renderTradeModal(room);
    renderAuctionModal(room);
    checkEventSounds(room);
}
/* --- PLAYER ACTIONS --- */

function rollDice() {
    selectedTileId = null;
    socket.emit("rollDice", currentRoom);
}

function payBail() {
    socket.emit("payBail", currentRoom);
}

function useJailCard() {
    socket.emit("useJailCard", currentRoom);
}

function endTurn() {
    socket.emit("endTurn", currentRoom);
}

function declareBankruptcy() {
    const confirmed = confirm(
        "⚠️ Are you sure you want to declare bankruptcy?\n\nAll your properties will be reset and you will be eliminated from this match."
    );
    if (!confirmed) return;

    localStorage.removeItem("cynopoly_activeRoom");
    socket.emit("declareBankruptcy", currentRoom);
}
function getHouseCost(tile) {
    const tierCosts = {
        brown: 50,
        lightblue: 50,
        pink: 100,
        orange: 100,
        red: 150,
        yellow: 150,
        green: 200,
        blue: 200
    };
    return tierCosts[tile.color] || 100;
}

function showProperty(tileId) {
    if (!gameState || !gameState.board) return;
    selectedTileId = tileId;

    const tile = gameState.board[tileId];
    if (!tile) return;

    const myPlayer = gameState.players.find(p => p.id === socket.id);
    const currentPlayer = gameState.players[gameState.currentTurn];
    const isMyTurn = currentPlayer && currentPlayer.id === socket.id;

    const sameColorTiles = gameState.board.filter(t => t.type === "property" && t.color === tile.color);
    const ownsFullSet = sameColorTiles.every(t => t.owner === socket.id && !t.mortgaged);

    const minHousesInSet = sameColorTiles.length > 0
        ? Math.min(...sameColorTiles.map(t => t.houses || 0))
        : 0;

    const maxHousesInSet = sameColorTiles.length > 0
        ? Math.max(...sameColorTiles.map(t => t.houses || 0))
        : 0;

    const isEvenToBuild = (tile.houses || 0) === minHousesInSet;
    const isEvenToSell = (tile.houses || 0) === maxHousesInSet;

    const buildCost = getHouseCost(tile);
    const breakRefund = Math.floor(buildCost / 2);

    const canBuy = isMyTurn &&
        myPlayer &&
        !myPlayer.inJail &&
        tile.id === myPlayer.position &&
        tile.type === "property" &&
        !tile.owner &&
        myPlayer.money >= tile.price;

    const canAuction = isMyTurn &&
        myPlayer &&
        !myPlayer.inJail &&
        !gameState.auctionResolved &&
        tile.id === myPlayer.position &&
        tile.type === "property" &&
        !tile.owner;

    const canBuild = isMyTurn &&
        tile.type === "property" &&
        !tile.mortgaged &&
        tile.owner === socket.id &&
        tile.color !== "rail" &&
        tile.color !== "utility" &&
        ownsFullSet &&
        isEvenToBuild &&
        tile.houses < 5 &&
        myPlayer.money >= buildCost;

    const canSellHouse = isMyTurn &&
        tile.type === "property" &&
        tile.owner === socket.id &&
        tile.houses > 0 &&
        isEvenToSell;

    const mortgageValue = tile.price ? Math.floor(tile.price / 2) : 0;
    const unmortgageCost = Math.ceil(mortgageValue * 1.1);

    const canMortgage = isMyTurn &&
        tile.type === "property" &&
        tile.owner === socket.id &&
        (!tile.houses || tile.houses === 0) &&
        (!tile.mortgaged || myPlayer.money >= unmortgageCost);

    let rentDetails = "";
    if (tile.type === "property") {
        if (tile.color === "rail") {
            rentDetails = `<p>Rent: $25 (1) / $50 (2) / $100 (3) / $200 (4)</p>`;
        } else if (tile.color === "utility") {
            rentDetails = `<p>Rent: 4× dice (1) / 10× dice (2) / 20× dice (3)</p>`;
        } else {
            const currentRent = tile.rent * Math.pow(2, tile.houses || 0);
            rentDetails = `
                <p>Base Rent: $${tile.rent}</p>
                <p>Current Rent: $${currentRent}</p>
                <p>House Cost: $${buildCost} (Break: +$${breakRefund})</p>
            `;
        }
    }

    document.getElementById("propertyPanel").innerHTML = `
        <h3>${tile.name} ${tile.mortgaged ? "(🏦 Mortgaged)" : ""}</h3>
        <p>Type: ${tile.type}</p>
        ${tile.price ? `<p>Price: $${tile.price}</p>` : ""}
        ${rentDetails}
        ${tile.type === "property" && tile.color !== "rail" && tile.color !== "utility"
            ? `<p>Buildings: ${tile.houses ? formatBuildings(tile.houses) : "None"}</p>`
            : ""}
        ${tile.type === "property"
            ? `<p>Owner: ${tile.owner ? roomOwnerName(tile.owner) : "Nobody"}</p>`
            : ""}

        <div style="display:flex; flex-direction:column; gap:8px; margin-top:10px;">
            ${canBuy ? `<button onclick="buyPropertySelected()">🛒 Buy Property ($${tile.price})</button>` : ""}
            ${canAuction ? `<button onclick="triggerAuction()" style="background:#fff3e0;">🔨 Auction Property</button>` : ""}
            ${canBuild ? `<button onclick="buildHouseSelected()">${tile.houses === 4 ? `🏨 Upgrade to Hotel ($${buildCost})` : `🏠 Build House ($${buildCost})`}</button>` : ""}
            ${canSellHouse ? `<button onclick="sellHouseSelected()">🔨 Break House (+$${breakRefund})</button>` : ""}
            ${canMortgage ? `<button onclick="toggleMortgageSelected()">${tile.mortgaged ? `🔓 Unmortgage (-$${unmortgageCost})` : `🏦 Mortgage (+$${mortgageValue})`}</button>` : ""}
        </div>

        ${tile.type === "property" && tile.owner === socket.id && tile.color !== "rail" && tile.color !== "utility" && !ownsFullSet
            ? `<p><em>Own all unmortgaged ${tile.color} properties to build.</em></p>`
            : ""}

        ${tile.type === "property" && tile.owner === socket.id && tile.color !== "rail" && tile.color !== "utility" && ownsFullSet && !isEvenToBuild && tile.houses < 5
            ? `<p><em>Build evenly: add houses to your other ${tile.color} properties first.</em></p>`
            : ""}
    `;
}
function buyPropertySelected() {
    socket.emit("buyProperty", {
        roomCode: currentRoom,
        tileId: selectedTileId
    });
}

function buildHouseSelected() {
    if (selectedTileId === null) return;
    socket.emit("buildHouse", {
        roomCode: currentRoom,
        tileId: selectedTileId
    });
}

function sellHouseSelected() {
    if (selectedTileId === null) return;
    socket.emit("sellHouse", {
        roomCode: currentRoom,
        tileId: selectedTileId
    });
}

function toggleMortgageSelected() {
    if (selectedTileId === null) return;
    socket.emit("toggleMortgage", {
        roomCode: currentRoom,
        tileId: selectedTileId
    });
}

function roomOwnerName(ownerId) {
    const player = gameState.players.find(p => p.id === ownerId);
    return player ? player.name : "Unknown";
}

function getDiceFace(value) {
    const faces = { 1: "⚀", 2: "⚁", 3: "⚂", 4: "⚃", 5: "⚄", 6: "⚅" };
    return faces[value] || "🎲";
}
/* --- DEV CONSOLE HELPERS (Press F12 -> Console) --- */
const DEV_SETS = {
    brown: [1, 2],
    lightblue: [5, 6, 8],
    pink: [11, 12, 13],
    orange: [15, 16, 18],
    red: [21, 22, 23],
    yellow: [25, 26, 28],
    green: [31, 32, 33],
    darkblue: [35, 36, 39],
    rail: [4, 14, 24, 34],
    utility: [9, 19, 29]
};

window.dev = {
    roll: (d1, d2) => socket.emit("devCommand", { roomCode: currentRoom, cmd: "roll", arg1: d1, arg2: d2 }),
    tp: (tileId) => socket.emit("devCommand", { roomCode: currentRoom, cmd: "tp", arg1: tileId }),
    money: (amount) => socket.emit("devCommand", { roomCode: currentRoom, cmd: "money", arg1: amount }),
    jailCard: (count = 1) => socket.emit("devCommand", { roomCode: currentRoom, cmd: "jailCard", arg1: count }),
    ownSet: (color) => {
        const key = String(color).toLowerCase();
        const ids = DEV_SETS[key] || [];
        socket.emit("devCommand", { roomCode: currentRoom, cmd: "ownSet", arg1: key, arg2: ids });
    }
};

/* --- P2P TRADING UI --- */

let tradeModalOpen = false;
let selectedTradePartnerId = null;

function openTradeModal() {
    if (!gameState) return;
    const otherPlayers = gameState.players.filter(p => p.id !== socket.id);
    if (otherPlayers.length === 0) return;

    tradeModalOpen = true;
    selectedTradePartnerId = otherPlayers[0].id;
    renderTradeModal(gameState);
}

function closeTradeModal() {
    tradeModalOpen = false;
    const modal = document.getElementById("tradeModal");
    if (modal) modal.style.display = "none";
}

function changeTradePartner(partnerId) {
    selectedTradePartnerId = partnerId;
    renderTradeModal(gameState);
}

function renderTradeModal(room) {
    const modal = document.getElementById("tradeModal");
    if (!modal || !room) return;

    // 1. Incoming or outgoing pending trade takes priority
    if (room.pendingTrade) {
        const trade = room.pendingTrade;
        const isRecipient = trade.toId === socket.id;
        const isSender = trade.fromId === socket.id;

        if (!isRecipient && !isSender) {
            modal.style.display = "none";
            return;
        }

        const renderTilePill = (id) => {
            const tile = room.board[id];
            if (!tile) return `<div class="trade-pill">Tile ${id}</div>`;
            return `
                <div class="trade-pill">
                    <span class="trade-dot ${tile.color || ""}" style="background:${tile.color || "#64748b"};"></span>
                    <span>${tile.name}</span>
                    ${tile.mortgaged ? `<span class="mort-badge">🏦 Mortgaged</span>` : ""}
                </div>
            `;
        };

        modal.style.display = "flex";
        modal.innerHTML = `
            <div class="trade-box">
                <div class="trade-header">
                    <div>
                        <span class="trade-badge">${isRecipient ? "INCOMING OFFER" : "AWAITING RESPONSE"}</span>
                        <h2>🤝 ${isRecipient ? `${trade.fromName} wants to trade` : `Offer sent to ${trade.toName}`}</h2>
                    </div>
                </div>

                <div class="trade-columns">
                    <div class="trade-col offer-side">
                        <div class="trade-col-title">📤 ${trade.fromName} Gives</div>
                        <div class="trade-stat">💵 Cash: <strong>$${trade.offerCash}</strong></div>
                        ${trade.offerJailCards ? `<div class="trade-stat">🎟️ Jail Free Cards: <strong>${trade.offerJailCards}</strong></div>` : ""}
                        <div class="trade-sublabel">Properties (${trade.offerTileIds.length})</div>
                        <div class="trade-pill-list">
                            ${trade.offerTileIds.length ? trade.offerTileIds.map(renderTilePill).join("") : `<div class="trade-empty">No properties</div>`}
                        </div>
                    </div>

                    <div class="trade-col request-side">
                        <div class="trade-col-title">📥 ${trade.toName} Gives</div>
                        <div class="trade-stat">💵 Cash: <strong>$${trade.requestCash}</strong></div>
                        ${trade.requestJailCards ? `<div class="trade-stat">🎟️ Jail Free Cards: <strong>${trade.requestJailCards}</strong></div>` : ""}
                        <div class="trade-sublabel">Properties (${trade.requestTileIds.length})</div>
                        <div class="trade-pill-list">
                            ${trade.requestTileIds.length ? trade.requestTileIds.map(renderTilePill).join("") : `<div class="trade-empty">No properties</div>`}
                        </div>
                    </div>
                </div>

                <div class="trade-actions">
                    ${isRecipient ? `
                        <button class="btn-trade-accept" onclick="respondTrade(true)">✅ Accept Trade</button>
                        <button class="btn-trade-reject" onclick="respondTrade(false)">❌ Reject</button>
                    ` : `
                        <button class="btn-trade-cancel" onclick="cancelTrade()">🚫 Cancel Offer</button>
                    `}
                </div>
            </div>
        `;
        return;
    }

    // 2. Trade builder modal for current turn player
    const currentPlayer = room.players[room.currentTurn];
    if (!tradeModalOpen || !currentPlayer || currentPlayer.id !== socket.id) {
        modal.style.display = "none";
        return;
    }

    const myPlayer = room.players.find(p => p.id === socket.id);
    const otherPlayers = room.players.filter(p => p.id !== socket.id);
    if (!myPlayer || otherPlayers.length === 0) {
        modal.style.display = "none";
        return;
    }

    if (!otherPlayers.some(p => p.id === selectedTradePartnerId)) {
        selectedTradePartnerId = otherPlayers[0].id;
    }

    const partner = otherPlayers.find(p => p.id === selectedTradePartnerId);
    const hasSetBuildings = (color) =>
        color && room.board.some(b => b.color === color && (b.houses || 0) > 0);

    

    const myTradable = room.board.filter(t =>
        t.type === "property" && t.owner === myPlayer.id && !hasSetBuildings(t.color)
    );
    const partnerTradable = room.board.filter(t =>
        t.type === "property" && t.owner === partner.id && !hasSetBuildings(t.color)
    );

    modal.style.display = "flex";
    modal.innerHTML = `
        <div class="trade-box">
            <div class="trade-header">
                <div>
                    <span class="trade-badge">DEAL BUILDER</span>
                    <h2>🤝 Propose a Trade</h2>
                </div>
                <div class="trade-partner-select">
                    <label>Trading With</label>
                    <select onchange="changeTradePartner(this.value)">
                        ${otherPlayers.map(p => `<option value="${p.id}" ${p.id === partner.id ? "selected" : ""}>${p.name} ($${p.money})</option>`).join("")}
                    </select>
                </div>
            </div>

            <div class="trade-columns">
                <div class="trade-col offer-side">
                    <div class="trade-col-title">📤 You Give (${myPlayer.name})</div>

                    <div class="trade-field">
                        <label>💵 Cash <span>(Max $${Math.max(0, myPlayer.money)})</span></label>
                        <input id="tradeOfferCash" type="number" min="0" max="${Math.max(0, myPlayer.money)}" value="0" ${myPlayer.money <= 0 ? "disabled" : ""}>
                    </div>

                    ${(myPlayer.jailCards || 0) > 0 ? `
                        <div class="trade-field">
                            <label>🎟️ Jail Free Cards <span>(Max ${myPlayer.jailCards})</span></label>
                            <input id="tradeOfferJailCards" type="number" min="0" max="${myPlayer.jailCards}" value="0">
                        </div>
                    ` : ""}

                    <div class="trade-sublabel">Your Properties (0 houses)</div>
                    <div class="trade-prop-list">
                        ${myTradable.length === 0 ? `<div class="trade-empty">No tradable properties</div>` : myTradable.map(t => `
                            <label class="trade-prop-item">
                                <input type="checkbox" class="offer-tile-cb" value="${t.id}">
                                <span class="trade-dot ${t.color || ""}" style="background:${t.color || "#64748b"};"></span>
                                <span class="trade-prop-name">${t.name}</span>
                                ${t.mortgaged ? `<span class="mort-badge">🏦</span>` : ""}
                            </label>
                        `).join("")}
                    </div>
                </div>

                <div class="trade-col request-side">
                    <div class="trade-col-title">📥 You Receive (${partner.name})</div>

                    <div class="trade-field">
                        <label>💵 Cash <span>(Max $${Math.max(0, partner.money)})</span></label>
                        <input id="tradeRequestCash" type="number" min="0" max="${Math.max(0, partner.money)}" value="0" ${partner.money <= 0 ? "disabled" : ""}>
                    </div>

                    ${(partner.jailCards || 0) > 0 ? `
                        <div class="trade-field">
                            <label>🎟️ Jail Free Cards <span>(Max ${partner.jailCards})</span></label>
                            <input id="tradeRequestJailCards" type="number" min="0" max="${partner.jailCards}" value="0">
                        </div>
                    ` : ""}

                    <div class="trade-sublabel">${partner.name}'s Properties (0 houses)</div>
                    <div class="trade-prop-list">
                        ${partnerTradable.length === 0 ? `<div class="trade-empty">No tradable properties</div>` : partnerTradable.map(t => `
                            <label class="trade-prop-item">
                                <input type="checkbox" class="request-tile-cb" value="${t.id}">
                                <span class="trade-dot ${t.color || ""}" style="background:${t.color || "#64748b"};"></span>
                                <span class="trade-prop-name">${t.name}</span>
                                ${t.mortgaged ? `<span class="mort-badge">🏦</span>` : ""}
                            </label>
                        `).join("")}
                    </div>
                </div>
            </div>

            <div class="trade-actions">
                <button class="btn-trade-cancel" onclick="closeTradeModal()">Cancel</button>
                <button class="btn-trade-send" onclick="submitTradeProposal()">📨 Send Offer</button>
            </div>
        </div>
    `;
}
function submitTradeProposal() {
    const offerCash = Number(document.getElementById("tradeOfferCash")?.value) || 0;
    const requestCash = Number(document.getElementById("tradeRequestCash")?.value) || 0;
    const offerJailCards = Number(document.getElementById("tradeOfferJailCards")?.value) || 0;
    const requestJailCards = Number(document.getElementById("tradeRequestJailCards")?.value) || 0;

    const offerTileIds = Array.from(document.querySelectorAll(".offer-tile-cb:checked")).map(cb => Number(cb.value));
    const requestTileIds = Array.from(document.querySelectorAll(".request-tile-cb:checked")).map(cb => Number(cb.value));

    tradeModalOpen = false;

    socket.emit("proposeTrade", {
        roomCode: currentRoom,
        toPlayerId: selectedTradePartnerId,
        offerCash,
        requestCash,
        offerJailCards,
        requestJailCards,
        offerTileIds,
        requestTileIds
    });
}

function respondTrade(accept) {
    socket.emit("respondTrade", {
        roomCode: currentRoom,
        accept
    });
}

function cancelTrade() {
    socket.emit("cancelTrade", currentRoom);
}

/* --- PROPERTY AUCTION UI --- */

let auctionCountdownInterval = null;

function triggerAuction() {
    socket.emit("triggerAuction", currentRoom);
}

function placeBid(amount) {
    socket.emit("placeBid", {
        roomCode: currentRoom,
        amount
    });
}

function placeCustomBid() {
    const val = Number(document.getElementById("customBidInput")?.value) || 0;
    placeBid(val);
}

function updateAuctionTimerText() {
    const timerEl = document.getElementById("auctionTimerText");
    if (!timerEl || !gameState || !gameState.pendingAuction) return;

    const remainingMs = Math.max(0, gameState.pendingAuction.endsAt - Date.now());
    const seconds = (remainingMs / 1000).toFixed(1);
    timerEl.textContent = `⏳ ${seconds}s remaining`;
    timerEl.style.color = remainingMs <= 3000 ? "crimson" : "#e65100";
}

function renderAuctionModal(room) {
    const modal = document.getElementById("auctionModal");
    if (!modal || !room || !room.pendingAuction) {
        if (modal) modal.style.display = "none";
        if (auctionCountdownInterval) {
            clearInterval(auctionCountdownInterval);
            auctionCountdownInterval = null;
        }
        return;
    }

    const auction = room.pendingAuction;
    const myPlayer = room.players.find(p => p.id === socket.id);
    if (!myPlayer) return;

    const isHighestBidder = auction.highestBidderId === socket.id;
    const minBid = auction.highestBid === 0 ? 10 : auction.highestBid + 10;
    const canAffordMin = myPlayer.money >= minBid;

    modal.style.display = "flex";
    modal.innerHTML = `
        <div class="trade-box" style="text-align:center;">
            <h2 style="margin:0 0 8px 0;">🔨 LIVE PROPERTY AUCTION</h2>

            <div id="auctionTimerText" style="font-size:24px; font-weight:bold; margin-bottom:12px;">
                ⏳ 10.0s remaining
            </div>

            <div style="padding:12px; border:2px solid #333; border-top:12px solid ${auction.tileColor || "#333"}; border-radius:8px; background:#fafafa; margin-bottom:14px;">
                <h3 style="margin:4px 0;">${auction.tileName}</h3>
                <p style="margin:4px 0;">Listed Price: <strong>$${auction.tilePrice}</strong></p>
            </div>

            <div style="padding:10px; background:#e8f5e9; border:2px solid #2e7d32; border-radius:8px; margin-bottom:14px;">
                <div style="font-size:22px; font-weight:bold; color:#1b5e20;">
                    Highest Bid: $${auction.highestBid}
                </div>
                <div style="font-size:16px; margin-top:4px;">
                    Leader: <strong>${auction.highestBidderName}</strong> ${isHighestBidder ? "👑 (You)" : ""}
                </div>
            </div>

            <div style="margin-bottom:10px;">
                Your Cash: <strong>$${myPlayer.money}</strong> • Next Min Bid: <strong>$${minBid}</strong>
            </div>

            ${canAffordMin ? `
                <div style="display:flex; justify-content:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
                    <button onclick="placeBid(${minBid})" style="padding:10px 16px; font-size:15px; font-weight:bold; background:#ffe082; cursor:pointer;">
                        Bid $${minBid}
                    </button>
                    ${myPlayer.money >= minBid + 40 ? `
                        <button onclick="placeBid(${minBid + 40})" style="padding:10px 16px; font-size:15px; font-weight:bold; background:#ffe082; cursor:pointer;">
                            Bid $${minBid + 40}
                        </button>` : ""}
                    ${myPlayer.money >= minBid + 90 ? `
                        <button onclick="placeBid(${minBid + 90})" style="padding:10px 16px; font-size:15px; font-weight:bold; background:#ffe082; cursor:pointer;">
                            Bid $${minBid + 90}
                        </button>` : ""}
                </div>
                <div>
                    <input id="customBidInput" type="number" min="${minBid}" max="${myPlayer.money}" value="${minBid}" style="width:100px; padding:6px; font-size:15px;">
                    <button onclick="placeCustomBid()" style="padding:7px 14px; font-size:15px; cursor:pointer;">Custom Bid</button>
                </div>
            ` : `<p style="color:crimson; font-weight:bold;">Not enough cash to place a higher bid!</p>`}
        </div>
    `;

    updateAuctionTimerText();
    if (!auctionCountdownInterval) {
        auctionCountdownInterval = setInterval(updateAuctionTimerText, 100);
    }
}