import { io, Socket } from "socket.io-client";

const socket: Socket = io();

// State
let myNickname = '';
let currentRoom: any = null;
let myId: string | null = null;
let activeChat: string = 'public'; // 'public' or target player ID
let privateChats: any = {}; // { playerId: [messages] }

// Elements
const screens = {
    join: document.getElementById('screen-join'),
    lobby: document.getElementById('screen-lobby'),
    game: document.getElementById('screen-game'),
    gameover: document.getElementById('screen-gameover')
};

const nicknameInput = document.getElementById('nickname') as HTMLInputElement;
const roomCodeInput = document.getElementById('room-code') as HTMLInputElement;
const playersList = document.getElementById('players-list') as HTMLUListElement;
const displayCode = document.getElementById('display-code') as HTMLElement;
const gameDisplayCode = document.getElementById('game-display-code') as HTMLElement;
const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const chatMessages = document.getElementById('chat-messages') as HTMLElement;
const chatInput = document.getElementById('chat-input') as HTMLInputElement;
const gameLogs = document.getElementById('game-logs') as HTMLElement;
const actionOverlay = document.getElementById('action-overlay') as HTMLElement;
const overlayTitle = document.getElementById('overlay-title') as HTMLElement;
const overlayDesc = document.getElementById('overlay-desc') as HTMLElement;
const textFallback = document.getElementById('text-fallback') as HTMLElement;
const phraseInput = document.getElementById('phrase-input') as HTMLInputElement;
const btnSubmitPhrase = document.getElementById('btn-submit-phrase') as HTMLButtonElement;
const killerUI = document.getElementById('killer-ui') as HTMLElement;
const killerTargets = document.getElementById('killer-targets') as HTMLElement;
const votingUI = document.getElementById('voting-ui') as HTMLElement;
const votingTargets = document.getElementById('voting-targets') as HTMLElement;
const roleReveal = document.getElementById('role-reveal') as HTMLElement;
const assignedRole = document.getElementById('assigned-role') as HTMLElement;

// Initialize
(document.getElementById('btn-create') as HTMLButtonElement).onclick = () => {
    myNickname = nicknameInput.value.trim();
    if (myNickname) socket.emit('createRoom', { nickname: myNickname });
};

(document.getElementById('btn-join') as HTMLButtonElement).onclick = () => {
    myNickname = nicknameInput.value.trim();
    const code = roomCodeInput.value.trim().toUpperCase();
    if (myNickname && code) socket.emit('joinRoom', { nickname: myNickname, code });
};

(document.getElementById('btn-leave-guest') as HTMLButtonElement).onclick = () => {
    if (currentRoom) socket.emit('leaveRoom', currentRoom.code);
};

(document.getElementById('btn-leave-host') as HTMLButtonElement).onclick = () => {
    if (currentRoom) socket.emit('leaveRoom', currentRoom.code);
};

(window as any).showModal = (type: string) => {
    document.getElementById('modal-container')?.classList.remove('hidden');
    document.getElementById('modal-rules')?.classList.add('hidden');
    document.getElementById('modal-roles')?.classList.add('hidden');
    if (type === 'rules') document.getElementById('modal-rules')?.classList.remove('hidden');
    if (type === 'roles') document.getElementById('modal-roles')?.classList.remove('hidden');
};

(window as any).closeModal = () => {
    document.getElementById('modal-container')?.classList.add('hidden');
};

btnStart.onclick = () => {
    if (currentRoom) socket.emit('startGame', currentRoom.code);
};

chatInput.onkeypress = (e) => {
    if (e.key === 'Enter' && chatInput.value.trim()) {
        if (activeChat === 'public') {
            socket.emit('sendMessage', { code: currentRoom.code, text: chatInput.value });
        } else {
            socket.emit('sendPrivateMessage', { code: currentRoom.code, to: activeChat, text: chatInput.value });
        }
        chatInput.value = '';
    }
};

