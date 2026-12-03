const crypto = require("crypto");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const PLAYER_COLORS = ["red", "blue", "green", "orange", "purple", "gold"];
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = {};
const disconnectTimers = new Map(); // Stores Timeout objects outside `rooms`
const auctionTimers = {};

function clearDisconnectTimer(roomCode, player) {
    if (!player) return;
    const keys = [
        player.token ? `${roomCode}:${player.token}` : null,
        player.id ? `${roomCode}:${player.id}` : null
    ].filter(Boolean);

    for (const key of keys) {
        if (disconnectTimers.has(key)) {
            clearTimeout(disconnectTimers.get(key));
            disconnectTimers.delete(key);
        }
    }
}

const board = [
    { id: 0, name: "GO", type: "go" },
    { id: 1, name: "Dhaka", type: "property", color: "brown", price: 60, rent: 10, houses: 0, mortgaged: false, owner: null },
    { id: 2, name: "Rangpur", type: "property", color: "brown", price: 60, rent: 10, houses: 0, mortgaged: false, owner: null },
    { id: 3, name: "Tax", type: "tax", amount: 100 },
    { id: 4, name: "Airport", type: "property", color: "rail", price: 200, rent: 25, mortgaged: false, owner: null },
    { id: 5, name: "Bangkok", type: "property", color: "lightblue", price: 100, rent: 20, houses: 0, mortgaged: false, owner: null },
    { id: 6, name: "Pattaya", type: "property", color: "lightblue", price: 100, rent: 20, houses: 0, mortgaged: false, owner: null },
    { id: 7, name: "Bonus", type: "bonus" },
    { id: 8, name: "Phuket", type: "property", color: "lightblue", price: 120, rent: 24, houses: 0, mortgaged: false, owner: null },
    { id: 9, name: "Power Grid", type: "property", color: "utility", price: 150, rent: 30, mortgaged: false, owner: null },
    { id: 10, name: "JAIL", type: "jail" },
    { id: 11, name: "Tokyo", type: "property", color: "pink", price: 140, rent: 28, houses: 0, mortgaged: false, owner: null },
    { id: 12, name: "Osaka", type: "property", color: "pink", price: 140, rent: 28, houses: 0, mortgaged: false, owner: null },
    { id: 13, name: "Kyoto", type: "property", color: "pink", price: 160, rent: 32, houses: 0, mortgaged: false, owner: null },
    { id: 14, name: "Seaport", type: "property", color: "rail", price: 200, rent: 25, mortgaged: false, owner: null },
    { id: 15, name: "Seoul", type: "property", color: "orange", price: 180, rent: 36, houses: 0, mortgaged: false, owner: null },
    { id: 16, name: "Busan", type: "property", color: "orange", price: 180, rent: 36, houses: 0, mortgaged: false, owner: null },
    { id: 17, name: "Bonus", type: "bonus" },
    { id: 18, name: "Incheon", type: "property", color: "orange", price: 200, rent: 40, houses: 0, mortgaged: false, owner: null },
    { id: 19, name: "Water Supply", type: "property", color: "utility", price: 150, rent: 30, mortgaged: false, owner: null },
    { id: 20, name: "Vacation", type: "free" },
    { id: 21, name: "London", type: "property", color: "red", price: 220, rent: 44, houses: 0, mortgaged: false, owner: null },
    { id: 22, name: "Manchester", type: "property", color: "red", price: 220, rent: 44, houses: 0, mortgaged: false, owner: null },
    { id: 23, name: "Liverpool", type: "property", color: "red", price: 240, rent: 48, houses: 0, mortgaged: false, owner: null },
    { id: 24, name: "Metro Hub", type: "property", color: "rail", price: 200, rent: 25, mortgaged: false, owner: null },
    { id: 25, name: "Paris", type: "property", color: "yellow", price: 260, rent: 52, houses: 0, mortgaged: false, owner: null },
    { id: 26, name: "Lyon", type: "property", color: "yellow", price: 260, rent: 52, houses: 0, mortgaged: false, owner: null },
    { id: 27, name: "Bonus", type: "bonus" },
    { id: 28, name: "Marseille", type: "property", color: "yellow", price: 280, rent: 56, houses: 0, mortgaged: false, owner: null },
    { id: 29, name: "Internet Backbone", type: "property", color: "utility", price: 150, rent: 30, mortgaged: false, owner: null },
    { id: 30, name: "GO TO JAIL", type: "gotojail" },
    { id: 31, name: "New York", type: "property", color: "green", price: 300, rent: 60, houses: 0, mortgaged: false, owner: null },
    { id: 32, name: "Chicago", type: "property", color: "green", price: 300, rent: 60, houses: 0, mortgaged: false, owner: null },
    { id: 33, name: "Boston", type: "property", color: "green", price: 320, rent: 64, houses: 0, mortgaged: false, owner: null },
    { id: 34, name: "International Terminal", type: "property", color: "rail", price: 200, rent: 25, mortgaged: false, owner: null },
    { id: 35, name: "Singapore", type: "property", color: "blue", price: 350, rent: 70, houses: 0, mortgaged: false, owner: null },
    { id: 36, name: "Dubai", type: "property", color: "blue", price: 400, rent: 80, houses: 0, mortgaged: false, owner: null },
    { id: 37, name: "Tax", type: "tax", amount: 150 },
    { id: 38, name: "Bonus", type: "bonus" },
    { id: 39, name: "Hong Kong", type: "property", color: "blue", price: 450, rent: 90, houses: 0, mortgaged: false, owner: null }
];

