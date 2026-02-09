const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Статические файлы из папки client
app.use(express.static(path.join(__dirname, '../client')));

// Конфигурация игры
const GAME_CONFIG = {
  WORLD_WIDTH: 3000,
  WORLD_HEIGHT: 3000,
  INITIAL_FOOD_COUNT: 200, // Уменьшено для производительности
  FOOD_SPAWN_RATE: 100,
  BOT_COUNT: 10,
  MAX_BOT_COUNT: 15,
  MIN_BOT_COUNT: 5,
  BOT_UPDATE_INTERVAL: 100
};

// Цвета для игроков
const COLORS = {
  'black': '#000000',
  'red': '#FF0000',
  'yellow': '#FFFF00',
  'blue': '#0000FF',
  'green': '#00FF00',
  'pink': '#FFC0CB',
  'cyan': '#00FFFF',
  'purple': '#800080',
  'orange': '#FFA500'
};

// Игровое состояние
let players = new Map();
let bots = new Map();
let foods = [];
let botIdCounter = 0;
let foodIdCounter = 0;

// Класс Игрока
class Player {
  constructor(id, name, color, x, y, isBot = false) {
    this.id = id;
    this.name = name;
    this.color = color;
    this.x = x || Math.random() * GAME_CONFIG.WORLD_WIDTH;
    this.y = y || Math.random() * GAME_CONFIG.WORLD_HEIGHT;
    this.radius = 20;
    this.score = 0;
    this.isBot = isBot;
    this.speed = 3;
    this.targetX = this.x;
    this.targetY = this.y;
  }

  update() {
    // Скорость зависит от размера
    this.speed = Math.max(1, 5 - this.radius / 50);
    
    // Движение к цели
    const dx = this.targetX - this.x;
    const dy = this.targetY - this.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance > 1) {
      this.x += (dx / distance) * this.speed;
      this.y += (dy / distance) * this.speed;
    }
    
    // Ограничение границами мира
    this.x = Math.max(this.radius, Math.min(GAME_CONFIG.WORLD_WIDTH - this.radius, this.x));
    this.y = Math.max(this.radius, Math.min(GAME_CONFIG.WORLD_HEIGHT - this.radius, this.y));
  }

  eat(amount) {
    this.score += amount;
    // Быстрый рост после каждого съеденного шарика
    this.radius = 20 + Math.sqrt(this.score) * 3;
  }
}

// Класс Бота с ИИ
class Bot extends Player {
  constructor() {
    botIdCounter++;
    const colorKeys = Object.keys(COLORS);
    const randomColor = colorKeys[Math.floor(Math.random() * colorKeys.length)];
    const botNames = ['Bot1', 'Bot2', 'Bot3', 'Bot4', 'Bot5', 'Killer', 'Hunter', 'Pro', 'Noob', 'Master'];
    const randomName = botNames[Math.floor(Math.random() * botNames.length)] + botIdCounter;
    super(`bot_${botIdCounter}`, randomName, randomColor);
    this.isBot = true;
    this.changeTargetTimer = 0;
    this.huntMode = false;
    this.huntTarget = null;
    this.smoothTargetX = this.x;
    this.smoothTargetY = this.y;
  }

