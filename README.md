# Pixel Art Multiplayer (V3)

A real-time collaborative pixel art platform with live cursors, chat, rooms, and advanced drawing tools (flood fill, eyedropper, zoom/pan).

## Features
- **Rooms:** Create custom-sized canvases (32x32, 64x64, 128x128).
- **Accounts:** Secure user authentication (JWT + bcrypt + SQLite).
- **Social:** Live cursors with nametags and in-room chat.
- **Advanced Tools:** Color Picker, Eyedropper, Flood Fill (Bucket), Grid, Zoom & Pan.
- **Undo / Redo:** Local and synced undo/redo stack.
- **Gallery:** Visual thumbnails for rooms in the dashboard.
- **Export:** Export your art to PNG.

## Tech Stack
- **Frontend:** React, TypeScript, Vite, React Router, Socket.io-client.
- **Backend:** Node.js, Express, Socket.io, SQLite3.
- **Hosting:** Nginx Reverse Proxy, PM2 (Process Manager).

## How to run locally

### Backend
\`\`\`bash
cd backend
npm install
npm start (or node server.js)
\`\`\`

### Frontend
\`\`\`bash
cd frontend
npm install
npm run dev
\`\`\`
