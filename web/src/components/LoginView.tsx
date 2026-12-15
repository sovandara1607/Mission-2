"use client";

import React, { useState } from "react";
import { staggerStyle } from "@/lib/motion";

interface LoginViewProps {
  onLogin: (username: string, password: string) => Promise<void>;
}

const DEMO_ACCOUNTS = [
  { username: "admin", password: "admin123", subtitle: "Admin · Engineering", icon: "shield_person" },
  { username: "alice", password: "alice123", subtitle: "User · Engineering", icon: "engineering" },
  { username: "bob", password: "bob123", subtitle: "User · Finance", icon: "account_balance" },
];

export function LoginView({ onLogin }: LoginViewProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submitCredentials(u: string, p: string) {
    setError("");
    setBusy(true);
    try {
      await onLogin(u.trim(), p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-header">
          <img src="/logo.svg" alt="SyncDrive" className="brand-logo lg" />
          <div>
            <h1 className="headline-small">SyncDrive</h1>
            <p className="body-small muted">Distributed File Sync</p>
          </div>
        </div>

        <form
          className="stack-md"
          onSubmit={(e) => {
            e.preventDefault();
            void submitCredentials(username, password);
          }}
        >
          <label className="md-field">
            <span>Username</span>
            <div className="md-input-wrap">
              <span className="material-symbols-rounded field-icon">person</span>
              <input
                type="text"
                name="username"
                autoComplete="username"
                placeholder="admin"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
          </label>
          <label className="md-field">
            <span>Password</span>
            <div className="md-input-wrap">
              <span className="material-symbols-rounded field-icon">lock</span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </label>

          {error && <div className="md-banner error motion-shake">{error}</div>}

          <button type="submit" className="md-btn md-btn-filled full-width" disabled={busy}>
            <span className="material-symbols-rounded">login</span>
            <span>{busy ? "Signing in..." : "Sign in"}</span>
          </button>
        </form>

        <div className="demo-section">
          <div className="label-medium muted">Demo Accounts</div>
          <div className="demo-chips">
            {DEMO_ACCOUNTS.map((acc, idx) => (
              <button
                key={acc.username}
                type="button"
                className="demo-pill md-assist-chip motion-stagger-item"
                style={staggerStyle(idx, 40)}
                disabled={busy}
                onClick={() => {
                  setUsername(acc.username);
                  setPassword(acc.password);
                  void submitCredentials(acc.username, acc.password);
                }}
              >
                <span className="material-symbols-rounded chip-icon">{acc.icon}</span>
                <span className="chip-text">
                  <strong>{acc.username}</strong>
                  <small>{acc.subtitle}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
