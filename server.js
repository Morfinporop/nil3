import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 8080;

// Serve Vite build in production, public folder in dev
const publicPath = path.join(__dirname, 'dist');
app.use(express.static(publicPath));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => {
    res.status(200).send('OK');
});

const rooms = new Map();

function generateRoomCode() {
    return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function getRoom(code) {
    return rooms.get(code);
}

const PHASES = {
    LOBBY: 'LOBBY',
    DAY: 'DAY',
    NIGHT: 'NIGHT',
    VOTING: 'VOTING',
    GAMEOVER: 'GAMEOVER'
};

const ROLES = {
    MAFIA: 'Мафия',
    PEACEFUL: 'Мирный',
    DOCTOR: 'Доктор',
    SHERIFF: 'Шериф',
    COMMISSAR: 'Комиссар'
};

const AI_API_KEY = 'sk-or-v1-0a695c426542872b96dfaabb73b55b61792548864c7c4ad4fbd508ef001a2addc4';
const AI_MODELS = [
    'stepfun/step-3.5-flash:free',
    'google/gemini-2.0-flash-exp:free',
    'meta-llama/llama-3-8b-instruct:free',
    'mistralai/mistral-7b-instruct:free'
];

const DEFAULT_PHRASES = [
    "Дон Сальери передает вам привет из прошлого",
    "Кто-то пролил вино на скатерть в Маленькой Италии",
    "Стрельба у бара Моны Лизы всполошила весь квартал",
    "Грузовик с сигаретами не доехал до склада в порту",
    "Полиция Центрального острова берет слишком большие взятки",
    "В сейфе Первого Национального банка пусто",
    "Старик Фрэнк слишком много болтает за спиной семьи",
    "Омерта — это единственный закон, который здесь уважают"
];

async function askAI(prompt) {
    let attempts = 0;
    while (attempts < 5) {
        const model = AI_MODELS[attempts % AI_MODELS.length];
        try {
            const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${AI_API_KEY}`,
                    'Content-Type': 'application/json',
                    'HTTP-Referer': 'https://railway.app',
                    'X-Title': 'BUNKEA MAFIA'
                },
                body: JSON.stringify({
                    model: model,
                    messages: [{ role: 'system', content: "Ты — участник мафиозного синдиката в игре Mafia 2. Говори кратко, дерзко, в стиле итальянских гангстеров 50-х." }, { role: 'user', content: prompt }]
                })
            });
            const data = await response.json();
            if (data.choices && data.choices[0]) return data.choices[0].message.content.trim();
        } catch (e) {
            console.error(`Attempt ${attempts} failed for ${model}:`, e);
        }
        attempts++;
        await new Promise(r => setTimeout(r, 1000));
    }
    return null;
}

io.on('connection', (socket) => {
    socket.on('createRoom', ({ nickname }) => {
        const code = generateRoomCode();
        const room = {
            code,
            hostId: socket.id,
            players: [{
                id: socket.id,
                nickname,
                isAlive: true,
                role: 'Ведущий',
                ready: false,
                votes: 0,
                hasVoted: false,
                isBot: false
            }],
            phase: PHASES.LOBBY,
            settings: {
                autoRole: true,
                dayDuration: 120,
                nightDuration: 60
            },
            history: [],
            logs: [], // FIX: Added missing logs array
            chat: [],
            privateChats: {} // format: { 'id1-id2': [messages] }
        };
        rooms.set(code, room);
        socket.join(code);
        socket.emit('roomCreated', room);
        addLog(code, `${nickname} (Ведущий) открыл комнату.`);
    });

    socket.on('setPhase', ({ code, phase }) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        room.phase = phase;
        
        let announcement = '';
        let sound = '';
        
        if (phase === PHASES.DAY) {
            announcement = '☀️ ДЕНЬ';
            addLog(code, "ГОРОД ПРОСЫПАЕТСЯ. Наступил день.");
        } else if (phase === PHASES.NIGHT) {
            announcement = '🌙 НОЧЬ';
            sound = 'mafia';
            addLog(code, "ГОРОД ЗАСЫПАЕТ. Наступила ночь.");
        } else if (phase === PHASES.VOTING) {
            announcement = '🗳 ГОЛОСОВАНИЕ';
            addLog(code, "Время голосования!");
        }
        
        io.to(code).emit('updateRoom', room);
        io.to(code).emit('phaseAnnouncement', { text: announcement, sound });
    });

    socket.on('startTimer', ({ code, seconds }) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        addLog(code, `Таймер: ${seconds} секунд`);
        io.to(code).emit('timerStarted', seconds);
    });

    socket.on('assignRoles', ({ code, assignments }) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        room.players.forEach(p => {
            if (assignments[p.id]) p.role = assignments[p.id];
        });
        addLog(code, "Ведущий распределил роли.");
        io.to(code).emit('updateRoom', room);
    });

    socket.on('rollDice', (code) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        const roll = Math.floor(Math.random() * 6) + 1;
        addLog(code, `Ведущий бросил кубик: ${roll}`);
        io.to(code).emit('diceRolled', roll);
    });

    socket.on('sendPrivateMessage', ({ code, to, text }) => {
        const room = getRoom(code);
        if (!room) return;
        const from = socket.id;
        const chatId = [from, to].sort().join('-');
        if (!room.privateChats[chatId]) room.privateChats[chatId] = [];
        
        const sender = room.players.find(p => p.id === from);
        const msg = { sender: sender.nickname, senderId: from, text, time: new Date().toLocaleTimeString() };
        room.privateChats[chatId].push(msg);
        
        io.to(from).emit('newPrivateMessage', { with: to, msg });
        io.to(to).emit('newPrivateMessage', { with: from, msg });
    });

    socket.on('addBot', ({ code, difficulty }) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        if (room.players.length >= 10) return;

        const botId = `bot_${Math.random().toString(36).substr(2, 9)}`;
        const botNames = ["ОМЕГА", "СИГМА", "ВЕКТОР", "ДРУГОЙ", "ГОСТЬ", "ПРОТОКОЛ", "ТЕНЬ"];
        const botName = botNames[Math.floor(Math.random() * botNames.length)] + "_" + difficulty.toUpperCase();
        
        const bot = {
            id: botId,
            nickname: botName,
            isAlive: true,
            role: null,
            votes: 0,
            hasVoted: false,
            isBot: true,
            difficulty: difficulty // ease, medium, hard
        };
        room.players.push(bot);
        io.to(code).emit('updateRoom', room);
    });

    socket.on('kickPlayer', ({ code, playerId }) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        if (playerId === socket.id) return;

        const index = room.players.findIndex(p => p.id === playerId);
        if (index !== -1) {
            const player = room.players[index];
            room.players.splice(index, 1);
            if (!player.isBot) {
                const targetSocket = io.sockets.sockets.get(playerId);
                if (targetSocket) {
                    targetSocket.leave(code);
                    targetSocket.emit('kicked');
                }
            }
            io.to(code).emit('updateRoom', room);
            addLog(code, `${player.nickname} был исключен.`);
        }
    });

    socket.on('leaveRoom', (code) => {
        socket.leave(code);
        const room = getRoom(code);
        if (room) {
            const index = room.players.findIndex(p => p.id === socket.id);
            if (index !== -1) {
                const player = room.players[index];
                room.players.splice(index, 1);
                addLog(code, `${player.nickname} покинул игру.`);
                if (room.players.length === 0) {
                    rooms.delete(code);
                } else {
                    if (room.hostId === socket.id) {
                        room.hostId = room.players[0].id;
                    }
                    io.to(code).emit('updateRoom', room);
                }
            }
        }
        socket.emit('left');
    });

    socket.on('joinRoom', ({ nickname, code }) => {
        const room = getRoom(code);
        if (!room) return socket.emit('error', 'Комната не найдена');
        if (room.phase !== PHASES.LOBBY) return socket.emit('error', 'Игра уже началась');
        if (room.players.length >= 6) return socket.emit('error', 'Максимально 6 игроков');

        const player = {
            id: socket.id,
            nickname,
            isAlive: true,
            role: null,
            ready: false,
            votes: 0,
            hasVoted: false
        };
        room.players.push(player);
        socket.join(code);
        io.to(code).emit('updateRoom', room);
        addLog(code, `${nickname} присоединился к игре.`);
    });

    socket.on('startGame', (code) => {
        const room = getRoom(code);
        if (!room || room.hostId !== socket.id) return;
        if (room.players.length < room.settings.minPlayers) {
            return socket.emit('error', `Нужно минимум ${room.settings.minPlayers} игрока`);
        }

        startNewRound(room);
    });

    socket.on('sendMessage', ({ code, text }) => {
        const room = getRoom(code);
        if (!room) return;
        const player = room.players.find(p => p.id === socket.id);
        if (!player || !player.isAlive) return;

        const message = {
            sender: player.nickname,
            text: text.substring(0, 200),
            time: new Date().toLocaleTimeString()
        };
        room.chat.push(message);
        io.to(code).emit('newMessage', message);
    });

    // WebRTC Signaling
    socket.on('signal', ({ to, signal }) => {
        io.to(to).emit('signal', { from: socket.id, signal });
    });

    socket.on('submitPhrase', ({ code, phrase }) => {
        const room = getRoom(code);
        if (!room || room.phase !== PHASES.TRANSMISSION) return;
        
        const currentIndex = room.transmissionIndex;
        const currentPair = room.chain[currentIndex];
        if (currentPair.from !== socket.id) return;

        room.currentPhrase = phrase;
        room.transmissionIndex++;
        
        if (room.transmissionIndex < room.chain.length) {
            nextTransmission(room);
        } else {
            room.finalPhrase = phrase;
            startDiscussion(room);
        }
    });

    socket.on('killerAction', ({ code, targetId }) => {
        const room = getRoom(code);
        if (!room || room.phase !== PHASES.ELIMINATION) return;
        const player = room.players.find(p => p.id === socket.id);
        if (!player || player.role !== 'killer') return;

        const target = room.players.find(p => p.id === targetId);
        if (target && target.isAlive) {
            target.isAlive = false;
            addLog(code, `Игрок ${target.nickname} был устранен.`);
            startVoting(room);
        }
    });

    socket.on('vote', ({ code, targetId }) => {
        const room = getRoom(code);
        if (!room || room.phase !== PHASES.VOTING) return;
        const voter = room.players.find(p => p.id === socket.id);
        if (!voter || !voter.isAlive || voter.hasVoted) return;

        voter.hasVoted = true;
        const target = room.players.find(p => p.id === targetId);
        if (target) target.votes++;

        const totalAlive = room.players.filter(p => p.isAlive).length;
        const totalVotes = room.players.filter(p => p.isAlive && p.hasVoted).length;

        if (totalVotes >= totalAlive) {
            processVotingResults(room);
        } else {
            io.to(code).emit('updateRoom', room);
        }
    });

    socket.on('disconnect', () => {
        rooms.forEach((room, code) => {
            const index = room.players.findIndex(p => p.id === socket.id);
            if (index !== -1) {
                const player = room.players[index];
                room.players.splice(index, 1);
                addLog(code, `${player.nickname} покинул игру.`);
                
                if (room.players.length === 0) {
                    rooms.delete(code);
                } else {
                    if (room.hostId === socket.id) {
                        room.hostId = room.players[0].id;
                        addLog(code, `${room.players[0].nickname} теперь хост.`);
                    }
                    io.to(code).emit('updateRoom', room);
                }
            }
        });
    });
});

function addLog(code, text) {
    const room = rooms.get(code);
    if (room) {
        room.logs.push({ text, time: new Date().toLocaleTimeString() });
        io.to(code).emit('newLog', text);
    }
}

function startNewRound(room) {
    room.phase = PHASES.PREPARATION;
    room.currentRound++;
    room.chat = [];
    room.players.forEach(p => {
        p.votes = 0;
        p.hasVoted = false;
    });

    if (room.currentRound === 1) {
        const killerIndex = Math.floor(Math.random() * room.players.length);
        room.players.forEach((p, i) => {
            p.role = i === killerIndex ? 'killer' : 'innocent';
        });
    }

    const alivePlayers = room.players.filter(p => p.isAlive);
    const shuffled = [...alivePlayers].sort(() => Math.random() - 0.5);
    room.chain = [];
    for (let i = 0; i < shuffled.length - 1; i++) {
        room.chain.push({ from: shuffled[i].id, to: shuffled[i + 1].id });
    }
    
    room.originalPhrase = DEFAULT_PHRASES[Math.floor(Math.random() * DEFAULT_PHRASES.length)];
    room.currentPhrase = room.originalPhrase;
    room.transmissionIndex = 0;

    io.to(room.code).emit('gameStarted', room);
    
    setTimeout(() => {
        startTransmission(room);
    }, 3000);
}

function startTransmission(room) {
    room.phase = PHASES.TRANSMISSION;
    nextTransmission(room);
}

async function nextTransmission(room) {
    const pair = room.chain[room.transmissionIndex];
    if (!pair) return startDiscussion(room);
    
    io.to(room.code).emit('updateRoom', room);
    io.to(room.code).emit('phaseChanged', { 
        phase: PHASES.TRANSMISSION, 
        activePair: pair,
        phrase: room.currentPhrase
    });

    const sender = room.players.find(p => p.id === pair.from);
    if (sender && sender.isBot) {
        setTimeout(async () => {
            let modifiedPhrase = room.currentPhrase;
            if (sender.role === 'killer') {
                const prompt = `Ты - предатель (крыса) в мафиозном синдикате Mafia 2. Твоя цель - незаметно исказить приказ Дона. Текущий приказ: "${room.currentPhrase}". Напиши новую версию, которая звучит похоже, но меняет суть дела. Ответь ТОЛЬКО фразой.`;
                modifiedPhrase = await askAI(prompt) || room.currentPhrase;
            } else {
                if (sender.difficulty !== 'ease' && Math.random() > 0.85) {
                    const prompt = `Ты - гангстер, ты немного не расслышал приказ из-за стрельбы. Текущий приказ: "${room.currentPhrase}". Напиши версию с одной маленькой ошибкой. Ответь ТОЛЬКО фразой.`;
                    modifiedPhrase = await askAI(prompt) || room.currentPhrase;
                }
            }
            room.currentPhrase = modifiedPhrase;
            room.transmissionIndex++;
            nextTransmission(room);
        }, 3000 + Math.random() * 2000);
    }
}

async function handleBotDiscussion(room) {
    const aliveBots = room.players.filter(p => p.isAlive && p.isBot);
    for (const bot of aliveBots) {
        setTimeout(async () => {
            if (room.phase !== PHASES.DISCUSSION) return;
            const history = room.chat.slice(-5).map(m => `${m.sender}: ${m.text}`).join('\n');
            const prompt = `Ты играешь в Mafia 2 (Reworck). Твой ник: ${bot.nickname}. Твоя роль: ${bot.role === 'killer' ? 'Предатель' : 'Гангстер'}. 
            Финальный приказ раунда: "${room.currentPhrase}". 
            Твоя сложность: ${bot.difficulty}. 
            Последние сообщения на сходке:
            ${history}
            Напиши короткое сообщение в чат. Если ты Предатель - веди себя как верный солдат, подозривай других. Если Гангстер - ищи крысу, которая исказила приказ Дона. Ответь ТОЛЬКО текстом сообщения.`;
            
            const messageText = await askAI(prompt);
            if (messageText && room.phase === PHASES.DISCUSSION) {
                const message = {
                    sender: bot.nickname,
                    text: messageText,
                    time: new Date().toLocaleTimeString()
                };
                room.chat.push(message);
                io.to(room.code).emit('newMessage', message);
            }
        }, Math.random() * 20000 + 5000);
    }
}

async function handleBotVoting(room) {
    const aliveBots = room.players.filter(p => p.isAlive && p.isBot && !p.hasVoted);
    for (const bot of aliveBots) {
        setTimeout(async () => {
            if (room.phase !== PHASES.VOTING) return;
            const victims = room.players.filter(p => p.isAlive && p.id !== bot.id);
            let targetId;
            
            if (bot.difficulty === 'ease') {
                targetId = victims[Math.floor(Math.random() * victims.length)].id;
            } else {
                const targetList = victims.map(v => `${v.nickname} (ID: ${v.id})`).join(', ');
                const prompt = `Игра BUNKEA. Ты: ${bot.nickname} (${bot.role}). Нужно проголосовать против кого-то. 
                Список живых: ${targetList}. 
                Финальная фраза раунда: "${room.currentPhrase}". 
                Напиши ТОЛЬКО ID игрока, за которого голосуешь.`;
                const aiResult = await askAI(prompt);
                const match = aiResult ? aiResult.match(/bot_[a-z0-9]+|[a-zA-Z0-9_-]{10,}/) : null;
                targetId = match ? match[0] : victims[Math.floor(Math.random() * victims.length)].id;
            }

            const target = room.players.find(p => p.id === targetId);
            if (target && target.isAlive) {
                bot.hasVoted = true;
                target.votes++;
                const totalAlive = room.players.filter(p => p.isAlive).length;
                const totalVotes = room.players.filter(p => p.isAlive && p.hasVoted).length;
                if (totalVotes >= totalAlive) {
                    processVotingResults(room);
                } else {
                    io.to(room.code).emit('updateRoom', room);
                }
            }
        }, Math.random() * 10000 + 2000);
    }
}

function startDiscussion(room) {
    room.phase = PHASES.DISCUSSION;
    io.to(room.code).emit('updateRoom', room);
    addLog(room.code, `Цепочка завершена. Финальная фраза: "${room.currentPhrase}"`);
    addLog(room.code, "Начало обсуждения. Кто исказил истину?");
    
    handleBotDiscussion(room);

    let timeLeft = room.settings.discussionDuration;
    const interval = setInterval(() => {
        timeLeft--;
        io.to(room.code).emit('timer', timeLeft);
        if (timeLeft <= 0 || room.phase !== PHASES.DISCUSSION) {
            clearInterval(interval);
            if (room.phase === PHASES.DISCUSSION) startElimination(room);
        }
    }, 1000);
}

function startElimination(room) {
    room.phase = PHASES.ELIMINATION;
    io.to(room.code).emit('updateRoom', room);
    addLog(room.code, "Маньяк выбирает жертву...");

    const killer = room.players.find(p => p.role === 'killer' && p.isAlive);
    if (killer && killer.isBot) {
        setTimeout(() => {
            const victims = room.players.filter(p => p.isAlive && p.role !== 'killer');
            const target = victims[Math.floor(Math.random() * victims.length)];
            if (target) {
                target.isAlive = false;
                addLog(room.code, `Игрок ${target.nickname} был устранен.`);
                startVoting(room);
            }
        }, 5000);
    }
}

function startVoting(room) {
    room.phase = PHASES.VOTING;
    io.to(room.code).emit('updateRoom', room);
    addLog(room.code, "Голосование началось.");
    handleBotVoting(room);
}

function processVotingResults(room) {
    const alivePlayers = room.players.filter(p => p.isAlive);
    let maxVotes = -1;
    let victims = [];

    alivePlayers.forEach(p => {
        if (p.votes > maxVotes) {
            maxVotes = p.votes;
            victims = [p];
        } else if (p.votes === maxVotes) {
            victims.push(p);
        }
    });

    if (victims.length > 1 || maxVotes === 0) {
        addLog(room.code, "Семья не пришла к согласию. Сегодня никто не отправится к рыбам.");
    } else {
        const victim = victims[0];
        victim.isAlive = false;
        addLog(room.code, `${victim.nickname} был ликвидирован по решению Семьи.`);
        if (victim.role === 'killer') {
            return endGame(room, 'innocents');
        }
    }

    checkWinConditions(room);
}

function checkWinConditions(room) {
    const killer = room.players.find(p => p.role === 'killer');
    const aliveInnocents = room.players.filter(p => p.isAlive && p.role === 'innocent');

    if (!killer.isAlive) {
        endGame(room, 'innocents');
    } else if (aliveInnocents.length <= 1) {
        endGame(room, 'killer');
    } else {
        startNewRound(room);
    }
}

function endGame(room, winner) {
    room.phase = PHASES.GAMEOVER;
    room.winner = winner;
    io.to(room.code).emit('gameOver', { room, winner });
    addLog(room.code, `Разборка окончена. Победили: ${winner === 'killer' ? 'Предатели' : 'Семья'}`);
}

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});
