const socket = io();

// State
let myNickname = '';
let currentRoom = null;
let myId = null;
let localStream = null;
let peerConnections = {};

// Elements
const screens = {
    join: document.getElementById('screen-join'),
    lobby: document.getElementById('screen-lobby'),
    game: document.getElementById('screen-game'),
    gameover: document.getElementById('screen-gameover')
};

const nicknameInput = document.getElementById('nickname');
const roomCodeInput = document.getElementById('room-code');
const playersList = document.getElementById('players-list');
const displayCode = document.getElementById('display-code');
const gameDisplayCode = document.getElementById('game-display-code');
const btnStart = document.getElementById('btn-start');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const gameLogs = document.getElementById('game-logs');
const actionOverlay = document.getElementById('action-overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayDesc = document.getElementById('overlay-desc');
const textFallback = document.getElementById('text-fallback');
const phraseInput = document.getElementById('phrase-input');
const btnSubmitPhrase = document.getElementById('btn-submit-phrase');
const killerUI = document.getElementById('killer-ui');
const killerTargets = document.getElementById('killer-targets');
const votingUI = document.getElementById('voting-ui');
const votingTargets = document.getElementById('voting-targets');
const roleReveal = document.getElementById('role-reveal');
const assignedRole = document.getElementById('assigned-role');

// Initialize
document.getElementById('btn-create').onclick = () => {
    myNickname = nicknameInput.value.trim();
    if (myNickname) socket.emit('createRoom', { nickname: myNickname });
};

document.getElementById('btn-join').onclick = () => {
    myNickname = nicknameInput.value.trim();
    const code = roomCodeInput.value.trim().toUpperCase();
    if (myNickname && code) socket.emit('joinRoom', { nickname: myNickname, code });
};

btnStart.onclick = () => {
    if (currentRoom) socket.emit('startGame', currentRoom.code);
};

chatInput.onkeypress = (e) => {
    if (e.key === 'Enter' && chatInput.value.trim()) {
        socket.emit('sendMessage', { code: currentRoom.code, text: chatInput.value });
        chatInput.value = '';
    }
};

btnSubmitPhrase.onclick = () => {
    const phrase = phraseInput.value.trim();
    if (phrase) {
        socket.emit('submitPhrase', { code: currentRoom.code, phrase });
        textFallback.classList.add('hidden');
        actionOverlay.classList.add('hidden');
    }
};

document.getElementById('btn-restart').onclick = () => {
    location.reload();
};

// Socket Events
socket.on('connect', () => { myId = socket.id; });

socket.on('roomCreated', (room) => {
    currentRoom = room;
    showScreen('lobby');
    updateLobby();
});

socket.on('updateRoom', (room) => {
    currentRoom = room;
    if (screens.lobby.classList.contains('hidden') && room.phase === 'LOBBY') {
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
    document.getElementById('game-timer').innerText = time;
});

socket.on('newMessage', (msg) => {
    const div = document.createElement('div');
    div.className = 'message';
    div.innerHTML = `<span class="sender">${msg.sender}:</span><span class="text">${msg.text}</span>`;
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
});

socket.on('newLog', (text) => {
    const div = document.createElement('div');
    div.innerText = `[${new Date().toLocaleTimeString()}] ${text}`;
    gameLogs.prepend(div);
});

socket.on('gameOver', ({ room, winner }) => {
    currentRoom = room;
    showScreen('gameover');
    document.getElementById('winner-text').innerText = winner === 'killer' ? 'ПОБЕДА МАНЬЯКА' : 'ПОБЕДА МИРНЫХ';
    const killer = room.players.find(p => p.role === 'killer');
    document.getElementById('killer-reveal').innerText = killer.nickname;
});

socket.on('error', (msg) => {
    alert(msg);
});

// UI Functions
function showScreen(id) {
    Object.values(screens).forEach(s => s.classList.add('hidden'));
    screens[id].classList.remove('hidden');
}

function updateLobby() {
    displayCode.innerText = currentRoom.code;
    playersList.innerHTML = '';
    currentRoom.players.forEach(p => {
        const li = document.createElement('li');
        li.innerHTML = `<span>${p.nickname}</span> <span>${p.id === currentRoom.hostId ? '(HOST)' : ''}</span>`;
        playersList.appendChild(li);
    });

    if (socket.id === currentRoom.hostId) {
        btnStart.classList.remove('hidden');
        document.getElementById('wait-message').classList.add('hidden');
    } else {
        btnStart.classList.add('hidden');
        document.getElementById('wait-message').classList.remove('hidden');
    }
}

function updateGameUI() {
    gameDisplayCode.innerText = currentRoom.code;
    document.getElementById('game-phase').innerText = currentRoom.phase;
    
    const circle = document.getElementById('players-circle');
    circle.innerHTML = '';
    const players = currentRoom.players;
    const angleStep = (2 * Math.PI) / players.length;
    
    players.forEach((p, i) => {
        const angle = i * angleStep - Math.PI / 2;
        const x = 250 + 200 * Math.cos(angle);
        const y = 250 + 200 * Math.sin(angle);
        
        const node = document.createElement('div');
        node.className = `player-node ${p.isAlive ? '' : 'dead'}`;
        if (currentRoom.phase === 'TRANSMISSION') {
            const pair = currentRoom.chain[currentRoom.transmissionIndex];
            if (pair && (p.id === pair.from || p.id === pair.to)) {
                node.classList.add('active');
            }
        }
        
        node.style.left = `${x}px`;
        node.style.top = `${y}px`;
        node.innerHTML = `
            <div class="player-avatar">${p.isAlive ? '' : '†'}</div>
            <div class="player-name">${p.nickname} ${p.id === myId ? '(ВЫ)' : ''}</div>
            <div class="player-votes">${p.votes > 0 ? '•'.repeat(p.votes) : ''}</div>
        `;
        circle.appendChild(node);
    });

    // Phase specific UI
    actionOverlay.classList.add('hidden');
    textFallback.classList.add('hidden');
    killerUI.classList.add('hidden');
    votingUI.classList.add('hidden');

    const me = currentRoom.players.find(p => p.id === myId);
    if (!me || !me.isAlive) {
        document.getElementById('chat-input').disabled = true;
        document.getElementById('chat-input').placeholder = "ВЫ МЕРТВЫ";
        return;
    }

    if (currentRoom.phase === 'ELIMINATION' && me.role === 'killer') {
        showKillerUI();
    } else if (currentRoom.phase === 'VOTING' && !me.hasVoted) {
        showVotingUI();
    }
}

function showRoleReveal() {
    const me = currentRoom.players.find(p => p.id === myId);
    assignedRole.innerText = me.role === 'killer' ? 'ВЫ МАНЬЯК' : 'ВЫ МИРНЫЙ';
    assignedRole.style.color = me.role === 'killer' ? '#900' : '#fff';
    document.getElementById('role-desc').innerText = me.role === 'killer' ? 'Устраните всех, пока вас не поймали.' : 'Найдите того, кто искажает реальность.';
    roleReveal.classList.remove('hidden');
    setTimeout(() => {
        roleReveal.classList.add('hidden');
    }, 4000);
}

async function handleTransmission(data) {
    const pair = data.activePair;
    if (pair.from === myId) {
        actionOverlay.classList.remove('hidden');
        overlayTitle.innerText = "ВАША ОЧЕРЕДЬ";
        overlayDesc.innerText = `Передайте это следующему: "${data.phrase}"`;
        textFallback.classList.remove('hidden');
        phraseInput.value = data.phrase;
        
        // Attempt Audio
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            initPeer(pair.to, stream, true);
        } catch (e) {
            console.log("Audio not available, using text only.");
        }
    } else if (pair.to === myId) {
        actionOverlay.classList.remove('hidden');
        overlayTitle.innerText = "ВЫ СЛУШАЕТЕ";
        overlayDesc.innerText = "Ожидайте сообщения от предыдущего игрока...";
        
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            initPeer(pair.from, stream, false);
        } catch (e) {
            console.log("Audio not available.");
        }
    }
}

