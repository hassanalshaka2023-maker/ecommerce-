import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Minus, Plus, ShoppingBag } from "lucide-react";
import { api } from "./api";
import { Dialog, ErrorNotice, money, ProductImage } from "./components";
import { useStore } from "./context";

export default function Cart() {
  const { cart, setCart, setCartOpen, user, setAuthOpen, setNotice } =
    useStore();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState("");
  const checkoutLock = useRef(false);
  const navigate = useNavigate();
  const total =
    cart.reduce(
      (sum, item) => sum + Math.round(Number(item.price) * 100) * item.qty,
      0,
    ) / 100;
  function updateCart(update) {
    setError("");
    setCart(update);
  }
  async function increase(item) {
    setChecking(item.id);
    setError("");
    try {
      const product = await api.product(item.id);
      if (product.stock === null)
        throw new Error(
          "Stock is temporarily unavailable. Please try again later.",
        );
      if (item.qty >= product.stock)
        throw new Error(`Only ${product.stock} of ${item.name} available.`);
      setCart((items) =>
        items.map((value) =>
          value.id === item.id
            ? { ...value, qty: Math.min(value.qty + 1, product.stock) }
            : value,
        ),
      );
    } catch (error) {
      setError(error.message);
    } finally {
      setChecking("");
    }
  }
  async function checkout() {
    if (checkoutLock.current || !cart.length) return;
    if (!user) {
      setAuthOpen(true);
      return;
    }
    checkoutLock.current = true;
    setBusy(true);
    setError("");
    try {
      const details = await Promise.all(
        cart.map((item) => api.product(item.id)),
      );
      for (let i = 0; i < cart.length; i++) {
        if (details[i].stock === null)
          throw new Error(
            `Stock for ${cart[i].name} is temporarily unavailable. Please try again later.`,
          );
        if (cart[i].qty > details[i].stock)
          throw new Error(
            `Only ${details[i].stock} of ${cart[i].name} available. Please reduce the quantity.`,
          );
      }
      // Ask the customer to review price changes before sending a purchase.
      if (
        details.some(
          (product, i) => Number(product.price) !== Number(cart[i].price),
        )
      ) {
        setCart((items) =>
          items.map((item) => ({
            ...item,
            price: details.find((product) => product.id === item.id).price,
          })),
        );
        setError(
          "Some prices have changed. Your bag now shows the latest prices. Please review and check out again.",
        );
        return;
      }
      const order = await api.createOrder(
        cart.map((item) => ({ productId: item.id, quantity: item.qty })),
      );
      setCart([]);
      setCartOpen(false);
      setNotice("Order placed. Follow its progress here.");
      navigate(`/orders/${order.id}`);
    } catch (error) {
      setError(
        error.status === 0
          ? `${error.message} If you submitted an order, check Orders before trying again.`
          : error.message,
      );
    } finally {
      checkoutLock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="shopping bag"
      onClose={() => setCartOpen(false)}
      className="cart-dialog"
      busy={busy}
    >
      <aside className="drawer">
        <div className="drawer-head">
          <div>
            <p className="eyebrow">Your selection</p>
            <h2>Shopping bag</h2>
          </div>
        </div>
        {!cart.length ? (
          <div className="empty bag-empty">
            <ShoppingBag size={30} />
            <p>Your bag is waiting.</p>
            <span>Add something useful.</span>
          </div>
        ) : (
          <>
            <div className="cart-items">
              {cart.map((item) => (
                <div className="cart-item" key={item.id}>
                  <ProductImage product={item} />
                  <div>
                    <h3>{item.name}</h3>
                    <p>{money(item.price)}</p>
                    <div className="qty">
                      <button
                        disabled={busy || !!checking || item.qty <= 1}
                        aria-label={`Decrease ${item.name} quantity`}
                        onClick={() =>
                          updateCart((items) =>
                            items.map((value) =>
                              value.id === item.id
                                ? { ...value, qty: value.qty - 1 }
                                : value,
                            ),
                          )
                        }
                      >
                        <Minus size={13} />
                      </button>
                      <span>{item.qty}</span>
                      <button
                        disabled={busy || !!checking}
                        aria-label={`Increase ${item.name} quantity`}
                        onClick={() => increase(item)}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                  <button
                    className="remove"
                    disabled={busy || !!checking}
                    aria-label={`Remove ${item.name}`}
                    onClick={() =>
                      updateCart((items) =>
                        items.filter((value) => value.id !== item.id),
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="drawer-foot">
              <div>
                <span>Subtotal</span>
                <strong>{money(total)}</strong>
              </div>
              <small>
                The final total is confirmed when your order is placed.
              </small>
              <ErrorNotice message={error} />
              <button
                className="dark-button wide"
                disabled={busy || !!checking}
                onClick={checkout}
              >
                {busy
                  ? "Placing order…"
                  : user
                    ? "Place order"
                    : "Sign in to checkout"}
                <ArrowRight size={17} />
              </button>
            </div>
          </>
        )}
      </aside>
    </Dialog>
  );
}
