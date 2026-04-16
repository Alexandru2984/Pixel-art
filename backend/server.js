const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const { dbGet, dbAll, dbRun } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_pixel_art_key_123';
const PORT = process.env.PORT || 3000;

// Serve frontend static files
const frontendDistPath = path.join(__dirname, '../frontend/dist');
app.use(express.static(frontendDistPath));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// In-memory active canvas states: roomId -> 2D Array
const activeRooms = new Map();

const generateEmptyCanvas = (width, height) => {
    return Array(height).fill(null).map(() => Array(width).fill('#ffffff'));
};

const getRoomState = async (roomId) => {
    if (activeRooms.has(roomId)) {
        return activeRooms.get(roomId);
    }
    // Load from DB
    const room = await dbGet('SELECT * FROM rooms WHERE id = ?', [roomId]);
    if (!room) return null;

    let state;
    if (room.state_json) {
        state = JSON.parse(room.state_json);
    } else {
        state = generateEmptyCanvas(room.width, room.height);
    }
    activeRooms.set(roomId, state);
    return state;
};

// Save active rooms to DB periodically
setInterval(async () => {
    for (const [roomId, state] of activeRooms.entries()) {
        try {
            await dbRun('UPDATE rooms SET state_json = ? WHERE id = ?', [JSON.stringify(state), roomId]);
        } catch (err) {
            console.error(`Failed to save room ${roomId}`, err);
        }
    }
}, 30000); // 30 seconds

// --- REST API ENDPOINTS ---

const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Missing token' });

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ error: 'Invalid token' });
        req.user = user;
        next();
    });
};

app.post('/api/register', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    try {
        const existing = await dbGet('SELECT * FROM users WHERE username = ?', [username]);
        if (existing) return res.status(400).json({ error: 'Username already exists' });

        const hash = await bcrypt.hash(password, 10);
        const result = await dbRun('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, hash]);
        
        const token = jwt.sign({ id: result.lastID, username }, JWT_SECRET);
        res.json({ token, user: { id: result.lastID, username } });
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    try {
        const user = await dbGet('SELECT * FROM users WHERE username = ?', [username]);
        if (!user) return res.status(400).json({ error: 'User not found' });

        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) return res.status(400).json({ error: 'Invalid password' });

        const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET);
        res.json({ token, user: { id: user.id, username: user.username } });
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

app.get('/api/rooms', async (req, res) => {
    try {
        const rooms = await dbAll(`
            SELECT r.id, r.name, r.width, r.height, r.created_at, r.state_json, u.username as owner
            FROM rooms r 
            LEFT JOIN users u ON r.owner_id = u.id
            ORDER BY r.created_at DESC
        `, []);
        res.json(rooms);
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

app.post('/api/rooms', authenticateToken, async (req, res) => {
    const { name, width, height } = req.body;
    if (!name || !width || !height) return res.status(400).json({ error: 'Missing fields' });
    
    // Constraints
    const w = Math.min(Math.max(Number(width), 16), 128);
    const h = Math.min(Math.max(Number(height), 16), 128);

    try {
        const result = await dbRun('INSERT INTO rooms (name, owner_id, width, height) VALUES (?, ?, ?, ?)', [name, req.user.id, w, h]);
        res.json({ id: result.lastID, name, width: w, height: h });
    } catch (err) {
        res.status(500).json({ error: 'Database error' });
    }
});

// --- WEBSOCKETS ---

io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    socket.on('join_room', async (roomId) => {
        const room = await dbGet('SELECT * FROM rooms WHERE id = ?', [roomId]);
        if (!room) {
            socket.emit('error', 'Room not found');
            return;
        }

        // Leave previous rooms
        socket.rooms.forEach(r => {
            if (r !== socket.id) socket.leave(r);
        });

        socket.join(roomId);
        socket.data.roomId = roomId;

        const state = await getRoomState(roomId);
        socket.emit('init_canvas', { width: room.width, height: room.height, state });
    });

    socket.on('draw_pixel', async ({ x, y, color }) => {
        const roomId = socket.data.roomId;
        if (!roomId) return;

        const state = await getRoomState(roomId);
        if (!state) return;

        const h = state.length;
        const w = state[0].length;

        if (typeof x === 'number' && typeof y === 'number' && typeof color === 'string') {
            if (x >= 0 && x < w && y >= 0 && y < h) {
                state[y][x] = color;
                socket.to(roomId).emit('pixel_update', { x, y, color });
            }
        }
    });

    socket.on('draw_pixels', async (pixels) => {
        const roomId = socket.data.roomId;
        if (!roomId || !Array.isArray(pixels)) return;

        const state = await getRoomState(roomId);
        if (!state) return;

        const h = state.length;
        const w = state[0].length;

        const validPixels = [];
        for (const p of pixels) {
            if (typeof p.x === 'number' && typeof p.y === 'number' && typeof p.color === 'string') {
                if (p.x >= 0 && p.x < w && p.y >= 0 && p.y < h) {
                    state[p.y][p.x] = p.color;
                    validPixels.push(p);
                }
            }
        }
        
        if (validPixels.length > 0) {
            socket.to(roomId).emit('pixels_update', validPixels);
        }
    });

    socket.on('cursor_move', ({ x, y, username }) => {
        const roomId = socket.data.roomId;
        if (roomId) {
            socket.to(roomId).emit('cursor_moved', { id: socket.id, x, y, username });
        }
    });

    socket.on('chat_message', ({ username, text }) => {
        const roomId = socket.data.roomId;
        if (roomId && text && typeof text === 'string') {
            // Trim text for safety
            const safeText = text.trim().substring(0, 200);
            if (safeText.length > 0) {
                io.to(roomId).emit('chat_message', {
                    id: Date.now().toString() + Math.random().toString(),
                    username: username || 'Guest',
                    text: safeText,
                    timestamp: new Date().toISOString()
                });
            }
        }
    });

    socket.on('clear_canvas', async () => {
        const roomId = socket.data.roomId;
        if (!roomId) return;

        const room = await dbGet('SELECT * FROM rooms WHERE id = ?', [roomId]);
        if (!room) return;

        const newState = generateEmptyCanvas(room.width, room.height);
        activeRooms.set(roomId, newState);
        io.to(roomId).emit('init_canvas', { width: room.width, height: room.height, state: newState });
    });

    socket.on('disconnect', () => {
        console.log(`User disconnected: ${socket.id}`);
    });
});

// Catch-all for React Router
app.use((req, res) => {
    if (req.path.startsWith('/api')) {
        res.status(404).json({ error: 'API route not found' });
        return;
    }
    const indexFile = path.join(frontendDistPath, 'index.html');
    if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
    } else {
        res.send("Backend is running. Frontend build not found.");
    }
});

server.listen(PORT, () => {
  console.log(`Backend server running on port ${PORT}`);
});