function initPeer(targetId, stream, isInitiator) {
    const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    stream.getTracks().forEach(track => pc.addTrack(track, stream));

    pc.onicecandidate = ({ candidate }) => {
        if (candidate) socket.emit('signal', { to: targetId, signal: candidate });
    };

    pc.ontrack = (event) => {
        const audio = document.createElement('audio');
        audio.srcObject = event.streams[0];
        audio.autoplay = true;
        document.body.appendChild(audio);
    };

    if (isInitiator) {
        pc.createOffer().then(offer => {
            pc.setLocalDescription(offer);
            socket.emit('signal', { to: targetId, signal: offer });
        });
    }

    socket.on('signal', async ({ from, signal }) => {
        if (from !== targetId) return;
        if (signal.type === 'offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(signal));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit('signal', { to: from, signal: answer });
        } else if (signal.type === 'answer') {
            await pc.setRemoteDescription(new RTCSessionDescription(signal));
        } else if (signal.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(signal));
        }
    });
}

function showKillerUI() {
    actionOverlay.classList.remove('hidden');
    killerUI.classList.remove('hidden');
    overlayTitle.innerText = "НОЧЬ";
    overlayDesc.innerText = "Выберите того, кто не доживет до утра.";
    killerTargets.innerHTML = '';
    
    currentRoom.players.forEach(p => {
        if (p.isAlive && p.id !== myId) {
            const btn = document.createElement('button');
            btn.className = 'target-btn';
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
    
    currentRoom.players.forEach(p => {
        if (p.isAlive) {
            const btn = document.createElement('button');
            btn.className = 'target-btn';
            btn.innerText = p.nickname;
            btn.onclick = () => {
                socket.emit('vote', { code: currentRoom.code, targetId: p.id });
                actionOverlay.classList.add('hidden');
            };
            votingTargets.appendChild(btn);
        }
    });
}