  updateAI() {
    this.changeTargetTimer++;
    
    // Каждые 90-150 тиков меняем стратегию (больше задержка - меньше дергается)
    if (this.changeTargetTimer > 90 + Math.random() * 60) {
      this.changeTargetTimer = 0;
      this.huntMode = Math.random() < 0.4; // 40% шанс войти в режим охоты
      this.huntTarget = null;
    }

    if (this.huntMode) {
      // Режим охоты - ищем жертву или убегаем
      this.huntTarget = this.findTarget();
      
      if (this.huntTarget) {
        if (this.canEat(this.huntTarget)) {
          // Преследуем жертву - плавно
          this.smoothTargetX += (this.huntTarget.x - this.smoothTargetX) * 0.1;
          this.smoothTargetY += (this.huntTarget.y - this.smoothTargetY) * 0.1;
        } else if (this.huntTarget.canEat(this)) {
          // Убегаем от хищника - плавно
          this.smoothTargetX += (this.x - (this.huntTarget.x - this.x) - this.smoothTargetX) * 0.1;
          this.smoothTargetY += (this.y - (this.huntTarget.y - this.y) - this.smoothTargetY) * 0.1;
        }
      }
    }
    
    if (!this.huntTarget) {
      // Ищем ближайшую еду
      const nearestFood = this.findNearestFood();
      if (nearestFood) {
        // Плавное движение к еде
        this.smoothTargetX += (nearestFood.x - this.smoothTargetX) * 0.1;
        this.smoothTargetY += (nearestFood.y - this.smoothTargetY) * 0.1;
      } else {
        // Случайное движение - реже меняем цель
        if (this.changeTargetTimer > 50) {
          const newX = Math.random() * GAME_CONFIG.WORLD_WIDTH;
          const newY = Math.random() * GAME_CONFIG.WORLD_HEIGHT;
          this.smoothTargetX += (newX - this.smoothTargetX) * 0.05;
          this.smoothTargetY += (newY - this.smoothTargetY) * 0.05;
        }
      }
    }

    // Устанавливаем сглаженную цель
    this.targetX = this.smoothTargetX;
    this.targetY = this.smoothTargetY;

    this.update();
  }

  findTarget() {
    let target = null;
    let minDistance = Infinity;
    
    // Проверяем всех игроков
    players.forEach(player => {
      if (player.id !== this.id) {
        const dist = this.getDistance(player);
        if (dist < 300 && dist < minDistance) {
          minDistance = dist;
          target = player;
        }
      }
    });
    
    // Проверяем других ботов
    bots.forEach(bot => {
      if (bot.id !== this.id) {
        const dist = this.getDistance(bot);
        if (dist < 300 && dist < minDistance) {
          minDistance = dist;
          target = bot;
        }
      }
    });
    
    return target;
  }

  findNearestFood() {
    let nearest = null;
    let minDistance = Infinity;
    
    foods.forEach(food => {
      const dist = this.getDistance(food);
      if (dist < 200 && dist < minDistance) {
        minDistance = dist;
        nearest = food;
      }
    });
    
    return nearest;
  }

  getDistance(other) {
    const dx = this.x - other.x;
    const dy = this.y - other.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  canEat(other) {
    // Можно съесть если очков больше хотя бы на 1
    return this.score > other.score;
  }
}

// Создание еды
function createFood() {
  foodIdCounter++;
  return {
    id: foodIdCounter,
    x: Math.random() * GAME_CONFIG.WORLD_WIDTH,
    y: Math.random() * GAME_CONFIG.WORLD_HEIGHT,
    color: `hsl(${Math.random() * 360}, 70%, 50%)`,
    radius: 5
  };
}

// Инициализация еды
function initFoods() {
  foods = [];
  for (let i = 0; i < GAME_CONFIG.INITIAL_FOOD_COUNT; i++) {
    foods.push(createFood());
  }
}

// Инициализация ботов
function initBots() {
  for (let i = 0; i < GAME_CONFIG.BOT_COUNT; i++) {
    const bot = new Bot();
    bots.set(bot.id, bot);
  }
}

// Проверка коллизий
function checkCollisions() {
  // Игроки едят еду
  players.forEach(player => {
    foods = foods.filter(food => {
      const dx = player.x - food.x;
      const dy = player.y - food.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < player.radius) {
        player.eat(1);
        return false;
      }
      return true;
    });
  });