(window as any).selectChat = (target: string) => {
    activeChat = target;
    if (target !== 'public') markMessagesAsRead(target);
    renderMessages();
    renderTabs();
};

(window as any).toggleHostPanel = () => {
    const panel = document.getElementById('host-panel');
    panel?.classList.toggle('collapsed');
};

(window as any).setPhase = (phase: string) => {
    socket.emit('setPhase', { code: currentRoom.code, phase });
};

(window as any).startTimer = (seconds: number) => {
    socket.emit('startTimer', { code: currentRoom.code, seconds });
};

(window as any).rollDice = () => {
    socket.emit('rollDice', currentRoom.code);
};

(window as any).assignAutoRoles = () => {
    const players = currentRoom.players.filter((p: any) => p.role !== 'Ведущий');
    const assignments: any = {};
    const roles = ['Мафия', 'Шериф', 'Комиссар', 'Доктор'];
    const shuffled = [...players].sort(() => Math.random() - 0.5);
    
    roles.forEach((role, i) => {
        if (shuffled[i]) assignments[shuffled[i].id] = role;
    });
    shuffled.slice(roles.length).forEach(p => assignments[p.id] = 'Мирный');
    
    socket.emit('assignRoles', { code: currentRoom.code, assignments });
};

function renderTabs() {
    const tabs = document.getElementById('chat-tabs');
    if (!tabs) return;
    tabs.innerHTML = `<div class="chat-tab ${activeChat === 'public' ? 'active' : ''}" onclick="selectChat('public')">ОБЩИЙ</div>`;
    
    Object.keys(privateChats).forEach(id => {
        const p = currentRoom.players.find((player: any) => player.id === id);
        if (p) {
            const unreadCount = privateChats[id].filter((m: any) => m.senderId !== myId && !m.read).length;
            const notification = unreadCount > 0 ? `data-count="${unreadCount}"` : '';
            const notificationClass = unreadCount > 0 ? 'has-notification' : '';
            tabs.innerHTML += `<div class="chat-tab ${activeChat === id ? 'active' : ''} ${notificationClass}" ${notification} onclick="selectChat('${id}')">${p.nickname.toUpperCase()}</div>`;
        }
    });
}

function markMessagesAsRead(chatId: string) {
    if (privateChats[chatId]) {
        privateChats[chatId].forEach((m: any) => m.read = true);
        renderTabs();
    }
}