function ownsFullColorSet(room, playerId, color) {
    const colorTiles = room.board.filter(
        tile => tile.type === "property" && tile.color === color
    );
    return colorTiles.every(tile => tile.owner === playerId && !tile.mortgaged);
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

function calculateRent(room, tile, diceTotal) {
    if (tile.type !== "property" || !tile.owner || tile.mortgaged) return 0;

    if (tile.color === "rail") {
        const ownedRails = room.board.filter(
            t => t.color === "rail" && t.owner === tile.owner && !t.mortgaged
        ).length;
        return ownedRails > 0 ? 25 * Math.pow(2, ownedRails - 1) : 0;
    }

    if (tile.color === "utility") {
        const ownedUtils = room.board.filter(
            t => t.color === "utility" && t.owner === tile.owner && !t.mortgaged
        ).length;
        if (ownedUtils === 0) return 0;
        const multiplier = ownedUtils === 1 ? 4 : ownedUtils === 2 ? 10 : 20;
        return (diceTotal || 2) * multiplier;
    }

    // houses = 1..4 (houses), 5 = Hotel
    return tile.rent * Math.pow(2, tile.houses || 0);
}

function addLog(room, message) {
    room.eventMessage = message;
    if (!room.logs) room.logs = [];
    room.logs.unshift(message);
    if (room.logs.length > 25) room.logs.pop();
}

function generateRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    do {
        const bytes = crypto.randomBytes(8);
        code = "";
        for (let i = 0; i < 8; i++) {
            code += chars[bytes[i] % chars.length];
        }
    } while (rooms[code]);
    return code;
}

function rebindPlayerSocket(room, roomCode, player, newSocketId) {
    const oldSocketId = player.id;
    clearDisconnectTimer(roomCode, player);

    player.id = newSocketId;
    player.disconnected = false;

    if (oldSocketId === newSocketId) return;

    if (room.host === oldSocketId) {
        room.host = newSocketId;
    }

    if (Array.isArray(room.board)) {
        room.board.forEach(tile => {
            if (tile.owner === oldSocketId) {
                tile.owner = newSocketId;
            }
        });
    }

    if (room.pendingTrade) {
        if (room.pendingTrade.fromId === oldSocketId) room.pendingTrade.fromId = newSocketId;
        if (room.pendingTrade.toId === oldSocketId) room.pendingTrade.toId = newSocketId;
    }

    if (room.pendingAuction && room.pendingAuction.highestBidderId === oldSocketId) {
        room.pendingAuction.highestBidderId = newSocketId;
    }
}

function eliminatePlayer(room, player) {
    room.board.forEach(tile => {
        if (tile.owner === player.id) {
            tile.owner = null;
            tile.mortgaged = false;
            if (tile.houses) tile.houses = 0;
        }
    });

    const removedIndex = room.players.findIndex(p => p.id === player.id);
    room.players = room.players.filter(p => p.id !== player.id);
    addLog(room, `💀 ${player.name} declared bankruptcy and is out!`);

    if (room.players.length > 0) {
        if (removedIndex < room.currentTurn || room.currentTurn >= room.players.length) {
            room.currentTurn = room.currentTurn % room.players.length;
        }
        room.hasRolled = false;
        room.doublesCount = 0;
    }
}

function resolveTileLanding(room, currentPlayer, diceTotal, baseMessage) {
    let message = baseMessage;
    const tile = room.board[currentPlayer.position];

    if (tile.type === "bonus") {
        const events = [
            { text: "💰 Found cash! +$200", action: () => { currentPlayer.money += 200; } },
            {
                text: "🔧 Paid repairs! -$100",
                action: () => {
                    currentPlayer.money -= 100;
                    room.vacationJackpot = (room.vacationJackpot || 0) + 100;
                }
            },
            { text: "🏦 Tax refund! +$150", action: () => { currentPlayer.money += 150; } },
            {
                text: "🚓 Speeding fine! -$50",
                action: () => {
                    currentPlayer.money -= 50;
                    room.vacationJackpot = (room.vacationJackpot || 0) + 50;
                }
            },
            { text: "🎁 Advance to GO! Collect $200", action: () => { currentPlayer.position = 0; currentPlayer.money += 200; } },
            {
                text: "🎟️ Get Out of Jail Free Card! Keep until needed",
                action: () => { currentPlayer.jailCards = (currentPlayer.jailCards || 0) + 1; }
            }
        ];

        const randomEvent = events[Math.floor(Math.random() * events.length)];
        randomEvent.action();
        message += ` → Bonus: ${randomEvent.text}`;
    }
    else if (tile.type === "tax") {
        const taxAmount = tile.amount || 100;
        currentPlayer.money -= taxAmount;
        room.vacationJackpot = (room.vacationJackpot || 0) + taxAmount;
        message += ` → Paid $${taxAmount} Tax (Vacation Jackpot: $${room.vacationJackpot})`;
    }
    else if (tile.id === 20) {
        const pot = room.vacationJackpot || 0;
        if (pot > 0) {
            currentPlayer.money += pot;
            room.vacationJackpot = 0;
            message += ` → 🏖️ Won the $${pot} Vacation Jackpot!`;
        } else {
            message += ` → 🏖️ Relaxing on Vacation (Jackpot: $0)`;
        }
    }
    else if (tile.type === "gotojail") {
        currentPlayer.position = 10;
        currentPlayer.inJail = true;
        currentPlayer.jailTurns = 0;
        room.doublesCount = 0;
        room.hasRolled = true; // Turn ends immediately when jailed
        message += ` → Sent to JAIL! 🔒`;
    }
    else if (tile.type === "property") {
        if (!tile.owner) {
            message += ` → Landed on ${tile.name} ($${tile.price})`;
        } else if (tile.owner !== currentPlayer.id) {
            const owner = room.players.find(p => p.id === tile.owner);
            if (owner) {
                if (owner.inJail) {
                    message += ` → Landed on ${tile.name} (No rent — ${owner.name} is in Jail 🔒)`;
                } else if (tile.mortgaged) {
                    message += ` → Landed on ${tile.name} (No rent — Property is Mortgaged 🏦)`;
                } else {
                    const rentAmount = calculateRent(room, tile, diceTotal);
                    currentPlayer.money -= rentAmount;
                    owner.money += rentAmount;
                    message += ` → Paid $${rentAmount} rent to ${owner.name}`;
                }
            }
        } else {
            message += ` → Landed on own property (${tile.name})`;
        }
    }

    addLog(room, message);
}

