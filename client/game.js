let socket;
let canvas;
let ctx;
let myPlayerId = null;
let gameState = {
    players: [],
    bots: [],
    foods: [],
    leaderboard: [],
    stats: { playerCount: 0, botCount: 0 },
    playerRanks: {}
};
let worldWidth = 3000;
let worldHeight = 3000;
let selectedColor = 'blue';
let mouseX = 0;
let mouseY = 0;

let useKeyboard = false;
let keysPressed = {};
let keyboardTargetX = 0;
let keyboardTargetY = 0;

const isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

document.addEventListener('DOMContentLoaded', () => {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    
    setupColorPicker();
    
    document.getElementById('joinBtn').addEventListener('click', joinGame);
    document.getElementById('leaveBtn').addEventListener('click', leaveGame);
    document.getElementById('respawnBtn').addEventListener('click', respawn);
    document.getElementById('backToMenuBtn').addEventListener('click', backToMenu);

    if (!isMobile) {
        document.addEventListener('keydown', (e) => {
            keysPressed[e.key.toLowerCase()] = true;
            if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) {
                useKeyboard = true;
            }
        });

        document.addEventListener('keyup', (e) => {
            keysPressed[e.key.toLowerCase()] = false;
        });
    }

    if (isMobile) {
        canvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            const touch = e.touches[0];
            mouseX = touch.clientX;
            mouseY = touch.clientY;
            useKeyboard = false;
        }, { passive: false });
    }
});

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

function setupColorPicker() {
    const colorOptions = document.querySelectorAll('.color-option');
    
    colorOptions.forEach(option => {
        option.addEventListener('click', () => {
            colorOptions.forEach(opt => opt.classList.remove('selected'));
            option.classList.add('selected');
            selectedColor = option.dataset.color;
        });
    });
    
    const defaultColor = document.querySelector('.color-option[data-color="blue"]');
    if (defaultColor) {
        defaultColor.classList.add('selected');
    }
}

function connectToServer() {
    const serverUrl = window.location.origin;
    socket = io(serverUrl);
    
    socket.on('init', (data) => {
        myPlayerId = data.id;
        worldWidth = data.world.width;
        worldHeight = data.world.height;
        keyboardTargetX = worldWidth / 2;
        keyboardTargetY = worldHeight / 2;
        console.log('Инициализирован игрок:', myPlayerId);
    });
    
    socket.on('gameState', (data) => {
        gameState = data;
        updateUI();
    });
    
    socket.on('death', (data) => {
        showDeathModal(data);
    });
    
    socket.on('error', (error) => {
        console.error('Ошибка сокета:', error);
        alert('Ошибка подключения к серверу');
    });

    socket.on('disconnect', () => {
        console.log('Отключено от сервера');
    });
}

function joinGame() {
    const nickname = document.getElementById('nickname').value.trim();
    
    if (!nickname) {
        alert('Пожалуйста, введите никнейм!');
        return;
    }
    
    useKeyboard = false;
    keysPressed = {};
    keyboardTargetX = worldWidth / 2;
    keyboardTargetY = worldHeight / 2;

    connectToServer();
    
    socket.emit('join', {
        name: nickname,
        color: selectedColor
    });
    
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('gameScreen').classList.remove('hidden');
    
    gameLoop();
}

function leaveGame() {
    if (socket) {
        socket.disconnect();
    }
    
    document.getElementById('gameScreen').classList.add('hidden');
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('nickname').value = '';
    myPlayerId = null;
}

function showDeathModal(data) {
    const modal = document.getElementById('deathModal');
    const message = document.getElementById('deathMessage');

    const killerType = data.killerIsBot ? '🤖 Бот' : '👤 Игрок';
    message.innerHTML = `
        <p>Вас съел <strong>${killerType}</strong> <strong>${data.killer}</strong></p>
        <p>У него было <strong>${data.killerScore}</strong> очков</p>
    `;

    modal.classList.remove('hidden');
}

function respawn() {
    const modal = document.getElementById('deathModal');
    modal.classList.add('hidden');
}

function backToMenu() {
    const modal = document.getElementById('deathModal');
    modal.classList.add('hidden');

    if (socket) {
        socket.disconnect();
    }

    document.getElementById('gameScreen').classList.add('hidden');
    document.getElementById('loginScreen').classList.remove('hidden');

    myPlayerId = null;
}

function getMyPlayer() {
    const allPlayers = [...gameState.players, ...gameState.bots];
    return allPlayers.find(p => p.id === myPlayerId);
}

function sendMovement() {
    const player = getMyPlayer();
    if (!player) return;
    
    let targetX, targetY;

    if (isMobile) {
        targetX = player.x + (mouseX - canvas.width / 2);
        targetY = player.y + (mouseY - canvas.height / 2);
    } else {
        const speed = 100;
        if (keysPressed['w'] || keysPressed['arrowup']) {
            keyboardTargetY -= speed;
        }
        if (keysPressed['s'] || keysPressed['arrowdown']) {
            keyboardTargetY += speed;
        }
        if (keysPressed['a'] || keysPressed['arrowleft']) {
            keyboardTargetX -= speed;
        }
        if (keysPressed['d'] || keysPressed['arrowright']) {
            keyboardTargetX += speed;
        }

        keyboardTargetX = Math.max(0, Math.min(worldWidth, keyboardTargetX));
        keyboardTargetY = Math.max(0, Math.min(worldHeight, keyboardTargetY));

        targetX = keyboardTargetX;
        targetY = keyboardTargetY;
    }

    socket.emit('move', { x: targetX, y: targetY });
}

