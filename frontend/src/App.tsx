import { Routes, Route, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import Dashboard from './pages/Dashboard';
import Auth from './pages/Auth';
import Room from './pages/Room';
import './App.css';

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('pixel_art_token'));
  
  useEffect(() => {
    if (token) {
      localStorage.setItem('pixel_art_token', token);
    } else {
      localStorage.removeItem('pixel_art_token');
    }
  }, [token]);

  const handleLogout = () => {
    setToken(null);
  };

  return (
    <Routes>
      <Route path="/auth" element={token ? <Navigate to="/" /> : <Auth setToken={setToken} />} />
      <Route path="/" element={token ? <Dashboard token={token} onLogout={handleLogout} /> : <Navigate to="/auth" />} />
      <Route path="/room/:id" element={<Room token={token} onLogout={handleLogout} />} />
    </Routes>
  );
}