function scheduleAuctionClose(roomCode) {
    if (auctionTimers[roomCode]) {
        clearTimeout(auctionTimers[roomCode]);
        delete auctionTimers[roomCode];
    }

    const room = rooms[roomCode];
    if (!room || !room.pendingAuction) return;

    room.pendingAuction.endsAt = Date.now() + 10000;

    auctionTimers[roomCode] = setTimeout(() => {
        delete auctionTimers[roomCode];
        const currentRoom = rooms[roomCode];
        if (!currentRoom || !currentRoom.pendingAuction) return;

        const auction = currentRoom.pendingAuction;
        const tile = currentRoom.board[auction.tileId];
        const winner = auction.highestBidderId
            ? currentRoom.players.find(p => p.id === auction.highestBidderId)
            : null;

        if (winner && tile && winner.money >= auction.highestBid) {
            winner.money -= auction.highestBid;
            tile.owner = winner.id;
            addLog(currentRoom, `🔨 SOLD! ${winner.name} won ${tile.name} for $${auction.highestBid}!`);
        } else {
            addLog(currentRoom, `🔨 Time's up! Nobody bid on ${auction.tileName} — remains unowned.`);
        }

        currentRoom.pendingAuction = null;
        io.to(roomCode).emit("gameState", currentRoom);
    }, 10000);
}

function startAuction(room, roomCode, tileId) {
    const tile = room.board[tileId];
    if (!tile || tile.type !== "property" || tile.owner) return false;

    room.auctionResolved = true;

    const eligibleBidders = room.players.filter(p => p.money >= 10);
    if (eligibleBidders.length === 0) {
        addLog(room, `🔨 ${tile.name} went to auction, but no player had enough cash to bid.`);
        return false;
    }

    room.pendingAuction = {
        tileId: tile.id,
        tileName: tile.name,
        tilePrice: tile.price,
        tileColor: tile.color,
        highestBid: 0,
        highestBidderId: null,
        highestBidderName: "No bids yet",
        endsAt: Date.now() + 10000
    };

    addLog(room, `🔨 10s AUCTION STARTED for ${tile.name} (Listed: $${tile.price})!`);
    scheduleAuctionClose(roomCode);
    return true;
}

