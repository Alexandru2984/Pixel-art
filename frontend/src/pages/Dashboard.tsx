import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const API_URL = window.location.hostname === 'localhost' ? 'http://localhost:3000/api' : '/api';

interface Room {
  id: number;
  name: string;
  width: number;
  height: number;
  owner: string;
  created_at: string;
  state_json: string | null;
}

function Thumbnail({ state_json, width, height }: { state_json: string | null, width: number, height: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!state_json) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      return;
    }

    try {
      const state = JSON.parse(state_json);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          ctx.fillStyle = state[y]?.[x] || '#ffffff';
          ctx.fillRect(x, y, 1, 1);
        }
      }
    } catch (e) {
      console.error("Invalid state JSON", e);
    }
  }, [state_json, width, height]);

  return (
    <canvas 
      ref={canvasRef} 
      width={width} 
      height={height} 
      style={{ 
        width: '64px', 
        height: '64px', 
        imageRendering: 'pixelated',
        border: '1px solid #333',
        borderRadius: '4px',
        backgroundColor: '#fff',
        flexShrink: 0
      }} 
    />
  );
}

export default function Dashboard({ token, onLogout }: { token: string, onLogout: () => void }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomSize, setNewRoomSize] = useState(64);
  const navigate = useNavigate();

  const fetchRooms = async () => {
    try {
      const res = await fetch(`${API_URL}/rooms`);
      if (res.ok) {
        const data = await res.json();
        setRooms(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchRooms();
  }, []);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName) return;

    try {
      const res = await fetch(`${API_URL}/rooms`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: newRoomName, width: newRoomSize, height: newRoomSize })
      });
      
      if (res.ok) {
        const room = await res.json();
        navigate(`/room/${room.id}`);
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="app-container">
      <header className="header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1>Pixel Art Dashboard</h1>
        <button onClick={onLogout} style={{ background: 'transparent', border: '1px solid #e94560', color: '#e94560', padding: '0.5rem 1rem', cursor: 'pointer' }}>
          Logout
        </button>
      </header>

      <main className="main-content" style={{ flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ background: '#16213e', padding: '2rem', borderRadius: '8px', border: '2px solid #0f3460', width: '100%', maxWidth: '600px', marginBottom: '2rem' }}>
          <h2>Create New Room</h2>
          <form onSubmit={handleCreateRoom} style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginTop: '1rem' }}>
            <input 
              type="text" 
              placeholder="Room Name" 
              value={newRoomName} 
              onChange={(e) => setNewRoomName(e.target.value)}
              required
              style={{ flex: 1, padding: '0.5rem' }}
            />
            <select value={newRoomSize} onChange={(e) => setNewRoomSize(Number(e.target.value))} style={{ padding: '0.5rem' }}>
              <option value={32}>32 x 32</option>
              <option value={64}>64 x 64</option>
              <option value={128}>128 x 128</option>
            </select>
            <button type="submit" className="clear-btn" style={{ margin: 0 }}>Create</button>
          </form>
        </div>

        <div style={{ width: '100%', maxWidth: '600px' }}>
          <h2>Available Rooms</h2>
          {rooms.length === 0 && <p>No rooms available. Create one!</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {rooms.map(room => (
              <div key={room.id} style={{ background: '#1a1a2e', padding: '1rem', border: '1px solid #0f3460', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                <Thumbnail state_json={room.state_json} width={room.width} height={room.height} />
                <div style={{ flex: 1 }}>
                  <h3 style={{ margin: '0 0 0.5rem 0' }}>{room.name}</h3>
                  <small style={{ color: '#888' }}>Size: {room.width}x{room.height} | Owner: {room.owner || 'Unknown'}</small>
                </div>
                <button onClick={() => navigate(`/room/${room.id}`)} className="clear-btn" style={{ margin: 0, padding: '0.5rem 1rem' }}>
                  Join
                </button>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