function renderMessages() {
    chatMessages.innerHTML = '';
    const messages = activeChat === 'public' ? currentRoom.chat : (privateChats[activeChat] || []);
    messages.forEach((msg: any) => {
        const div = document.createElement('div');
        div.className = 'msg';
        div.innerHTML = `<span class="msg-sender">${msg.sender}:</span> <span>${msg.text}</span>`;
        chatMessages.appendChild(div);
    });
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

btnSubmitPhrase.onclick = () => {
    const phrase = phraseInput.value.trim();
    if (phrase) {
        socket.emit('submitPhrase', { code: currentRoom.code, phrase });
        textFallback.classList.add('hidden');
        actionOverlay.classList.add('hidden');
    }
};

(window as any).addBot = (difficulty: string) => {
    if (currentRoom) socket.emit('addBot', { code: currentRoom.code, difficulty });
};

(window as any).kickPlayer = (playerId: string) => {
    if (currentRoom) socket.emit('kickPlayer', { code: currentRoom.code, playerId });
};

// Socket Events
socket.on('connect', () => { myId = socket.id || null; });

socket.on('roomCreated', (room) => {
    currentRoom = room;
    showScreen('lobby');
    updateLobby();
});

socket.on('left', () => {
    currentRoom = null;
    showScreen('join');
});

socket.on('kicked', () => {
    alert('Вы были исключены из комнаты.');
    currentRoom = null;
    showScreen('join');
});

socket.on('updateRoom', (room) => {
    currentRoom = room;
    if (screens.lobby?.classList.contains('hidden') && room.phase === 'LOBBY') {
        showScreen('lobby');
    }
    updateLobby();
    if (room.phase !== 'LOBBY') {
        updateGameUI();
    }
});

socket.on('gameStarted', (room) => {
    currentRoom = room;
    showScreen('game');
    showRoleReveal();
    updateGameUI();
});

socket.on('phaseChanged', (data) => {
    if (data.phase === 'TRANSMISSION') {
        handleTransmission(data);
    }
});

socket.on('timer', (time) => {
    const timerEl = document.getElementById('game-timer');
    if (timerEl) timerEl.innerText = time;
});

socket.on('newMessage', (msg) => {
    if (activeChat === 'public') {
        const div = document.createElement('div');
        div.className = 'msg';
        div.innerHTML = `<span class="msg-sender">${msg.sender}:</span> <span>${msg.text}</span>`;
        chatMessages.appendChild(div);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
});

socket.on('newPrivateMessage', ({ with: otherId, msg }) => {
    if (!privateChats[otherId]) privateChats[otherId] = [];
    privateChats[otherId].push(msg);
    renderTabs();
    if (activeChat === otherId) renderMessages();
});

socket.on('diceRolled', (val) => {
    showDiceAnimation(val);
});

socket.on('phaseAnnouncement', (data) => {
    showAnnouncement(data.text, data.sound);
});

socket.on('timerStarted', (seconds) => {
    startTimerDisplay(seconds);
});

socket.on('newLog', (text) => {
    const div = document.createElement('div');
    div.style.marginBottom = '4px';
    div.innerText = `> ${text}`;
    gameLogs.prepend(div);
});

function showAnnouncement(text: string, sound?: string) {
    const announcement = document.getElementById('center-announcement');
    if (announcement) {
        announcement.innerText = text;
        announcement.classList.remove('hidden');
        
        if (sound) playSound(sound);
        
        setTimeout(() => {
            announcement.style.animation = 'timerFadeOut 0.5s forwards';
            setTimeout(() => {
                announcement.classList.add('hidden');
                announcement.style.animation = '';
            }, 500);
        }, 2000);
    }
}

function showDiceAnimation(result: number) {
    const diceContainer = document.getElementById('dice-animation');
    const diceFace = document.getElementById('dice-face');
    
    if (diceContainer && diceFace) {
        diceFace.innerText = result.toString();
        diceContainer.classList.remove('hidden');
        
        playSound('dice');
        
        setTimeout(() => {
            diceContainer.style.animation = 'timerFadeOut 0.5s forwards';
            setTimeout(() => {
                diceContainer.classList.add('hidden');
                diceContainer.style.animation = '';
            }, 500);
        }, 2500);
    }
}

function startTimerDisplay(totalSeconds: number) {
    const timerEl = document.getElementById('timer-display');
    if (!timerEl) return;
    
    let remaining = totalSeconds;
    timerEl.classList.remove('hidden');
    
    const interval = setInterval(() => {
        const mins = Math.floor(remaining / 60);
        const secs = remaining % 60;
        timerEl.innerText = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        
        if (remaining <= 0) {
            clearInterval(interval);
            timerEl.style.animation = 'timerFadeOut 0.5s forwards';
            setTimeout(() => {
                timerEl.classList.add('hidden');
                timerEl.style.animation = '';
            }, 500);
        }
        remaining--;
    }, 1000);
}

function playSound(type: string) {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gainNode = context.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(context.destination);
    
    if (type === 'mafia') {
        // Among Us style "dun dun"
        oscillator.frequency.value = 200;
        oscillator.type = 'sine';
        gainNode.gain.setValueAtTime(0.3, context.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, context.currentTime + 0.5);
        oscillator.start(context.currentTime);
        oscillator.stop(context.currentTime + 0.5);
    } else if (type === 'dice') {
        oscillator.frequency.value = 800;
        oscillator.type = 'square';
        gainNode.gain.setValueAtTime(0.1, context.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, context.currentTime + 0.1);
        oscillator.start(context.currentTime);
        oscillator.stop(context.currentTime + 0.1);
    }
}

socket.on('gameOver', ({ room, winner }) => {
    currentRoom = room;
    showScreen('gameover');
    (document.getElementById('winner-text') as HTMLElement).innerText = winner === 'killer' ? 'ПОБЕДА МАНЬЯКА' : 'ПОБЕДА МИРНЫХ';
    const killer = room.players.find((p: any) => p.role === 'killer');
    (document.getElementById('killer-reveal') as HTMLElement).innerText = killer.nickname;
});

socket.on('error', (msg) => {
    alert(msg);
});

// UI Functions
function showScreen(id: keyof typeof screens) {
    Object.values(screens).forEach(s => s?.classList.add('hidden'));
    screens[id]?.classList.remove('hidden');
}

function updateLobby() {
    displayCode.innerText = currentRoom.code;
    playersList.innerHTML = '';
    currentRoom.players.forEach((p: any) => {
        const li = document.createElement('li');
        li.style.display = 'flex';
        li.style.justifyContent = 'space-between';
        li.style.alignItems = 'center';
        li.style.padding = '10px 0';
        li.style.borderBottom = '1px solid #111';
        
        let kickBtn = '';
        if (socket.id === currentRoom.hostId && p.id !== socket.id) {
            kickBtn = `<span class="kick-btn" style="color: #600; cursor: pointer; font-size: 0.6rem;" onclick="kickPlayer('${p.id}')">[ВЫГНАТЬ]</span>`;
        }
        
        li.innerHTML = `
            <div style="font-size: 0.8rem; letter-spacing: 1px;">
                ${p.nickname} 
                <span style="color: var(--text-dim); font-size: 0.6rem; margin-left: 5px;">${p.id === currentRoom.hostId ? '• ДОН' : ''} ${p.isBot ? '• AI' : ''}</span>
            </div>
            ${kickBtn}
        `;
        playersList.appendChild(li);
    });

    const hostControls = document.getElementById('host-controls');
    const btnLeaveGuest = document.getElementById('btn-leave-guest');
    const btnLeaveHost = document.getElementById('btn-leave-host');

    if (socket.id === currentRoom.hostId) {
        btnStart.classList.remove('hidden');
        btnLeaveHost?.classList.remove('hidden');
        btnLeaveGuest?.classList.add('hidden');
        hostControls?.classList.remove('hidden');
        document.getElementById('wait-message')?.classList.add('hidden');
    } else {
        btnStart.classList.add('hidden');
        btnLeaveHost?.classList.add('hidden');
        btnLeaveGuest?.classList.remove('hidden');
        hostControls?.classList.add('hidden');
        document.getElementById('wait-message')?.classList.remove('hidden');
    }
}

function updateGameUI() {
    gameDisplayCode.innerText = currentRoom.code;
    const phaseEl = document.getElementById('game-phase');
    if (phaseEl) phaseEl.innerText = currentRoom.phase;
    
    const grid = document.getElementById('players-grid') as HTMLElement;
    grid.innerHTML = '';
    const players = currentRoom.players;
    
    players.forEach((p: any) => {
        const row = document.createElement('div');
        row.className = `player-row ${p.isAlive ? '' : 'dead'} ${activeChat === p.id ? 'selected' : ''}`;
        row.onclick = () => {
            if (p.id !== myId) {
                if (!privateChats[p.id]) privateChats[p.id] = [];
                (window as any).selectChat(p.id);
            }
        };

        const statusText = p.id === myId ? 'ВЫ' : (p.role === 'Ведущий' ? 'ВЕДУЩИЙ' : (p.isAlive ? 'ГОРОД' : 'УСТРАНЕН'));
        
        row.innerHTML = `
            <div style="font-size: 0.9rem; color: var(--text-dim);">${p.nickname.toUpperCase()}</div>
            <div style="font-size: 0.75rem; color: ${p.id === myId ? 'var(--accent)' : '#555'}; text-align: center;">${p.role || 'Ожидание'}</div>
            <div style="font-size: 0.7rem; color: var(--text-dim); text-align: right;">${statusText}</div>
        `;
        grid.appendChild(row);
    });

    const hostPanel = document.getElementById('host-panel');
    if (socket.id === currentRoom.hostId) {
        hostPanel?.classList.remove('hidden');
    } else {
        hostPanel?.classList.add('hidden');
    }
    
    actionOverlay.classList.add('hidden');
}

function showRoleReveal() {
    const me = currentRoom.players.find((p: any) => p.id === myId);
    assignedRole.innerText = me.role === 'killer' ? 'ВЫ МАНЬЯК' : 'ВЫ МИРНЫЙ';
    assignedRole.style.color = me.role === 'killer' ? '#900' : '#fff';
    const descEl = document.getElementById('role-desc');
    if (descEl) descEl.innerText = me.role === 'killer' ? 'Устраните всех, пока вас не поймали.' : 'Найдите того, кто искажает реальность.';
    roleReveal.classList.remove('hidden');
    setTimeout(() => {
        roleReveal.classList.add('hidden');
    }, 4000);
}

function handleTransmission(data: any) {
    const pair = data.activePair;
    const callStatus = document.getElementById('call-status');
    if (pair.from === myId) {
        actionOverlay.classList.remove('hidden');
        overlayTitle.innerText = "УСТАНОВКА СВЯЗИ";
        overlayDesc.innerText = `КАНАЛ ОТКРЫТ. ПЕРЕДАЙТЕ: "${data.phrase.toUpperCase()}"`;
        textFallback.classList.remove('hidden');
        if (callStatus) callStatus.classList.remove('hidden');
        phraseInput.value = data.phrase;
    } else if (pair.to === myId) {
        actionOverlay.classList.remove('hidden');
        overlayTitle.innerText = "ВХОДЯЩИЙ СИГНАЛ";
        overlayDesc.innerText = "ПРИЕМ ДАННЫХ ОТ ОПЕРАТИВНИКА...";
        if (callStatus) callStatus.classList.remove('hidden');
    }
}

function showKillerUI() {
    actionOverlay.classList.remove('hidden');
    killerUI.classList.remove('hidden');
    overlayTitle.innerText = "НОЧЬ";
    overlayDesc.innerText = "Выберите того, кто не доживет до утра.";
    killerTargets.innerHTML = '';
    
    currentRoom.players.forEach((p: any) => {
        if (p.isAlive && p.id !== myId) {
            const btn = document.createElement('button');
            btn.style.background = 'transparent';
            btn.style.color = 'white';
            btn.style.border = '1px solid #444';
            btn.style.padding = '10px';
            btn.style.margin = '5px';
            btn.style.width = '100%';
            btn.innerText = p.nickname;
            btn.onclick = () => socket.emit('killerAction', { code: currentRoom.code, targetId: p.id });
            killerTargets.appendChild(btn);
        }
    });
}

function showVotingUI() {
    actionOverlay.classList.remove('hidden');
    votingUI.classList.remove('hidden');
    overlayTitle.innerText = "ГОЛОСОВАНИЕ";
    overlayDesc.innerText = "Кто среди нас лишний?";
    votingTargets.innerHTML = '';
    
    currentRoom.players.forEach((p: any) => {
        if (p.isAlive) {
            const btn = document.createElement('button');
            btn.style.background = 'transparent';
            btn.style.color = 'white';
            btn.style.border = '1px solid #444';
            btn.style.padding = '10px';
            btn.style.margin = '5px';
            btn.style.width = '100%';
            btn.innerText = p.nickname;
            btn.onclick = () => {
                socket.emit('vote', { code: currentRoom.code, targetId: p.id });
                actionOverlay.classList.add('hidden');
            };
            votingTargets.appendChild(btn);
        }
    });
}
