import { useState } from "react";
import type { FormEvent } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { api } from "../api";
import { useApp } from "../state";
export default function SignIn() {
  const [params] = useSearchParams(),
    location = useLocation(),
    navigate = useNavigate(),
    { refresh, notify } = useApp();
  const [register, setRegister] = useState(params.get("mode") === "register"),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const next = params.get("next"),
    destination =
      next && /^(?:\/room\/[1-9]\d*|\/demo)$/.test(next)
        ? next +
          (/^#invite=[a-f0-9]{64}$/.test(location.hash) ? location.hash : "")
        : "/";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      await api(register ? "/register" : "/login", "POST", {
        username: form.get("username"),
        password: form.get("password"),
      });
      await refresh();
      notify(
        register
          ? "Your studio is ready. Make something good."
          : "Welcome back.",
      );
      navigate(destination, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <section className="auth-story">
        <span className="eyebrow">A LITTLE SPACE TO CREATE</span>
        <h1>
          Your next idea
          <br />
          starts with
          <br />
          <span className="accent">one pixel.</span>
        </h1>
        <p>Make a tiny world. Invite a friend. Keep creating.</p>
        <div className="pixel-flower" aria-hidden="true">
          ✳
        </div>
        <Link to="/demo" className="text-link">
          Try the editor without an account
        </Link>
      </section>
      <section className="auth-card">
        <span className="eyebrow">PIXEL / STUDIO</span>
        <h2>{register ? "Make yourself at home." : "Back to your canvas."}</h2>
        <p>
          {register
            ? "Create an account to save rooms and draw together."
            : "Sign in to find your rooms and keep creating."}
        </p>
        <form onSubmit={submit} className="form-stack">
          <label>
            Username
            <input
              name="username"
              autoComplete="username"
              required
              minLength={3}
              maxLength={24}
              pattern={"[A-Za-z0-9_\\-]+"}
              placeholder="Your creative alias"
            />
          </label>
          <label>
            Password
            <div className="password-field">
              <input
                name="password"
                type={show ? "text" : "password"}
                autoComplete={register ? "new-password" : "current-password"}
                required
                minLength={register ? 10 : 1}
                maxLength={72}
                placeholder={
                  register ? "At least 10 characters" : "Your password"
                }
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? "One moment…" : register ? "Create account" : "Sign in"}
          </button>
        </form>
        <p className="auth-switch">
          {register ? "Already have an account?" : "New around here?"}{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setRegister(!register);
              setError("");
            }}
          >
            {register ? "Sign in" : "Create an account"}
          </button>
        </p>
        <p className="privacy-note">
          <ShieldCheck size={16} /> No email required. Passwords are stored as
          protected hashes.
        </p>
        <p className="small muted">
          Accounts from the previous editor still work. Please sign in again
          after the update.
        </p>
      </section>
    </main>
  );
}