  // Боты едят еду
  bots.forEach(bot => {
    foods = foods.filter(food => {
      const dx = bot.x - food.x;
      const dy = bot.y - food.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < bot.radius) {
        bot.eat(1);
        return false;
      }
      return true;
    });
  });

  // Боты едят ботов
  const botIds = Array.from(bots.keys());
  for (let i = 0; i < botIds.length; i++) {
    for (let j = i + 1; j < botIds.length; j++) {
      const bot1 = bots.get(botIds[i]);
      const bot2 = bots.get(botIds[j]);

      // Проверяем что боты существуют (могли быть удалены в предыдущих итерациях)
      if (!bot1 || !bot2) continue;

      const dx = bot1.x - bot2.x;
      const dy = bot1.y - bot2.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (bot1.score > bot2.score && distance < bot1.radius) {
        bot1.eat(bot2.score / 2 + 10);
        bots.delete(botIds[j]);
      } else if (bot2.score > bot1.score && distance < bot2.radius) {
        bot2.eat(bot1.score / 2 + 10);
        bots.delete(botIds[i]);
      }
    }
  }

  // Игроки едят ботов
  players.forEach(player => {
    bots.forEach((bot, botId) => {
      const dx = player.x - bot.x;
      const dy = player.y - bot.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Можно съесть если: достаточно близко И очков больше
      if (distance < player.radius && player.score > bot.score) {
        player.eat(bot.score / 2 + 10);
        bots.delete(botId);
      }
    });
  });
  
  // Боты едят игроков
  bots.forEach(bot => {
    players.forEach((player, playerId) => {
      const dx = bot.x - player.x;
      const dy = bot.y - player.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Можно съесть если: достаточно близко И очков больше
      if (distance < bot.radius && bot.score > player.score) {
        bot.eat(player.score / 2 + 10);
        // Игрок погибает - отправляем уведомление
        const socket = io.sockets.sockets.get(playerId);
        if (socket) {
          socket.emit('death', {
            killer: bot.name,
            killerIsBot: true,
            killerScore: Math.floor(bot.score)
          });
        }
        // Респаун с нулями
        player.x = Math.random() * GAME_CONFIG.WORLD_WIDTH;
        player.y = Math.random() * GAME_CONFIG.WORLD_HEIGHT;
        player.radius = 20;
        player.score = 0;
      }
    });
  });
  
  // Игроки едят игроков
  const playerIds = Array.from(players.keys());
  for (let i = 0; i < playerIds.length; i++) {
    for (let j = i + 1; j < playerIds.length; j++) {
      const player1 = players.get(playerIds[i]);
      const player2 = players.get(playerIds[j]);

      // Проверяем что игроки существуют
      if (!player1 || !player2) continue;

      const dx = player1.x - player2.x;
      const dy = player1.y - player2.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (player1.score > player2.score && distance < player1.radius) {
        player1.eat(player2.score / 2 + 10);
        // Игрок2 погибает
        const socket2 = io.sockets.sockets.get(playerIds[j]);
        if (socket2) {
          socket2.emit('death', {
            killer: player1.name,
            killerIsBot: player1.isBot,
            killerScore: Math.floor(player1.score)
          });
        }
        player2.x = Math.random() * GAME_CONFIG.WORLD_WIDTH;
        player2.y = Math.random() * GAME_CONFIG.WORLD_HEIGHT;
        player2.radius = 20;
        player2.score = 0;
      } else if (player2.score > player1.score && distance < player2.radius) {
        player2.eat(player1.score / 2 + 10);
        // Игрок1 погибает
        const socket1 = io.sockets.sockets.get(playerIds[i]);
        if (socket1) {
          socket1.emit('death', {
            killer: player2.name,
            killerIsBot: player2.isBot,
            killerScore: Math.floor(player2.score)
          });
        }
        player1.x = Math.random() * GAME_CONFIG.WORLD_WIDTH;
        player1.y = Math.random() * GAME_CONFIG.WORLD_HEIGHT;
        player1.radius = 20;
        player1.score = 0;
      }
    }
  }
}

