import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight,
  Bell,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Package,
  UserRound,
} from "lucide-react";
import { api } from "./api";
import { Dialog, ErrorNotice } from "./components";
import { useStore } from "./context";

export default function Auth() {
  const { setAuthOpen, signIn } = useStore();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef(null);
  const fieldId = useId();
  const registering = mode === "register";
  useEffect(() => {
    setError("");
    setShowPassword(false);
    formRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [mode]);
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const payload = { email: form.email.trim(), password: form.password };
    try {
      signIn(
        mode === "login"
          ? await api.login(payload)
          : await api.register({ ...payload, name: form.name.trim() }),
      );
    } catch (error) {
      setError(error.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="account"
      onClose={() => setAuthOpen(false)}
      className="auth-dialog"
      busy={busy}
    >
      <div className="auth-layout">
        <aside className="auth-brand-panel">
          <div className="auth-brand">
            <span className="mark" aria-hidden="true">
              F
            </span>
            <span>
              FORM <i>&</i> FUNCTION
            </span>
          </div>
          <div className="auth-brand-copy">
            <p className="eyebrow">A little more considered</p>
            <h2>
              {registering ? (
                <>
                  Make yourself
                  <br />
                  <em>at home.</em>
                </>
              ) : (
                <>
                  Good to
                  <br />
                  <em>see you.</em>
                </>
              )}
            </h2>
            <p>
              Your favourite objects.
              <br />
              Your orders, all in one place.
            </p>
          </div>
          <div className="auth-brand-benefits">
            <span>
              <Package size={16} aria-hidden="true" /> Follow every order
            </span>
            <span>
              <Bell size={16} aria-hidden="true" /> Stay close to the updates
            </span>
          </div>
        </aside>
        <section className="auth-form-panel">
          <div className="auth-form-head">
            <p className="eyebrow">Your account</p>
            <h3 id={`${fieldId}-title`}>
              {registering ? "Create account" : "Sign in"}
            </h3>
            <p>
              {registering
                ? "A few details, and you’re all set."
                : "Welcome back. Make yourself comfortable."}
            </p>
          </div>
          <form
            ref={formRef}
            onSubmit={submit}
            aria-labelledby={`${fieldId}-title`}
            aria-busy={busy}
          >
            <fieldset className="auth-fields" disabled={busy}>
              {registering && (
                <div className="auth-field">
                  <label htmlFor={`${fieldId}-name`}>Full name</label>
                  <div className="auth-input">
                    <UserRound size={17} aria-hidden="true" />
                    <input
                      id={`${fieldId}-name`}
                      name="name"
                      required
                      minLength={2}
                      maxLength={100}
                      autoComplete="name"
                      placeholder="Your full name"
                      value={form.name}
                      onChange={(event) =>
                        setForm({ ...form, name: event.target.value })
                      }
                    />
                  </div>
                </div>
              )}
              <div className="auth-field">
                <label htmlFor={`${fieldId}-email`}>Email address</label>
                <div className="auth-input">
                  <Mail size={17} aria-hidden="true" />
                  <input
                    id={`${fieldId}-email`}
                    name="email"
                    required
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={form.email}
                    onChange={(event) =>
                      setForm({ ...form, email: event.target.value })
                    }
                  />
                </div>
              </div>
              <div className="auth-field">
                <label htmlFor={`${fieldId}-password`}>Password</label>
                <div className="auth-input">
                  <LockKeyhole size={17} aria-hidden="true" />
                  <input
                    id={`${fieldId}-password`}
                    name="password"
                    required
                    minLength={registering ? 8 : undefined}
                    maxLength={registering ? 72 : undefined}
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      registering ? "new-password" : "current-password"
                    }
                    placeholder={
                      registering ? "Create a password" : "Enter your password"
                    }
                    aria-describedby={
                      registering ? `${fieldId}-password-hint` : undefined
                    }
                    value={form.password}
                    onChange={(event) =>
                      setForm({ ...form, password: event.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="auth-password-toggle"
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {registering && (
                  <small
                    id={`${fieldId}-password-hint`}
                    className="auth-field-hint"
                  >
                    Use 8–72 characters.
                  </small>
                )}
              </div>
            </fieldset>
            <ErrorNotice message={error} />
            <button
              type="submit"
              className="dark-button auth-submit"
              disabled={busy}
            >
              <span>
                {busy
                  ? registering
                    ? "Creating account…"
                    : "Signing in…"
                  : registering
                    ? "Create account"
                    : "Sign in"}
              </span>
              {busy ? (
                <LoaderCircle className="spin" size={17} aria-hidden="true" />
              ) : (
                <ArrowRight size={17} aria-hidden="true" />
              )}
            </button>
            <div className="auth-switch">
              <span>
                {registering
                  ? "Already part of the collection?"
                  : "A place for your everyday favourites."}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setMode(registering ? "login" : "register")}
              >
                {registering
                  ? "Already have an account? Sign in"
                  : "New here? Create an account"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </Dialog>
  );
}
