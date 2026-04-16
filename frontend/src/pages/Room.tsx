import { useEffect, useRef, useState, useCallback } from 'react';
import type { MouseEvent, WheelEvent } from 'react';
import { io, Socket } from 'socket.io-client';
import { useParams, useNavigate } from 'react-router-dom';
import { Download, Eraser, MoveLeft, ZoomIn, ZoomOut, PaintBucket, Pipette, Grid, MessageSquare, Undo, Redo, Send } from 'lucide-react';
import throttle from 'lodash.throttle';

const COLORS = [
  '#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', 
  '#ffff00', '#00ffff', '#ff00ff', '#ff8800', '#8800ff'
];

interface ChatMessage {
  id: string;
  username: string;
  text: string;
  timestamp: string;
}

interface CursorData {
  id: string;
  x: number;
  y: number;
  username: string;
}

// For Undo/Redo stack
interface Action {
  type: 'pixel' | 'fill' | 'clear';
  pixels: { x: number, y: number, color: string }[];
}

export default function Room({ token, onLogout }: { token: string | null, onLogout: () => void }) {
  const { id: roomId } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const [socket, setSocket] = useState<Socket | null>(null);
  const [currentColor, setCurrentColor] = useState<string>(COLORS[0]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [tool, setTool] = useState<'draw' | 'erase' | 'fill' | 'pipette'>('draw');
  const [showGrid, setShowGrid] = useState(false);
  const [showChat, setShowChat] = useState(false);
  
  // Dimensions
  const [canvasWidth, setCanvasWidth] = useState(64);
  const [canvasHeight, setCanvasHeight] = useState(64);
  
  // Zoom & Pan state
  const [scale, setScale] = useState(5);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [lastPanPointer, setLastPanPointer] = useState({ x: 0, y: 0 });

  // Social
  const [cursors, setCursors] = useState<{ [id: string]: CursorData }>({});
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  
  // State
  const canvasStateRef = useRef<string[][]>([]);
  const [username, setUsername] = useState<string>('Guest');

  // Undo/Redo
  const [undoStack, setUndoStack] = useState<Action[]>([]);
  const [redoStack, setRedoStack] = useState<Action[]>([]);
  // We keep track of the current stroke to push as one action
  const currentActionRef = useRef<Action | null>(null);

  useEffect(() => {
    // Decode JWT to get username
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        if (payload && payload.username) {
          setUsername(payload.username);
        }
      } catch(e) {}
    }
  }, [token]);

  useEffect(() => {
    if (!roomId) return;

    const newSocket = io(window.location.hostname === 'localhost' ? 'http://localhost:3000' : '/');
    setSocket(newSocket);

    newSocket.on('connect', () => {
      newSocket.emit('join_room', roomId);
    });

    newSocket.on('init_canvas', ({ width, height, state }: { width: number, height: number, state: string[][] }) => {
      setCanvasWidth(width);
      setCanvasHeight(height);
      canvasStateRef.current = state;
      setTimeout(() => drawFullCanvas(state, width, height), 0);
      setUndoStack([]);
      setRedoStack([]);
    });

    newSocket.on('pixel_update', ({ x, y, color }) => {
      if (canvasStateRef.current[y]) canvasStateRef.current[y][x] = color;
      drawPixel(x, y, color);
    });

    newSocket.on('pixels_update', (pixels: {x:number,y:number,color:string}[]) => {
      pixels.forEach(p => {
        if (canvasStateRef.current[p.y]) canvasStateRef.current[p.y][p.x] = p.color;
        drawPixel(p.x, p.y, p.color);
      });
    });

    newSocket.on('cursor_moved', (data: CursorData) => {
      setCursors(prev => ({ ...prev, [data.id]: data }));
      // Cleanup cursor after 5 seconds of inactivity
      setTimeout(() => {
        setCursors(prev => {
          const next = { ...prev };
          if (next[data.id] && next[data.id].x === data.x && next[data.id].y === data.y) {
            delete next[data.id];
          }
          return next;
        });
      }, 5000);
    });

    newSocket.on('chat_message', (msg: ChatMessage) => {
      setChatMessages(prev => [...prev, msg]);
      if (!showChat) {
         // Optionally could show a notification here
      }
    });

    newSocket.on('error', (msg) => {
      console.error(msg);
      navigate('/');
    });

    return () => {
      newSocket.disconnect();
    };
  }, [roomId, navigate]);

  const drawFullCanvas = (state: string[][], w: number, h: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        ctx.fillStyle = state[y][x] || '#ffffff';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  };

  const drawPixel = (x: number, y: number, color: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  };

  const floodFill = (startX: number, startY: number, targetColor: string) => {
    if (!socket) return;
    const state = canvasStateRef.current;
    const startColor = state[startY]?.[startX];
    if (startColor === targetColor || startColor === undefined) return;

    const w = canvasWidth;
    const h = canvasHeight;
    
    const pixelsToUpdate: {x:number, y:number, color: string, oldColor: string}[] = [];
    const queue = [{ x: startX, y: startY }];
    const visited = new Set<string>();
    visited.add(`${startX},${startY}`);

    while (queue.length > 0) {
      const { x, y } = queue.shift()!;
      
      pixelsToUpdate.push({ x, y, color: targetColor, oldColor: startColor });
      state[y][x] = targetColor;
      drawPixel(x, y, targetColor);

      // Neighbors
      const neighbors = [ {x: x+1, y}, {x: x-1, y}, {x, y: y+1}, {x, y: y-1} ];
      for (const n of neighbors) {
        if (n.x >= 0 && n.x < w && n.y >= 0 && n.y < h) {
          if (state[n.y][n.x] === startColor && !visited.has(`${n.x},${n.y}`)) {
            visited.add(`${n.x},${n.y}`);
            queue.push(n);
          }
        }
      }
    }

    // Emit bulk
    if (pixelsToUpdate.length > 0) {
      socket.emit('draw_pixels', pixelsToUpdate.map(p => ({ x: p.x, y: p.y, color: p.color })));
      
      // Save for Undo
      const action: Action = {
        type: 'fill',
        pixels: pixelsToUpdate.map(p => ({ x: p.x, y: p.y, color: p.oldColor })) // store OLD color to undo
      };
      setUndoStack(prev => [...prev, action]);
      setRedoStack([]);
    }
  };

  const emitCursorMove = useCallback(
    throttle((x: number, y: number) => {
      socket?.emit('cursor_move', { x, y, username });
    }, 50),
    [socket, username]
  );

  const handlePointerDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button === 1 || e.shiftKey) { // Pan
      setIsPanning(true);
      setLastPanPointer({ x: e.clientX, y: e.clientY });
    } else if (e.button === 0) {
      const { x, y } = getLogicalPos(e);
      if (x < 0 || x >= canvasWidth || y < 0 || y >= canvasHeight) return;

      if (tool === 'pipette') {
        const color = canvasStateRef.current[y]?.[x];
        if (color) setCurrentColor(color);
        setTool('draw');
      } else if (tool === 'fill') {
        floodFill(x, y, currentColor);
      } else {
        setIsDrawing(true);
        currentActionRef.current = { type: 'pixel', pixels: [] };
        handleDraw(e);
      }
    }
  };

  const handlePointerMove = (e: MouseEvent<HTMLDivElement>) => {
    const { x, y } = getLogicalPos(e);
    if (x >= 0 && x < canvasWidth && y >= 0 && y < canvasHeight) {
      emitCursorMove(x, y);
    }

    if (isPanning) {
      const dx = e.clientX - lastPanPointer.x;
      const dy = e.clientY - lastPanPointer.y;
      setPan(prev => ({ x: prev.x + dx, y: prev.y + dy }));
      setLastPanPointer({ x: e.clientX, y: e.clientY });
    } else if (isDrawing) {
      handleDraw(e);
    }
  };

  const handlePointerUp = () => {
    if (isDrawing && currentActionRef.current && currentActionRef.current.pixels.length > 0) {
      setUndoStack(prev => [...prev, currentActionRef.current!]);
      setRedoStack([]);
      currentActionRef.current = null;
    }
    setIsDrawing(false);
    setIsPanning(false);
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const zoomSens = 0.1;
    const delta = e.deltaY > 0 ? -zoomSens : zoomSens;
    setScale(prev => Math.min(Math.max(1, prev + delta * prev), 50));
  };

  const getLogicalPos = (e: MouseEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: -1, y: -1 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / scale);
    const y = Math.floor((e.clientY - rect.top) / scale);
    return { x, y };
  };

  const handleDraw = (e: MouseEvent<HTMLDivElement>) => {
    const { x, y } = getLogicalPos(e);
    if (!socket) return;

    if (x >= 0 && x < canvasWidth && y >= 0 && y < canvasHeight) {
      const targetColor = tool === 'erase' ? '#ffffff' : currentColor;
      const oldColor = canvasStateRef.current[y]?.[x];
      
      if (oldColor !== targetColor) {
        if (canvasStateRef.current[y]) canvasStateRef.current[y][x] = targetColor;
        drawPixel(x, y, targetColor);
        socket.emit('draw_pixel', { x, y, color: targetColor });

        if (currentActionRef.current) {
          // Avoid pushing same pixel multiple times in same stroke
          const alreadyModified = currentActionRef.current.pixels.find(p => p.x === x && p.y === y);
          if (!alreadyModified) {
             currentActionRef.current.pixels.push({ x, y, color: oldColor || '#ffffff' });
          }
        }
      }
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || !socket) return;
    const action = undoStack[undoStack.length - 1];
    setUndoStack(prev => prev.slice(0, -1));

    // To be able to Redo, we need to save the current states before applying undo
    const redoAction: Action = { type: action.type, pixels: [] };
    const updatesToEmit: {x:number,y:number,color:string}[] = [];

    action.pixels.forEach(p => {
      const currentState = canvasStateRef.current[p.y]?.[p.x] || '#ffffff';
      redoAction.pixels.push({ x: p.x, y: p.y, color: currentState });
      
      // Apply old color
      canvasStateRef.current[p.y][p.x] = p.color;
      drawPixel(p.x, p.y, p.color);
      updatesToEmit.push({ x: p.x, y: p.y, color: p.color });
    });

    setRedoStack(prev => [...prev, redoAction]);
    if (updatesToEmit.length > 0) socket.emit('draw_pixels', updatesToEmit);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !socket) return;
    const action = redoStack[redoStack.length - 1];
    setRedoStack(prev => prev.slice(0, -1));

    const undoAction: Action = { type: action.type, pixels: [] };
    const updatesToEmit: {x:number,y:number,color:string}[] = [];

    action.pixels.forEach(p => {
      const currentState = canvasStateRef.current[p.y]?.[p.x] || '#ffffff';
      undoAction.pixels.push({ x: p.x, y: p.y, color: currentState });
      
      // Apply new color
      canvasStateRef.current[p.y][p.x] = p.color;
      drawPixel(p.x, p.y, p.color);
      updatesToEmit.push({ x: p.x, y: p.y, color: p.color });
    });

    setUndoStack(prev => [...prev, undoAction]);
    if (updatesToEmit.length > 0) socket.emit('draw_pixels', updatesToEmit);
  };

  const sendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatInput.trim() && socket) {
      socket.emit('chat_message', { username, text: chatInput });
      setChatInput('');
    }
  };

  const exportImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.download = `pixel-art-room-${roomId}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };

  return (
    <div className="app-container" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <header className="header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: '60px', padding: '0 1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button onClick={() => navigate('/')} className="clear-btn" style={{ margin: 0, padding: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <MoveLeft size={16} /> Back
          </button>
          <h1 style={{ fontSize: '1.2rem', margin: 0 }}>Room #{roomId}</h1>
        </div>
        <div style={{ display: 'flex', gap: '1rem' }}>
          <button onClick={() => setShowChat(!showChat)} className={`clear-btn ${showChat ? 'active' : ''}`} style={{ margin: 0, padding: '0.5rem', backgroundColor: showChat ? '#e94560' : '#1a1a2e' }}>
            <MessageSquare size={16} />
          </button>
          {token && (
            <button onClick={() => { onLogout(); navigate('/auth'); }} style={{ background: 'transparent', border: '1px solid #e94560', color: '#e94560', padding: '0.5rem 1rem', cursor: 'pointer' }}>
              Logout
            </button>
          )}
        </div>
      </header>
      
      <main style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        
        {/* Toolbar */}
        <div className="toolbar" style={{ width: '80px', margin: 0, borderRadius: 0, borderTop: 'none', borderBottom: 'none', borderLeft: 'none', overflowY: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <button className={`clear-btn ${tool === 'draw' ? 'active' : ''}`} style={{ margin: 0, padding: '0.75rem', backgroundColor: tool === 'draw' ? '#e94560' : '#1a1a2e' }} onClick={() => setTool('draw')} title="Pencil">
              <div style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: currentColor, border: '1px solid #fff', margin: '0 auto' }}></div>
            </button>
            <button className={`clear-btn ${tool === 'fill' ? 'active' : ''}`} style={{ margin: 0, padding: '0.75rem', backgroundColor: tool === 'fill' ? '#e94560' : '#1a1a2e' }} onClick={() => setTool('fill')} title="Fill Bucket">
              <PaintBucket size={18} />
            </button>
            <button className={`clear-btn ${tool === 'pipette' ? 'active' : ''}`} style={{ margin: 0, padding: '0.75rem', backgroundColor: tool === 'pipette' ? '#e94560' : '#1a1a2e' }} onClick={() => setTool('pipette')} title="Eyedropper">
              <Pipette size={18} />
            </button>
            <button className={`clear-btn ${tool === 'erase' ? 'active' : ''}`} style={{ margin: 0, padding: '0.75rem', backgroundColor: tool === 'erase' ? '#e94560' : '#1a1a2e' }} onClick={() => setTool('erase')} title="Eraser">
              <Eraser size={18} />
            </button>
          </div>

          <div style={{ margin: '1rem 0', borderTop: '1px solid #333', paddingTop: '1rem' }}>
            <input 
              type="color" 
              value={currentColor} 
              onChange={(e) => { setCurrentColor(e.target.value); setTool('draw'); }} 
              style={{ width: '100%', height: '30px', padding: '0', border: 'none', cursor: 'pointer', background: 'transparent', marginBottom: '0.5rem' }}
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px' }}>
              {COLORS.map((c) => (
                <button key={c} style={{ width: '24px', height: '24px', backgroundColor: c, border: currentColor === c && tool === 'draw' ? '2px solid #e94560' : '1px solid #333', cursor: 'pointer' }} onClick={() => { setCurrentColor(c); setTool('draw'); }} />
              ))}
            </div>
          </div>

          <div style={{ margin: '1rem 0', borderTop: '1px solid #333', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <button className="clear-btn" onClick={handleUndo} disabled={undoStack.length === 0} style={{ margin: 0, padding: '0.5rem', opacity: undoStack.length === 0 ? 0.5 : 1 }} title="Undo">
              <Undo size={16} />
            </button>
            <button className="clear-btn" onClick={handleRedo} disabled={redoStack.length === 0} style={{ margin: 0, padding: '0.5rem', opacity: redoStack.length === 0 ? 0.5 : 1 }} title="Redo">
              <Redo size={16} />
            </button>
          </div>

          <div style={{ margin: '1rem 0', borderTop: '1px solid #333', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <button className={`clear-btn ${showGrid ? 'active' : ''}`} onClick={() => setShowGrid(!showGrid)} style={{ margin: 0, padding: '0.5rem', backgroundColor: showGrid ? '#e94560' : '#1a1a2e' }} title="Toggle Grid">
              <Grid size={16} />
            </button>
            <button className="clear-btn" onClick={exportImage} style={{ margin: 0, padding: '0.5rem' }} title="Export PNG">
              <Download size={16} />
            </button>
          </div>
        </div>

        {/* Canvas Workspace */}
        <div 
          ref={containerRef}
          style={{ 
            flex: 1, 
            backgroundColor: '#111',
            overflow: 'hidden',
            position: 'relative',
            cursor: isPanning ? 'grabbing' : (tool === 'erase' ? 'cell' : tool === 'pipette' ? 'crosshair' : 'crosshair')
          }}
          onMouseDown={handlePointerDown}
          onMouseMove={handlePointerMove}
          onMouseUp={handlePointerUp}
          onMouseLeave={handlePointerUp}
          onWheel={handleWheel}
        >
          <div style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))`
          }}>
            <div style={{ position: 'relative' }}>
              <canvas
                ref={canvasRef}
                width={canvasWidth}
                height={canvasHeight}
                style={{
                  width: `${canvasWidth * scale}px`,
                  height: `${canvasHeight * scale}px`,
                  backgroundColor: '#fff',
                  imageRendering: 'pixelated',
                  boxShadow: '0 0 20px rgba(0,0,0,0.5)',
                  display: 'block'
                }}
              />
              {/* Grid Overlay */}
              {showGrid && scale >= 3 && (
                <div style={{
                  position: 'absolute',
                  top: 0, left: 0, right: 0, bottom: 0,
                  backgroundImage: `
                    linear-gradient(to right, rgba(128,128,128,0.2) 1px, transparent 1px),
                    linear-gradient(to bottom, rgba(128,128,128,0.2) 1px, transparent 1px)
                  `,
                  backgroundSize: `${scale}px ${scale}px`,
                  pointerEvents: 'none'
                }} />
              )}
              {/* Cursors Overlay */}
              {Object.values(cursors).map(c => (
                <div key={c.id} style={{
                  position: 'absolute',
                  left: c.x * scale,
                  top: c.y * scale,
                  pointerEvents: 'none',
                  transform: 'translate(-50%, -50%)',
                  zIndex: 20,
                  transition: 'left 0.1s linear, top 0.1s linear'
                }}>
                  <div style={{ width: '8px', height: '8px', backgroundColor: 'rgba(233, 69, 96, 0.8)', border: '1px solid #fff', borderRadius: '50%' }}></div>
                  <div style={{ position: 'absolute', top: '10px', left: '10px', backgroundColor: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: '10px', padding: '2px 4px', borderRadius: '4px', whiteSpace: 'nowrap' }}>
                    {c.username}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Zoom Indicator */}
          <div style={{ position: 'absolute', bottom: '20px', left: '20px', backgroundColor: 'rgba(0,0,0,0.6)', padding: '0.5rem', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '1rem', color: '#fff' }}>
            <span>{Math.round(scale * 10)}%</span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={() => setScale(s => Math.max(1, s - 1))} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><ZoomOut size={16}/></button>
              <button onClick={() => setScale(s => Math.min(50, s + 1))} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><ZoomIn size={16}/></button>
            </div>
          </div>
        </div>

        {/* Chat Panel */}
        {showChat && (
          <div style={{ width: '300px', backgroundColor: '#16213e', borderLeft: '2px solid #0f3460', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '1rem', borderBottom: '1px solid #0f3460', display: 'flex', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0 }}>Room Chat</h3>
            </div>
            <div style={{ flex: 1, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {chatMessages.length === 0 && <div style={{ color: '#888', textAlign: 'center', marginTop: '2rem' }}>No messages yet.</div>}
              {chatMessages.map(msg => (
                <div key={msg.id} style={{ backgroundColor: '#1a1a2e', padding: '0.5rem', borderRadius: '4px' }}>
                  <div style={{ fontSize: '0.8rem', color: '#e94560', marginBottom: '0.25rem' }}>{msg.username}</div>
                  <div style={{ fontSize: '0.9rem', wordBreak: 'break-word' }}>{msg.text}</div>
                </div>
              ))}
            </div>
            <form onSubmit={sendChatMessage} style={{ padding: '1rem', borderTop: '1px solid #0f3460', display: 'flex', gap: '0.5rem' }}>
              <input 
                type="text" 
                value={chatInput} 
                onChange={e => setChatInput(e.target.value)} 
                placeholder="Message..." 
                style={{ flex: 1, padding: '0.5rem', borderRadius: '4px', border: '1px solid #333', backgroundColor: '#111', color: '#fff' }}
              />
              <button type="submit" className="clear-btn" style={{ margin: 0, padding: '0.5rem 0.75rem' }}>
                <Send size={16} />
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