function gameLoop() {
    update();
    render();
    requestAnimationFrame(gameLoop);
}

function update() {
    sendMovement();
}

function render() {
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    const player = getMyPlayer();
    
    let cameraX = worldWidth / 2;
    let cameraY = worldHeight / 2;
    let scale = 1;
    
    if (player) {
        cameraX = player.x;
        cameraY = player.y;
        scale = Math.max(0.5, 1 - (player.radius - 20) / 300);
    }
    
    ctx.save();
    
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-cameraX, -cameraY);
    
    drawGrid();
    
    gameState.foods.forEach(food => {
        drawFood(food);
    });
    
    gameState.bots.forEach(bot => {
        drawPlayer(bot);
    });
    
    gameState.players.forEach(p => {
        drawPlayer(p);
    });
    
    ctx.restore();
}

function drawGrid() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    
    const gridSize = 50;
    
    for (let x = 0; x <= worldWidth; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, worldHeight);
        ctx.stroke();
    }
    
    for (let y = 0; y <= worldHeight; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(worldWidth, y);
        ctx.stroke();
    }
    
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, worldWidth, worldHeight);
}

function drawFood(food) {
    ctx.beginPath();
    ctx.arc(food.x, food.y, food.radius, 0, Math.PI * 2);
    ctx.fillStyle = food.color;
    ctx.fill();
    
    // Без свечения для производительности
}

function drawPlayer(player) {
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
    ctx.fillStyle = player.color;
    ctx.fill();
    
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();
    
    const fontSize = Math.max(12, player.radius / 2.5);
    ctx.font = `bold ${fontSize}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'white';
    ctx.strokeStyle = 'black';
    ctx.lineWidth = 3;
    
    ctx.strokeText(player.name, player.x, player.y - fontSize * 0.5);
    ctx.fillText(player.name, player.x, player.y - fontSize * 0.5);

    const scoreFontSize = Math.max(10, fontSize * 0.7);
    ctx.font = `bold ${scoreFontSize}px Arial`;
    ctx.fillStyle = '#FFD700';
    ctx.strokeStyle = 'black';
    ctx.lineWidth = 2;

    const scoreText = Math.floor(player.score).toString();
    ctx.strokeText(scoreText, player.x, player.y + fontSize * 0.5);
    ctx.fillText(scoreText, player.x, player.y + fontSize * 0.5);

    if (player.isBot) {
        ctx.font = `${scoreFontSize}px Arial`;
        ctx.fillStyle = '#ff4757';
        ctx.fillText('🤖', player.x, player.y + player.radius + scoreFontSize);
    }
}

function updateUI() {
    const player = getMyPlayer();
    
    const scoreDisplay = document.getElementById('scoreDisplay');
    if (player) {
        scoreDisplay.textContent = `Очки: ${Math.floor(player.score)}`;
    }
    
    updateLeaderboard();
}

function updateLeaderboard() {
    const leaderboardList = document.getElementById('leaderboardList');
    leaderboardList.innerHTML = '';
    
    const statsLi = document.createElement('li');
    statsLi.style.background = 'rgba(102, 126, 234, 0.2)';
    statsLi.style.justifyContent = 'center';
    statsLi.innerHTML = `
        <span>👤 ${gameState.stats.playerCount} игроков</span>
        <span>🤖 ${gameState.stats.botCount} ботов</span>
    `;
    leaderboardList.appendChild(statsLi);

    gameState.leaderboard.forEach((entry, index) => {
        const li = document.createElement('li');
        
        const playerInfo = document.createElement('div');
        playerInfo.className = 'player-info';
        
        const rank = document.createElement('span');
        rank.textContent = `${index + 1}. `;
        
        const name = document.createElement('span');
        name.className = 'player-name';
        name.textContent = entry.name;
        
        const tag = document.createElement('span');
        tag.className = entry.isBot ? 'bot-tag' : 'player-tag';
        tag.textContent = entry.isBot ? 'БОТ' : 'ИГРОК';
        
        playerInfo.appendChild(rank);
        playerInfo.appendChild(name);
        playerInfo.appendChild(tag);
        
        const score = document.createElement('span');
        score.textContent = Math.floor(entry.score);
        
        li.appendChild(playerInfo);
        li.appendChild(score);
        
        if (entry.id === myPlayerId) {
            li.style.background = 'rgba(46, 213, 115, 0.4)';
        }

        leaderboardList.appendChild(li);
    });

    const player = getMyPlayer();
    if (player && gameState.playerRanks[myPlayerId] > 10) {
        const myRank = gameState.playerRanks[myPlayerId];
        const myRankLi = document.createElement('li');
        myRankLi.style.background = 'rgba(46, 213, 115, 0.3)';
        myRankLi.style.border = '2px solid #2ed573';

        const playerInfo = document.createElement('div');
        playerInfo.className = 'player-info';

        const rank = document.createElement('span');
        rank.textContent = `${myRank}. `;

        const name = document.createElement('span');
        name.className = 'player-name';
        name.textContent = player.name;
        name.style.color = '#2ed573';

        const tag = document.createElement('span');
        tag.className = 'player-tag';
        tag.textContent = 'ВЫ';

        playerInfo.appendChild(rank);
        playerInfo.appendChild(name);
        playerInfo.appendChild(tag);

        const score = document.createElement('span');
        score.textContent = Math.floor(player.score);

        myRankLi.appendChild(playerInfo);
        myRankLi.appendChild(score);

        leaderboardList.appendChild(myRankLi);
    }
}