io.on("connection", (socket) => {

    socket.on("createRoom", (payload) => {
        const rawName = typeof payload === "string" ? payload : (payload?.playerName || "");
        const cleanName = rawName.trim() || "Player 1";
        const token = (typeof payload === "object" && payload?.playerToken) || crypto.randomUUID();
        const roomCode = generateRoomCode();

        rooms[roomCode] = {
            host: socket.id,
            started: false,
            startingMoney: 1500,
            vacationJackpot: 0,
            currentTurn: 0,
            hasRolled: false,
            doublesCount: 0,
            rollId: 0,
            lastDice: [0, 0],
            eventMessage: "",
            logs: [],
            pendingTrade: null,
            pendingAuction: null,
            auctionResolved: false,
            players: [{
                id: socket.id,
                token,
                name: cleanName,
                money: 1500,
                position: 0,
                inJail: false,
                jailTurns: 0,
                jailCards: 0,
                disconnected: false,
                color: "red"
            }]
        };

        socket.join(roomCode);
        socket.emit("roomJoined", { roomCode, playerToken: token });
        io.to(roomCode).emit("roomUpdate", rooms[roomCode]);
    });

    socket.on("joinRoom", ({ roomCode, playerName, playerToken }) => {
        const cleanCode = (roomCode || "").trim().toUpperCase();
        const room = rooms[cleanCode];

        if (!room) {
            socket.emit("errorMessage", "Room not found");
            return;
        }

        const cleanName = (playerName || "").trim() || `Player ${room.players.length + 1}`;
        const token = playerToken || crypto.randomUUID();

        // Reconnect by browser token if they already have a seat
        const existingByToken = room.players.find(p => p.token && p.token === token);
        if (existingByToken) {
            rebindPlayerSocket(room, cleanCode, existingByToken, socket.id);
            socket.join(cleanCode);
            socket.emit("roomJoined", { roomCode: cleanCode, playerToken: token });
            if (room.started) {
                addLog(room, `🔄 ${existingByToken.name} reconnected!`);
                io.to(cleanCode).emit("gameState", room);
            } else {
                io.to(cleanCode).emit("roomUpdate", room);
            }
            return;
        }

        if (room.started) {
            const existingPlayer = room.players.find(
                p => p.name.toLowerCase() === cleanName.toLowerCase()
            );
            if (existingPlayer) {
                existingPlayer.token = token;
                rebindPlayerSocket(room, cleanCode, existingPlayer, socket.id);
                socket.join(cleanCode);
                socket.emit("roomJoined", { roomCode: cleanCode, playerToken: token });
                addLog(room, `🔄 ${existingPlayer.name} reconnected!`);
                io.to(cleanCode).emit("gameState", room);
                return;
            }
            socket.emit("errorMessage", "Game already started");
            return;
        }

        if (room.players.length >= 6) {
            socket.emit("errorMessage", "Room full");
            return;
        }

        room.players.push({
            id: socket.id,
            token,
            name: cleanName,
            money: room.startingMoney || 1500,
            position: 0,
            inJail: false,
            jailTurns: 0,
            jailCards: 0,
            disconnected: false,
            color: PLAYER_COLORS[room.players.length % PLAYER_COLORS.length]
        });
        socket.join(cleanCode);
        socket.emit("roomJoined", { roomCode: cleanCode, playerToken: token });
        io.to(cleanCode).emit("roomUpdate", room);
    });

    socket.on("reconnectSession", ({ roomCode, playerToken }) => {
        const cleanCode = (roomCode || "").trim().toUpperCase();
        const room = rooms[cleanCode];
        if (!room || !playerToken) {
            socket.emit("sessionExpired");
            return;
        }

        const player = room.players.find(p => p.token === playerToken);
        if (!player) {
            socket.emit("sessionExpired");
            return;
        }

        rebindPlayerSocket(room, cleanCode, player, socket.id);
        socket.join(cleanCode);
        socket.emit("roomJoined", { roomCode: cleanCode, playerToken });

        if (room.started) {
            addLog(room, `🔄 ${player.name} reconnected!`);
            io.to(cleanCode).emit("gameState", room);
        } else {
            io.to(cleanCode).emit("roomUpdate", room);
        }
    });

    socket.on("leaveRoom", (roomCode) => {
        const cleanCode = (roomCode || "").trim().toUpperCase();
        const room = rooms[cleanCode];
        if (!room) return;

        socket.leave(cleanCode);

        if (!room.started) {
            const leavingPlayer = room.players.find(p => p.id === socket.id);
            clearDisconnectTimer(cleanCode, leavingPlayer);
            room.players = room.players.filter(p => p.id !== socket.id);
            if (room.players.length === 0) {
                delete rooms[cleanCode];
            } else {
                if (room.host === socket.id) {
                    room.host = room.players[0].id;
                }
                io.to(cleanCode).emit("roomUpdate", room);
            }
        }
    });

    socket.on("setStartingMoney", ({ roomCode, amount }) => {
        const room = rooms[roomCode];
        if (!room || room.started || room.host !== socket.id) return;

        const cleanAmount = Math.max(100, Math.min(50000, Math.floor(Number(amount) || 1500)));
        room.startingMoney = cleanAmount;

        room.players.forEach(player => {
            player.money = cleanAmount;
        });

        io.to(roomCode).emit("roomUpdate", room);
    });

    socket.on("startGame", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || room.host !== socket.id) return;

        const startCash = room.startingMoney || 1500;

        room.started = true;
        room.currentTurn = 0;
        room.hasRolled = false;
        room.doublesCount = 0;
        room.rollId = 0;
        room.lastDice = [0, 0];
        room.vacationJackpot = 0;
        room.logs = [];
        addLog(room, `🎮 Game started ($${startCash} starting cash)! Roll the dice.`);

        room.players.forEach(player => {
            player.position = 0;
            player.money = startCash;
            player.inJail = false;
            player.jailTurns = 0;
        });

        room.board = JSON.parse(JSON.stringify(board));
        io.to(roomCode).emit("gameState", room);
    });

    socket.on("payBail", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;
        if (!currentPlayer.inJail || room.hasRolled) return;
        if (currentPlayer.money < 50) return;

        currentPlayer.money -= 50;
        currentPlayer.inJail = false;
        currentPlayer.jailTurns = 0;
        addLog(room, `🔓 ${currentPlayer.name} paid $50 bail and is free! Roll the dice.`);

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("useJailCard", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;
        if (!currentPlayer.inJail || room.hasRolled) return;
        if (!currentPlayer.jailCards || currentPlayer.jailCards <= 0) return;

        currentPlayer.jailCards -= 1;
        currentPlayer.inJail = false;
        currentPlayer.jailTurns = 0;

        addLog(room, `🎟️ ${currentPlayer.name} used a Get Out of Jail Free card and is now free to roll!`);
        io.to(roomCode).emit("gameState", room);
    });

    socket.on("rollDice", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;
        if (room.hasRolled) return;
        if (currentPlayer.money <= 0 || room.pendingTrade || room.pendingAuction) return;

        // If player rolled doubles onto an unowned property and didn't buy it, auction it BEFORE rolling again
        if (!room.auctionResolved && room.doublesCount > 0 && !currentPlayer.inJail) {
            const standingTile = room.board[currentPlayer.position];
            if (standingTile && standingTile.type === "property" && !standingTile.owner) {
                if (startAuction(room, roomCode, standingTile.id)) {
                    io.to(roomCode).emit("gameState", room);
                    return;
                }
            }
        }

        const d1 = Math.floor(Math.random() * 6) + 1;
        const d2 = Math.floor(Math.random() * 6) + 1;
        const total = d1 + d2;
        const isDoubles = d1 === d2;

        room.rollId = (room.rollId || 0) + 1;
        room.lastDice = [d1, d2];
        room.auctionResolved = false;

        // Handle player currently in Jail
        if (currentPlayer.inJail) {
            room.hasRolled = true;
            room.doublesCount = 0;

            if (isDoubles) {
                currentPlayer.inJail = false;
                currentPlayer.jailTurns = 0;
                const oldPos = currentPlayer.position;
                currentPlayer.position = (oldPos + total) % 40;
                resolveTileLanding(
                    room,
                    currentPlayer,
                    total,
                    `🎲 ${currentPlayer.name} rolled doubles (${d1}+${d2}) and broke out of Jail!`
                );
            } else {
                currentPlayer.jailTurns++;
                if (currentPlayer.jailTurns >= 3) {
                    currentPlayer.money -= 50;
                    currentPlayer.inJail = false;
                    currentPlayer.jailTurns = 0;
                    const oldPos = currentPlayer.position;
                    currentPlayer.position = (oldPos + total) % 40;
                    resolveTileLanding(
                        room,
                        currentPlayer,
                        total,
                        `🎲 ${currentPlayer.name} rolled ${d1}+${d2}=${total} (3rd turn in Jail — paid $50 bail & moved)`
                    );
                } else {
                    addLog(room, `🔒 ${currentPlayer.name} rolled ${d1}+${d2}=${total} (need doubles to escape Jail — Attempt ${currentPlayer.jailTurns}/3)`);
                }
            }
        } else {
            // Normal turn: check 3rd consecutive doubles speeding rule
            if (isDoubles) {
                room.doublesCount = (room.doublesCount || 0) + 1;
                if (room.doublesCount >= 3) {
                    currentPlayer.position = 10;
                    currentPlayer.inJail = true;
                    currentPlayer.jailTurns = 0;
                    room.doublesCount = 0;
                    room.hasRolled = true;
                    addLog(room, `🚓 ${currentPlayer.name} rolled 3 doubles in a row (${d1}+${d2}) — Sent to JAIL! 🔒`);
                    io.to(roomCode).emit("gameState", room);
                    return;
                }
                room.hasRolled = false; // Bonus roll earned!
            } else {
                room.doublesCount = 0;
                room.hasRolled = true;
            }

            const oldPos = currentPlayer.position;
            const rawPos = oldPos + total;
            currentPlayer.position = rawPos % 40;

            let message = `🎲 ${currentPlayer.name} rolled ${d1}+${d2}=${total}${isDoubles ? " (DOUBLES! Roll again)" : ""}`;
            if (rawPos === 40) {
                currentPlayer.money += 400;
                message += ` & landed directly on GO (+$400)!`;
            } else if (rawPos > 40) {
                currentPlayer.money += 200;
                message += ` & passed GO (+$200)`;
            }

            resolveTileLanding(room, currentPlayer, total, message);
        }

        if (currentPlayer.money <= 0) {
            room.hasRolled = true; // Lock bonus doubles rolls until debt is cleared
            addLog(room, `⚠️ ${currentPlayer.name} is in debt ($${currentPlayer.money})! Break houses, mortgage properties, or declare bankruptcy.`);
        }

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("endTurn", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;
        if (!room.hasRolled || currentPlayer.money <= 0 || room.pendingTrade || room.pendingAuction) return;

        // If player landed on an unowned property and didn't buy it, trigger auction automatically
        const standingTile = room.board[currentPlayer.position];
        if (!room.auctionResolved && standingTile && standingTile.type === "property" && !standingTile.owner && !currentPlayer.inJail) {
            if (startAuction(room, roomCode, standingTile.id)) {
                io.to(roomCode).emit("gameState", room);
                return;
            }
        }

        room.hasRolled = false;
        room.doublesCount = 0;
        room.pendingTrade = null;
        room.pendingAuction = null;
        room.auctionResolved = false; // Reset for the next player's turn
        room.currentTurn = (room.currentTurn + 1) % room.players.length;

        const nextPlayer = room.players[room.currentTurn];
        addLog(
            room,
            nextPlayer.inJail
                ? `🔒 ${nextPlayer.name} is in Jail — pay $50 bail or roll doubles`
                : `👉 ${nextPlayer.name}'s turn to roll`
        );

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("declareBankruptcy", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const playerIndex = room.players.findIndex(p => p.id === socket.id);
        if (playerIndex === -1) return;

        const targetPlayer = room.players[playerIndex];
        const targetId = targetPlayer.id;
        const targetName = targetPlayer.name;

        clearDisconnectTimer(roomCode, targetPlayer);

        // Cancel any pending trade involving this player
        if (room.pendingTrade && (room.pendingTrade.fromId === targetId || room.pendingTrade.toId === targetId)) {
            room.pendingTrade = null;
        }

        // Release all properties & buildings owned by this player
        if (Array.isArray(room.board)) {
            room.board.forEach(tile => {
                if (tile.owner === targetId) {
                    tile.owner = null;
                    tile.houses = 0;
                    tile.mortgaged = false;
                }
            });
        }

        // Record eliminated player so their screen still updates with the loser / game over screen
        if (!room.eliminated) room.eliminated = [];
        room.eliminated.push({ id: targetId, name: targetName });

        // Remove player from active players
        room.players.splice(playerIndex, 1);

        // Transfer host if needed
        if (room.host === targetId && room.players.length > 0) {
            room.host = room.players[0].id;
        }

        // Keep currentTurn valid and reset turn state if the active player bankrupted
        if (room.players.length > 0) {
            if (playerIndex < room.currentTurn) {
                room.currentTurn -= 1;
            } else if (playerIndex === room.currentTurn) {
                room.hasRolled = false;
                room.doublesCount = 0;
                room.auctionResolved = false;
                if (room.currentTurn >= room.players.length) {
                    room.currentTurn = 0;
                }
            }
        }

        addLog(room, `💀 ${targetName} declared bankruptcy and is out!`);

        // Declare winner if only 1 player remains
        if (room.players.length === 1) {
            room.winner = room.players[0].name;
            addLog(room, `🏆 GAME OVER! ${room.players[0].name} wins the game!`);
        }

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("buyProperty", ({ roomCode, tileId }) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;
        if (currentPlayer.inJail || currentPlayer.position !== tileId) return;

        const tile = room.board[tileId];
        if (!tile || tile.type !== "property" || tile.owner) return;
        if (currentPlayer.money < tile.price) return;

        currentPlayer.money -= tile.price;
        tile.owner = currentPlayer.id;
        addLog(room, `🛒 ${currentPlayer.name} bought ${tile.name} for $${tile.price}`);

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("buildHouse", ({ roomCode, tileId }) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;

        const tile = room.board[tileId];
        if (!tile || tile.type !== "property" || tile.mortgaged) return;
        if (tile.color === "rail" || tile.color === "utility") return;
        if (tile.owner !== currentPlayer.id) return;
        if (!ownsFullColorSet(room, currentPlayer.id, tile.color)) return;

        const buildCost = getHouseCost(tile);
        if (currentPlayer.money < buildCost || tile.houses >= 5) return;

        // Even-building rule
        const colorGroup = room.board.filter(t => t.type === "property" && t.color === tile.color);
        const minHouses = Math.min(...colorGroup.map(t => t.houses || 0));
        if ((tile.houses || 0) > minHouses) return;

        currentPlayer.money -= buildCost;
        tile.houses++;
        const label = tile.houses === 5 ? "a HOTEL 🏨" : `house #${tile.houses} 🏠`;
        addLog(room, `🏗️ ${currentPlayer.name} built ${label} on ${tile.name} (-$${buildCost})`);

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("sellHouse", ({ roomCode, tileId }) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;

        const tile = room.board[tileId];
        if (!tile || tile.type !== "property") return;
        if (tile.owner !== currentPlayer.id || !tile.houses || tile.houses <= 0) return;

        // Even-selling rule
        const colorGroup = room.board.filter(t => t.type === "property" && t.color === tile.color);
        const maxHouses = Math.max(...colorGroup.map(t => t.houses || 0));
        if (tile.houses < maxHouses) return;

        const refundAmount = Math.floor(getHouseCost(tile) / 2);
        tile.houses--;
        currentPlayer.money += refundAmount;
        addLog(room, `🔨 ${currentPlayer.name} broke a building on ${tile.name} (+$${refundAmount})`);

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("toggleMortgage", ({ roomCode, tileId }) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;

        const tile = room.board[tileId];
        if (!tile || tile.type !== "property" || tile.owner !== currentPlayer.id) return;
        if (tile.houses && tile.houses > 0) return; // Must sell houses before mortgaging

        const mortgageValue = Math.floor(tile.price / 2);
        const unmortgageCost = Math.ceil(mortgageValue * 1.1);

        if (!tile.mortgaged) {
            tile.mortgaged = true;
            currentPlayer.money += mortgageValue;
            addLog(room, `🏦 ${currentPlayer.name} mortgaged ${tile.name} (+$${mortgageValue})`);
        } else {
            if (currentPlayer.money < unmortgageCost) return;
            tile.mortgaged = false;
            currentPlayer.money -= unmortgageCost;
            addLog(room, `🔓 ${currentPlayer.name} unmortgaged ${tile.name} (-$${unmortgageCost})`);
        }

        io.to(roomCode).emit("gameState", room);
    });

    // --- DEV TESTING COMMANDS ---
    socket.on("devCommand", ({ roomCode, cmd, arg1, arg2 }) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;

        const player = room.players.find(p => p.id === socket.id);
        if (!player) return;

        if (cmd === "money") {
            player.money = Number(arg1) || 5000;
            addLog(room, `🛠️ [DEV] ${player.name} set cash to $${player.money}`);
        }
        else if (cmd === "tp") {
            const tileId = Number(arg1);
            if (tileId >= 0 && tileId < 40) {
                player.position = tileId;
                room.hasRolled = true;
                resolveTileLanding(room, player, 7, `🛠️ [DEV] ${player.name} teleported to Tile ${tileId}`);
            }
        } else if (cmd === "ownSet") {
            const color = String(arg1).toLowerCase();
            const ids = Array.isArray(arg2) ? arg2 : [];
            room.board.forEach(t => {
                if (ids.includes(t.id) || (t.color && t.color.toLowerCase() === color)) {
                    t.owner = player.id;
                    t.mortgaged = false;
                }
            });
            addLog(room, `🛠️ [DEV] ${player.name} claimed all ${color} properties`);
        }
        else if (cmd === "roll") {
            const d1 = Number(arg1) || 1;
            const d2 = Number(arg2) || 2;
            const total = d1 + d2;
            room.rollId = (room.rollId || 0) + 1;
            room.lastDice = [d1, d2];
            room.hasRolled = (d1 !== d2);
            player.position = (player.position + total) % 40;
            resolveTileLanding(room, player, total, `🛠️ [DEV] ${player.name} forced roll ${d1}+${d2}=${total}`);
        }
        else if (cmd === "jailCard") {
            player.jailCards = (player.jailCards || 0) + (Number(arg1) || 1);
            addLog(room, `🛠️ [DEV] ${player.name} received a Get Out of Jail Free card`);
        }

        io.to(roomCode).emit("gameState", room);
    });

    // --- P2P TRADING ---
    const hasColorSetBuildings = (board, tile) => {
        if (!tile || !tile.color) return false;
        return board.some(b => b.color === tile.color && (b.houses || 0) > 0);
    };

    socket.on("proposeTrade", ({ roomCode, toPlayerId, offerCash, requestCash, offerTileIds, requestTileIds, offerJailCards, requestJailCards }) => {
        const room = rooms[roomCode];
        if (!room || !room.started) return;
        if (room.pendingTrade || room.pendingAuction) return;

        const fromPlayer = room.players[room.currentTurn];
        if (!fromPlayer || fromPlayer.id !== socket.id) return;

        const toPlayer = room.players.find(p => p.id === toPlayerId);
        if (!toPlayer || toPlayer.id === fromPlayer.id) return;

        const cleanOfferCash = Math.max(0, Math.floor(Number(offerCash) || 0));
        const cleanRequestCash = Math.max(0, Math.floor(Number(requestCash) || 0));
        const cleanOfferCards = Math.max(0, Math.floor(Number(offerJailCards) || 0));
        const cleanRequestCards = Math.max(0, Math.floor(Number(requestJailCards) || 0));
        const safeOfferIds = Array.isArray(offerTileIds) ? offerTileIds.map(Number) : [];
        const safeRequestIds = Array.isArray(requestTileIds) ? requestTileIds.map(Number) : [];

        if (
            cleanOfferCash === 0 &&
            cleanRequestCash === 0 &&
            cleanOfferCards === 0 &&
            cleanRequestCards === 0 &&
            safeOfferIds.length === 0 &&
            safeRequestIds.length === 0
        ) {
            socket.emit("errorMessage", "Trade cannot be empty.");
            return;
        }

        if (cleanOfferCash > fromPlayer.money) {
            socket.emit("errorMessage", "You don't have enough cash for this offer.");
            return;
        }

        if (cleanRequestCash > toPlayer.money) {
            socket.emit("errorMessage", `${toPlayer.name} doesn't have enough cash.`);
            return;
        }

        if (cleanOfferCards > (fromPlayer.jailCards || 0)) {
            socket.emit("errorMessage", "You don't have enough Get Out of Jail Free cards.");
            return;
        }

        if (cleanRequestCards > (toPlayer.jailCards || 0)) {
            socket.emit("errorMessage", `${toPlayer.name} doesn't have enough Get Out of Jail Free cards.`);
            return;
        }

        const validOfferTiles = safeOfferIds.every(id => {
            const t = room.board[id];
            return t && t.type === "property" && t.owner === fromPlayer.id && !hasColorSetBuildings(room.board, t);
        });

        const validRequestTiles = safeRequestIds.every(id => {
            const t = room.board[id];
            return t && t.type === "property" && t.owner === toPlayer.id && !hasColorSetBuildings(room.board, t);
        });

        if (!validOfferTiles || !validRequestTiles) {
            socket.emit("errorMessage", "Invalid properties selected (all properties in a color set must have 0 buildings).");
            return;
        }

        room.pendingTrade = {
            fromId: fromPlayer.id,
            fromName: fromPlayer.name,
            toId: toPlayer.id,
            toName: toPlayer.name,
            offerCash: cleanOfferCash,
            requestCash: cleanRequestCash,
            offerJailCards: cleanOfferCards,
            requestJailCards: cleanRequestCards,
            offerTileIds: safeOfferIds,
            requestTileIds: safeRequestIds
        };

        addLog(room, `🤝 ${fromPlayer.name} sent a trade offer to ${toPlayer.name}...`);
        io.to(roomCode).emit("gameState", room);
    });

    socket.on("respondTrade", ({ roomCode, accept }) => {
        const room = rooms[roomCode];
        if (!room || !room.started || !room.pendingTrade) return;

        const trade = room.pendingTrade;
        if (trade.toId !== socket.id) return;

        const fromPlayer = room.players.find(p => p.id === trade.fromId);
        const toPlayer = room.players.find(p => p.id === trade.toId);

        room.pendingTrade = null;

        if (!accept || !fromPlayer || !toPlayer) {
            addLog(room, `❌ ${trade.toName} declined ${trade.fromName}'s trade offer.`);
            io.to(roomCode).emit("gameState", room);
            return;
        }

        // Re-validate cash, Jail Free cards & properties before executing swap
        const stillValidCash = fromPlayer.money >= trade.offerCash && toPlayer.money >= trade.requestCash;
        const stillValidCards = (fromPlayer.jailCards || 0) >= (trade.offerJailCards || 0) &&
            (toPlayer.jailCards || 0) >= (trade.requestJailCards || 0);
        const stillValidOffer = trade.offerTileIds.every(id => {
            const t = room.board[id];
            return t && t.owner === fromPlayer.id && !hasColorSetBuildings(room.board, t);
        });
        const stillValidRequest = trade.requestTileIds.every(id => {
            const t = room.board[id];
            return t && t.owner === toPlayer.id && !hasColorSetBuildings(room.board, t);
        });

        if (!stillValidCash || !stillValidCards || !stillValidOffer || !stillValidRequest) {
            addLog(room, `⚠️ Trade between ${fromPlayer.name} and ${toPlayer.name} failed validation.`);
            io.to(roomCode).emit("gameState", room);
            return;
        }

        // Execute cash transfer
        fromPlayer.money = fromPlayer.money - trade.offerCash + trade.requestCash;
        toPlayer.money = toPlayer.money - trade.requestCash + trade.offerCash;

        // Execute Jail Free card transfer
        fromPlayer.jailCards = (fromPlayer.jailCards || 0) - (trade.offerJailCards || 0) + (trade.requestJailCards || 0);
        toPlayer.jailCards = (toPlayer.jailCards || 0) - (trade.requestJailCards || 0) + (trade.offerJailCards || 0);

        // Execute property transfer
        trade.offerTileIds.forEach(id => {
            room.board[id].owner = toPlayer.id;
        });
        trade.requestTileIds.forEach(id => {
            room.board[id].owner = fromPlayer.id;
        });

        const gaveItems = [
            ...trade.offerTileIds.map(id => room.board[id].name),
            ...(trade.offerCash ? [`$${trade.offerCash}`] : []),
            ...(trade.offerJailCards ? [`${trade.offerJailCards}x Jail Free Card`] : [])
        ];
        const gotItems = [
            ...trade.requestTileIds.map(id => room.board[id].name),
            ...(trade.requestCash ? [`$${trade.requestCash}`] : []),
            ...(trade.requestJailCards ? [`${trade.requestJailCards}x Jail Free Card`] : [])
        ];

        addLog(
            room,
            `✅ TRADE COMPLETE: ${fromPlayer.name} gave [${gaveItems.join(", ") || "nothing"}] to ${toPlayer.name} for [${gotItems.join(", ") || "nothing"}]`
        );

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("cancelTrade", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.pendingTrade) return;
        if (room.pendingTrade.fromId !== socket.id) return;

        addLog(room, `🚫 ${room.pendingTrade.fromName} canceled the trade offer.`);
        room.pendingTrade = null;
        io.to(roomCode).emit("gameState", room);
    });

    // --- PROPERTY AUCTIONS ---
    socket.on("triggerAuction", (roomCode) => {
        const room = rooms[roomCode];
        if (!room || !room.started || room.pendingAuction || room.pendingTrade) return;

        const currentPlayer = room.players[room.currentTurn];
        if (!currentPlayer || currentPlayer.id !== socket.id) return;
        if (currentPlayer.inJail) return;
        if (room.auctionResolved) return;

        const tile = room.board[currentPlayer.position];
        if (!tile || tile.type !== "property" || tile.owner) return;

        if (startAuction(room, roomCode, tile.id)) {
            io.to(roomCode).emit("gameState", room);
        }
    });

    socket.on("placeBid", ({ roomCode, amount }) => {
        const room = rooms[roomCode];
        if (!room || !room.started || !room.pendingAuction) return;

        const auction = room.pendingAuction;
        const bidder = room.players.find(p => p.id === socket.id);
        if (!bidder) return;

        const bidAmount = Math.floor(Number(amount) || 0);
        const minRequired = auction.highestBid === 0 ? 10 : auction.highestBid + 10;

        if (bidAmount < minRequired || bidAmount > bidder.money) return;

        auction.highestBid = bidAmount;
        auction.highestBidderId = bidder.id;
        auction.highestBidderName = bidder.name;

        addLog(room, `💰 ${bidder.name} bid $${bidAmount} on ${auction.tileName} (10s reset!)`);
        scheduleAuctionClose(roomCode);

        io.to(roomCode).emit("gameState", room);
    });

    socket.on("disconnect", () => {
        for (const roomCode in rooms) {
            const room = rooms[roomCode];
            const player = room.players.find(p => p.id === socket.id);
            if (!player) continue;

            player.disconnected = true;
            const disconnectedSocketId = socket.id;

            if (room.started) {
                addLog(room, `📡 ${player.name} disconnected (60s to reconnect...)`);
                io.to(roomCode).emit("gameState", room);
            }

            clearDisconnectTimer(roomCode, player);

            // 1-minute (60,000 ms) grace period before removing the player
            const timerKey = `${roomCode}:${player.token || disconnectedSocketId}`;
            const timerId = setTimeout(() => {
                disconnectTimers.delete(timerKey);
                const r = rooms[roomCode];
                if (!r) return;

                const index = r.players.findIndex(
                    p => p.id === disconnectedSocketId && p.disconnected
                );
                if (index === -1) return; // Already reconnected!

                const removed = r.players.splice(index, 1)[0];

                // Reset any properties they owned if game was active
                if (Array.isArray(r.board)) {
                    r.board.forEach(tile => {
                        if (tile.owner === disconnectedSocketId) {
                            tile.owner = null;
                            tile.houses = 0;
                            tile.mortgaged = false;
                        }
                    });
                }

                if (r.players.length === 0) {
                    if (auctionTimers[roomCode]) {
                        clearTimeout(auctionTimers[roomCode]);
                        delete auctionTimers[roomCode];
                    }
                    delete rooms[roomCode];
                } else {
                    if (r.host === disconnectedSocketId) {
                        r.host = r.players[0].id;
                    }
                    if (r.currentTurn >= r.players.length) {
                        r.currentTurn = 0;
                    }
                    if (r.started) {
                        addLog(r, `🚪 ${removed.name} timed out after 1 minute and left the game.`);
                        io.to(roomCode).emit("gameState", r);
                    } else {
                        io.to(roomCode).emit("roomUpdate", r);
                    }
                }
            }, 60000);

            disconnectTimers.set(timerKey, timerId);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});