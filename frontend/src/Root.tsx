import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { UserRound, LogOut, KeyRound, ExternalLink } from "lucide-react";
import { api, setSession as applySession } from "./api";
import type { Session } from "./api";
import { AppContext, readLocal, writeLocal } from "./state";
import { Logo, ThemeButton, Modal } from "./components/UI";
import Gallery from "./components/Gallery";
import Privacy from "./components/Privacy";
import SignIn from "./components/SignIn";
import Studio from "./components/Studio";
import Templates from "./components/Templates";
import DeviceProjects from "./components/DeviceProjects";
import { applyPageMetadata } from "./pageMetadata";
import "./studio.css";
export default function Root() {
  const [session, setSession] = useState<Session>({ user: null, csrf: null }),
    [loading, setLoading] = useState(true),
    [theme, setTheme] = useState(() => readLocal("theme", "dark")),
    [toasts, setToasts] = useState<{ id: number; text: string }[]>([]),
    [account, setAccount] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const location = useLocation(),
    navigate = useNavigate(),
    studio =
      location.pathname === "/demo" || location.pathname.startsWith("/room/");
  const refresh = useCallback(async () => {
    const next = await api<Session>("/session");
    applySession(next);
    setSession(next);
  }, []);
  const notify = useCallback(
    (text: string) =>
      setToasts((old) => [
        ...old.slice(-2),
        { id: Date.now() + Math.random(), text },
      ]),
    [],
  );
  useEffect(() => {
    try {
      localStorage.removeItem("pixel_art_token");
    } catch {
      /* Old bearer storage is optional. */
    }
    void refresh()
      .catch(() =>
        notify("Could not check your session. Refresh to try again."),
      )
      .finally(() => setLoading(false));
  }, [refresh, notify]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeLocal("theme", theme);
  }, [theme]);
  useEffect(() => {
    if (!toasts.length) return;
    const timer = setTimeout(() => setToasts((old) => old.slice(1)), 6500);
    return () => clearTimeout(timer);
  }, [toasts]);
  useEffect(() => {
    applyPageMetadata(location.pathname);
    if (!studio) window.scrollTo(0, 0);
  }, [location.pathname, studio]);
  async function logout(all = false) {
    if (busy) return;
    setBusy(true);
    try {
      await api(all ? "/logout-all" : "/logout", "POST", {});
      await refresh();
      setAccount(false);
      navigate("/");
      notify(all ? "Signed out on every device." : "Signed out. See you soon.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function password(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      await api("/account/password", "POST", {
        currentPassword: f.get("currentPassword"),
        password: f.get("password"),
      });
      await refresh();
      setAccount(false);
      navigate("/auth");
      notify("Password changed. Sign in with your new password.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppContext.Provider
      value={{
        session,
        loading,
        refresh,
        notify,
        theme,
        toggleTheme: () =>
          setTheme((old) => (old === "dark" ? "light" : "dark")),
      }}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {!studio && (
        <header className="site-header">
          <div className="header-inner">
            <Logo />
            <nav aria-label="Main navigation">
              <Link
                className={
                  location.pathname === "/" ? "nav-link current" : "nav-link"
                }
                to="/"
              >
                Discover
              </Link>
              <Link className="nav-link" to="/demo">
                Create
              </Link>
              <Link
                className={
                  location.pathname === "/templates"
                    ? "nav-link current"
                    : "nav-link"
                }
                to="/templates"
              >
                Templates
              </Link>
              <Link
                className={
                  location.pathname === "/projects"
                    ? "nav-link current"
                    : "nav-link"
                }
                to="/projects"
              >
                Device projects
              </Link>
            </nav>
            <div className="header-actions">
              <ThemeButton />
              {session.user ? (
                <button
                  className="button secondary compact"
                  onClick={() => setAccount(true)}
                >
                  <UserRound size={16} />
                  <span>{session.user.username}</span>
                </button>
              ) : (
                <>
                  <Link className="nav-link" to="/auth">
                    Sign in
                  </Link>
                  <Link
                    className="button primary compact"
                    to="/auth?mode=register"
                  >
                    Get started
                  </Link>
                </>
              )}
            </div>
          </div>
        </header>
      )}
      <div id="main-content" tabIndex={-1}>
        {loading ? (
          <div className="initial-loading" aria-busy="true">
            Preparing your studio…
          </div>
        ) : (
          <Routes>
            <Route path="/" element={<Gallery />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/projects" element={<DeviceProjects />} />
            <Route path="/auth" element={<SignIn />} />
            <Route path="/demo" element={<Studio demo key="demo" />} />
            <Route
              path="/room/:id"
              element={<Studio key={location.pathname} />}
            />
            <Route
              path="*"
              element={
                <main className="not-found">
                  <h1>A pixel out of place.</h1>
                  <p>This page does not exist.</p>
                  <Link className="button primary" to="/">
                    Back to the gallery
                  </Link>
                </main>
              }
            />
          </Routes>
        )}
      </div>
      {!studio && (
        <footer className="site-footer">
          <Logo />
          <p>A small canvas for big ideas.</p>
          <Link className="nav-link" to="/templates">
            Templates
          </Link>
          <Link className="nav-link" to="/projects">
            Device projects
          </Link>
          <Link className="nav-link" to="/privacy">
            Privacy
          </Link>
          <a
            href="https://github.com/Alexandru2984/Pixel-art"
            target="_blank"
            rel="noreferrer"
          >
            Open source <ExternalLink size={13} />
          </a>
        </footer>
      )}
      <div className="toast-region" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.text}
          </div>
        ))}
      </div>
      {account && (
        <Modal title="Your studio account" onClose={() => setAccount(false)}>
          <div className="form-stack">
            <p>
              Signed in as <strong>{session.user?.username}</strong>.
            </p>
            <form className="form-stack" onSubmit={password}>
              <h3>
                <KeyRound size={17} /> Change password
              </h3>
              <label>
                Current password
                <input
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={72}
                />
              </label>
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={72}
                />
              </label>
              {error && (
                <p className="error-message" role="alert">
                  {error}
                </p>
              )}
              <button className="button primary" disabled={busy}>
                Update password & sign out
              </button>
            </form>
            <hr />
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void logout()}
            >
              <LogOut size={16} /> Sign out
            </button>
            <button
              className="text-link"
              disabled={busy}
              onClick={() => void logout(true)}
            >
              Sign out on every device
            </button>
          </div>
        </Modal>
      )}
    </AppContext.Provider>
  );
}