// Получение таблицы лидеров
function getLeaderboard() {
  const allEntities = [];
  
  players.forEach(player => {
    allEntities.push({
      name: player.name,
      score: player.score,
      isBot: player.isBot
    });
  });
  
  bots.forEach(bot => {
    allEntities.push({
      name: bot.name,
      score: bot.score,
      isBot: true
    });
  });
  
  // Сортировка по очкам
  allEntities.sort((a, b) => b.score - a.score);
  
  // Топ-10
  return allEntities.slice(0, 10);
}

// Socket.io обработчики
io.on('connection', (socket) => {
  // Получаем IP адрес
  const ip = socket.handshake.address || 'unknown';
  console.log('Игрок подключился:', socket.id, 'IP:', ip);

  // Обработка входа игрока
  socket.on('join', (data) => {
    const { name, color } = data;
    const player = new Player(socket.id, name, color);
    players.set(socket.id, player);
    
    // Отправляем начальное состояние
    socket.emit('init', {
      id: socket.id,
      world: {
        width: GAME_CONFIG.WORLD_WIDTH,
        height: GAME_CONFIG.WORLD_HEIGHT
      }
    });
    
    console.log(`Игрок ${name} вошел в игру (IP: ${ip})`);
  });
  
  // Обработка движения
  socket.on('move', (data) => {
    const player = players.get(socket.id);
    if (player) {
      player.targetX = data.x;
      player.targetY = data.y;
    }
  });
  
  // Отключение
  socket.on('disconnect', () => {
    console.log('Игрок отключился:', socket.id);
    players.delete(socket.id);
  });
});

// Игровой цикл
function gameLoop() {
  // Обновление игроков
  players.forEach(player => player.update());
  
  // Обновление ботов
  bots.forEach(bot => bot.updateAI());
  
  // Поддержание количества ботов - респаун с нулями
  if (bots.size < GAME_CONFIG.MIN_BOT_COUNT) {
    const bot = new Bot();
    bot.radius = 20;
    bot.score = 0;
    bots.set(bot.id, bot);
  } else if (bots.size > GAME_CONFIG.MAX_BOT_COUNT) {
    const botKeys = Array.from(bots.keys());
    bots.delete(botKeys[0]);
  }
  
  // Проверка коллизий
  checkCollisions();
  
  // Спавн новой еды
  if (foods.length < GAME_CONFIG.INITIAL_FOOD_COUNT && Math.random() < 0.1) {
    foods.push(createFood());
  }
  
  // Получаем полный рейтинг для позиций игроков
  const allEntities = [];
  players.forEach(player => {
    allEntities.push({
      id: player.id,
      name: player.name,
      score: player.score,
      isBot: player.isBot
    });
  });
  bots.forEach(bot => {
    allEntities.push({
      id: bot.id,
      name: bot.name,
      score: bot.score,
      isBot: true
    });
  });
  allEntities.sort((a, b) => b.score - a.score);

  // Создаем карту позиций
  const rankMap = new Map();
  allEntities.forEach((entity, index) => {
    rankMap.set(entity.id, index + 1);
  });

  // Подготовка данных для отправки клиентам
  const gameState = {
    players: Array.from(players.values()).map(p => ({
      id: p.id,
      name: p.name,
      color: p.color,
      x: p.x,
      y: p.y,
      radius: p.radius,
      score: p.score,
      isBot: p.isBot
    })),
    bots: Array.from(bots.values()).map(b => ({
      id: b.id,
      name: b.name,
      color: b.color,
      x: b.x,
      y: b.y,
      radius: b.radius,
      score: b.score,
      isBot: true
    })),
    foods: foods,
    leaderboard: allEntities.slice(0, 10),
    stats: {
      playerCount: players.size,
      botCount: bots.size
    },
    playerRanks: Object.fromEntries(rankMap)
  };
  
  // Отправка состояния всем клиентам
  io.emit('gameState', gameState);
}

// Запуск
const PORT = process.env.PORT || 3000;

initFoods();
initBots();

server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});

// Игровой цикл - 20 FPS для улучшения производительности
setInterval(gameLoop, 1000 / 20);
