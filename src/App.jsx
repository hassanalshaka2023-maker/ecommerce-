import { useEffect, useState } from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  ArrowRight,
  Bell,
  Check,
  CircleUserRound,
  LockKeyhole,
  Menu,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import { ErrorNotice, Loading } from "./components";
import { useStore } from "./context";
import Auth from "./Auth";
import Cart from "./Cart";
import Shop from "./pages/Shop";
import ProductDetails from "./pages/ProductDetails";
import Orders, { OrderDetails } from "./pages/Orders";
import Notifications from "./pages/Notifications";
import Admin from "./pages/Admin";

function Wordmark() {
  return (
    <>
      <span className="mark">F</span>
      <span>
        FORM<span className="amp">&</span>FUNCTION
      </span>
    </>
  );
}

function Protected({ children, admin = false }) {
  const { user, sessionLoading, sessionError, retrySession, setAuthOpen } =
    useStore();
  if (sessionLoading)
    return (
      <main className="orders-page">
        <Loading>Restoring your session</Loading>
      </main>
    );
  if (sessionError)
    return (
      <main className="orders-page">
        <ErrorNotice message={sessionError} retry={retrySession} />
      </main>
    );
  if (!user)
    return (
      <main className="orders-page">
        <p className="eyebrow">Your account</p>
        <h1>
          Make yourself
          <br />
          <em>at home.</em>
        </h1>
        <p>Sign in to continue.</p>
        <button className="dark-button" onClick={() => setAuthOpen(true)}>
          Sign in
          <ArrowRight size={17} />
        </button>
      </main>
    );
  if (admin && user.role !== "admin")
    return (
      <main className="orders-page">
        <h1>Admin access required.</h1>
        <p>This workspace is available to store administrators.</p>
        <Link className="text-link" to="/">
          Back to the shop
        </Link>
      </main>
    );
  return children;
}

function Story() {
  return (
    <main className="story">
      <div>
        <p className="eyebrow">Our approach</p>
        <h1>
          Less, but
          <br />
          <em>better chosen.</em>
        </h1>
      </div>
      <div className="story-copy">
        <p className="lead">
          Form & Function is a small edit of objects that earn their place. We
          look for honest materials, useful shapes and the details that make
          daily rituals feel a little more intentional.
        </p>
        <div className="story-grid">
          <div>
            <span>01</span>
            <h3>Useful first</h3>
            <p>Every object has a job and does it well.</p>
          </div>
          <div>
            <span>02</span>
            <h3>Built to stay</h3>
            <p>We choose things that become part of a home.</p>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function App() {
  const {
    user,
    signOut,
    sessionLoading,
    cart,
    setCartOpen,
    cartOpen,
    authOpen,
    setAuthOpen,
    notice,
    setNotice,
  } = useStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    setMobileOpen(false);
    setAccountOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    const close = (event) => {
      if (!event.target.closest(".account-wrap")) setAccountOpen(false);
    };
    const escape = (event) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        setAccountOpen(false);
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  function logout() {
    signOut();
    setAccountOpen(false);
    navigate("/");
  }
  function focusSearch() {
    navigate("/#collection");
    setTimeout(() => document.querySelector(".search-input")?.focus(), 100);
  }
  const count = cart.reduce((sum, item) => sum + item.qty, 0);
  const nav = (
    <>
      <NavLink to="/" end onClick={() => setMobileOpen(false)}>
        Shop
      </NavLink>
      <NavLink to="/approach" onClick={() => setMobileOpen(false)}>
        Our approach
      </NavLink>
      {user && (
        <NavLink to="/orders" onClick={() => setMobileOpen(false)}>
          Orders
        </NavLink>
      )}
      {user?.role === "admin" && (
        <NavLink to="/admin" onClick={() => setMobileOpen(false)}>
          Admin
        </NavLink>
      )}
    </>
  );
  return (
    <div className="app">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header className="topbar">
        <Link className="wordmark" to="/" aria-label="Form and Function home">
          <Wordmark />
        </Link>
        <nav aria-label="Main navigation">{nav}</nav>
        <div className="tools">
          <button aria-label="Search" onClick={focusSearch}>
            <Search size={18} />
          </button>
          {user && (
            <Link to="/notifications" aria-label="Notifications">
              <Bell size={18} />
            </Link>
          )}
          <div className="account-wrap">
            <button
              aria-label="Account"
              disabled={sessionLoading}
              aria-expanded={accountOpen}
              onClick={() =>
                user ? setAccountOpen((value) => !value) : setAuthOpen(true)
              }
            >
              <CircleUserRound size={19} />
            </button>
            {accountOpen && user && (
              <div className="account-menu">
                <p className="eyebrow">Signed in as</p>
                <strong>{user.name}</strong>
                <p>{user.email}</p>
                <span>{user.role}</span>
                <button className="signout-button" onClick={logout}>
                  <LockKeyhole size={14} /> Sign out
                </button>
              </div>
            )}
          </div>
          <button
            className="bag-button"
            aria-label={`Shopping bag, ${count} items`}
            onClick={() => setCartOpen(true)}
          >
            <ShoppingBag size={19} />
            <b>{count}</b>
          </button>
          <button
            className="mobile-menu"
            aria-label="Toggle navigation"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((value) => !value)}
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>
      {mobileOpen && (
        <nav className="mobile-navigation" aria-label="Mobile navigation">
          {nav}
          {user && (
            <NavLink to="/notifications" onClick={() => setMobileOpen(false)}>
              Notifications
            </NavLink>
          )}
        </nav>
      )}
      <div id="main-content" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Shop />} />
          <Route path="/approach" element={<Story />} />
          <Route path="/products/:id" element={<ProductDetails />} />
          <Route
            path="/orders"
            element={
              <Protected>
                <Orders />
              </Protected>
            }
          />
          <Route
            path="/orders/:id"
            element={
              <Protected>
                <OrderDetails />
              </Protected>
            }
          />
          <Route
            path="/notifications"
            element={
              <Protected>
                <Notifications />
              </Protected>
            }
          />
          <Route
            path="/admin"
            element={
              <Protected admin>
                <Admin />
              </Protected>
            }
          />
          <Route
            path="*"
            element={
              <main className="orders-page">
                <h1>Page not found.</h1>
                <Link className="text-link" to="/">
                  Back to the shop
                </Link>
              </main>
            }
          />
        </Routes>
      </div>
      <footer>
        <div>
          <Link to="/" className="wordmark">
            <Wordmark />
          </Link>
          <p>Objects for considered living.</p>
        </div>
        <div>
          <p className="footer-label">A quieter point of view</p>
          <Link to="/approach">
            Our approach <ArrowRight size={12} />
          </Link>
        </div>
        <div className="footer-end">
          © {new Date().getFullYear()} Form & Function
        </div>
      </footer>
      {cartOpen && <Cart />}
      {authOpen && <Auth />}
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          {notice}
          <button
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
