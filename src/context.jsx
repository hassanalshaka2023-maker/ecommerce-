import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { api } from "./api";
import { clearSession, getToken, readCart, saveSession } from "./storage";

const StoreContext = createContext(null);
export const useStore = () => useContext(StoreContext);

export function StoreProvider({ children }) {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(Boolean(getToken()));
  const [sessionError, setSessionError] = useState("");
  const [sessionVersion, setSessionVersion] = useState(0);
  const [cart, setCart] = useState(readCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const cartRef = useRef(cart);
  cartRef.current = cart;

  useEffect(() => {
    localStorage.setItem("ff_cart", JSON.stringify(cart));
  }, [cart]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const controller = new AbortController();
    if (!getToken()) {
      setSessionLoading(false);
      return;
    }
    setSessionLoading(true);
    setSessionError("");
    api
      .me(controller.signal)
      .then((profile) => {
        if (!controller.signal.aborted) {
          setUser(profile);
          localStorage.setItem("ff_user", JSON.stringify(profile));
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted && error.status !== 401)
          setSessionError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSessionLoading(false);
      });
    return () => controller.abort();
  }, [sessionVersion]);

  const expire = useCallback(() => {
    clearSession();
    setUser(null);
    setSessionError("");
    setSessionLoading(false);
    setNotice("Your session has expired. Please sign in again.");
  }, []);
  useEffect(() => {
    const sync = (event) => {
      if (event.key === "ff_token") {
        setUser(null);
        setSessionError("");
        setSessionVersion((value) => value + 1);
      }
    };
    window.addEventListener("ff:session-expired", expire);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("ff:session-expired", expire);
      window.removeEventListener("storage", sync);
    };
  }, [expire]);
  useEffect(() => {
    if (!user) return;
    try {
      const payload = JSON.parse(
        atob(getToken().split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      const remaining = payload.exp * 1000 - Date.now();
      if (remaining <= 0) {
        expire();
        return;
      }
      const timer = setTimeout(expire, Math.min(remaining, 2147483647));
      return () => clearTimeout(timer);
    } catch {
      expire();
    }
  }, [user, expire]);

  function signIn(data) {
    saveSession(data);
    setUser(data.user);
    setSessionError("");
    setSessionLoading(false);
    setAuthOpen(false);
    setNotice("You are signed in.");
  }
  function signOut() {
    clearSession();
    setUser(null);
    setSessionError("");
    setNotice("You have been signed out.");
  }
  async function addToCart(product, quantity = 1) {
    const detail = await api.product(product.id);
    if (detail.stock === null || !Number.isInteger(detail.stock))
      throw new Error(
        "Stock is temporarily unavailable. Please try again later.",
      );
    const existing =
      cartRef.current.find((item) => item.id === detail.id)?.qty || 0;
    if (existing + quantity > detail.stock)
      throw new Error(
        `Only ${detail.stock} of ${detail.name} available. Your bag already contains ${existing}.`,
      );
    const snapshot = {
      id: detail.id,
      name: detail.name,
      price: detail.price,
      imageUrl: detail.imageUrl,
      category: detail.category,
    };
    setCart((items) => {
      const found = items.find((item) => item.id === detail.id);
      if (found && found.qty + quantity > detail.stock) return items;
      return found
        ? items.map((item) =>
            item.id === detail.id
              ? { ...item, ...snapshot, qty: item.qty + quantity }
              : item,
          )
        : [...items, { ...snapshot, qty: quantity }];
    });
    setNotice("Added to bag.");
  }

  return (
    <StoreContext.Provider
      value={{
        user,
        sessionLoading,
        sessionError,
        retrySession: () => setSessionVersion((value) => value + 1),
        signIn,
        signOut,
        cart,
        setCart,
        addToCart,
        cartOpen,
        setCartOpen,
        authOpen,
        setAuthOpen,
        notice,
        setNotice,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}
